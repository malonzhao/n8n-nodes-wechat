import { createHash } from 'crypto';
import {
	IBinaryData,
	IDataObject,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	ITriggerFunctions,
	ITriggerResponse,
	JsonObject,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';
import { cacheContextToken } from './ContextTokenCache';
import {
	buildDownloadUrl,
	CdnMediaRef,
	decryptMedia,
	downloadCdnMedia,
	formatMegabytes,
	isOverLimit,
	MediaAbortedError,
	MediaError,
	parseAesKey,
} from './Media';
import {
	baseURLFromCredentials,
	buildIlinkHeaders,
	CREDENTIAL_TYPE,
	describeIlinkError,
	getErrcodeHint,
	isPlainObject,
	parseIlinkJson,
	readIlinkErrcode,
	withBaseInfo,
} from './GenericFunctions';

/** 服务端未给出建议值时的长轮询等待时限（毫秒）。 */
const DEFAULT_LONG_POLL_TIMEOUT_MS = 35_000;

/** 客户端超时在长轮询等待时限之上多留的时间（毫秒）。 */
const CLIENT_TIMEOUT_MARGIN_MS = 5_000;

/** 失败后的常规重试间隔（毫秒）。 */
const RETRY_DELAY_MS = 2_000;

/** 连续失败达到上限后的退避间隔（毫秒）。 */
const BACKOFF_DELAY_MS = 30_000;

/** 触发退避的连续失败次数。 */
const MAX_CONSECUTIVE_FAILURES = 3;

/** 令牌失效后暂停收取的时长（毫秒）。 */
const TOKEN_PAUSE_MS = 60 * 60 * 1000;

/** 上下线通知的客户端超时（毫秒）。 */
const NOTIFY_TIMEOUT_MS = 10_000;

/** 长轮询在该时长内返回且没有消息时，下一次请求前等待的时长（毫秒）。 */
const EMPTY_POLL_INTERVAL_MS = 1_000;

/** axios 客户端超时的错误码。 */
const CLIENT_TIMEOUT_CODE = 'ECONNABORTED';

/** 令牌失效的错误码。 */
const TOKEN_EXPIRED_ERRCODE = -14;

/** ClawBot 自己发出的消息的 message_type。 */
const BOT_MESSAGE_TYPE = 2;

/** 拉取消息的接口路径。 */
const GET_UPDATES_URL = '/ilink/bot/getupdates';

/** 上下线通知的接口路径与日志中的名称。 */
const NOTIFY_ENDPOINTS = {
	start: { url: '/ilink/bot/msg/notifystart', label: '启动通知' },
	stop: { url: '/ilink/bot/msg/notifystop', label: '停止通知' },
};

/** 「消息类型」的选项。 */
const MESSAGE_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: '文本', value: 'text' },
	{ name: '图片', value: 'image' },
	{ name: '语音', value: 'voice' },
	{ name: '文件', value: 'file' },
	{ name: '视频', value: 'video' },
];

/** 消息内容项 type 到「消息类型」取值的映射。 */
const ITEM_TYPE_VALUES: Record<number, string> = {
	1: 'text',
	2: 'image',
	3: 'voice',
	4: 'file',
	5: 'video',
};

/** 「消息类型」取值到中文名的映射，用于副标题。 */
const MESSAGE_TYPE_NAMES = Object.fromEntries(
	MESSAGE_TYPE_OPTIONS.map((option) => [option.value, option.name]),
);

/** 媒体内容项 type 到内容字段名的映射。 */
const MEDIA_ITEM_FIELDS: Record<number, string> = {
	2: 'image_item',
	3: 'voice_item',
	4: 'file_item',
	5: 'video_item',
};

/** 图片内容项的 type。 */
const IMAGE_ITEM_TYPE = 2;

/** 语音内容项的 type。 */
const VOICE_ITEM_TYPE = 3;

/** 文件内容项的 type。 */
const FILE_ITEM_TYPE = 4;

/** 1 MB 对应的字节数。 */
const MEGABYTE = 1024 * 1024;

/** 节点静态数据中保存的最近触发过的 message_id 数量上限。 */
const RECENT_MESSAGE_IDS_LIMIT = 100;

/** 触发去重键的前缀。 */
const DEDUPLICATION_KEY_PREFIX = 'clawbot:';

/** 带第四个参数 deduplicationKey 的 emit 函数类型。 */
type EmitWithDeduplicationKey = (
	data: INodeExecutionData[][],
	responsePromise: undefined,
	donePromise: undefined,
	deduplicationKey: string,
) => void;

/** 某个凭证因令牌失效而暂停收取的记录。 */
interface TokenPause {
	pausedUntil: number;
	tokenHash: string;
}

/** 各凭证的令牌失效暂停记录，按凭证 ID 索引，同一进程内的 Trigger 实例共享。 */
const tokenPauses = new Map<string, TokenPause>();

/** 清空进程内的令牌失效暂停状态，仅供测试使用。 */
export const resetTokenPauses = (): void => tokenPauses.clear();

/** 返回 bot_token 去掉首尾空白后的 sha256 十六进制摘要。 */
const hashToken = (token: unknown): string =>
	createHash('sha256')
		.update(String(token ?? '').trim())
		.digest('hex');

/** 返回凭证剩余的暂停时长（毫秒），暂停已到期或凭证已换上新的 bot_token 时清除记录并返回 0。 */
const remainingPause = async (ctx: ITriggerFunctions, credentialId: string): Promise<number> => {
	const record = tokenPauses.get(credentialId);
	if (!record) return 0;
	const clear = () => {
		if (tokenPauses.get(credentialId) === record) tokenPauses.delete(credentialId);
	};
	if (record.pausedUntil <= Date.now()) {
		clear();
		return 0;
	}
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	if (hashToken(credentials.bot_token) !== record.tokenHash) {
		clear();
		return 0;
	}
	return Math.max(0, record.pausedUntil - Date.now());
};

/** 等待指定时长，信号中止时立即结束；到时或中止后都移除 abort 监听并清理定时器，返回是否等满。 */
const sleep = async (ms: number, signal: AbortSignal): Promise<boolean> =>
	await new Promise<boolean>((resolve) => {
		if (signal.aborted) {
			resolve(false);
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			resolve(false);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', onAbort);
			resolve(true);
		}, ms);
		signal.addEventListener('abort', onAbort, { once: true });
	});

/** 把响应体统一转成对象，文本按无损规则解析，空响应视为空对象。 */
const parseResponse = (body: unknown): IDataObject => {
	if (isPlainObject(body)) return body as IDataObject;
	let text = '';
	if (typeof body === 'string') text = body;
	else if (Buffer.isBuffer(body)) text = body.toString('utf8');
	else if (body instanceof ArrayBuffer) text = Buffer.from(body).toString('utf8');
	else if (ArrayBuffer.isView(body)) {
		text = Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8');
	}
	return text.trim() ? parseIlinkJson(text) : {};
};

/** 判断错误或其 cause 链是否为 axios 客户端超时（code 为 ECONNABORTED）。 */
const isClientTimeout = (error: unknown): boolean => {
	let current = error as { code?: unknown; cause?: unknown } | undefined;
	for (let depth = 0; current && depth < 5; depth++) {
		if (current.code === CLIENT_TIMEOUT_CODE) return true;
		current = current.cause as typeof current;
	}
	return false;
};

/** 一次 iLink 请求的参数，onDispatch 在请求真正发出前同步调用。 */
interface IlinkRequest {
	url: string;
	body: IDataObject;
	timeout: number;
	onDispatch?: () => void;
}

/** 一次 iLink 请求的结果：已中止、客户端超时，或收到响应及本次使用的 bot_token 摘要。 */
type IlinkOutcome =
	| { status: 'aborted' }
	| { status: 'timeout' }
	| { status: 'response'; data: IDataObject; tokenHash: string };

/** 以 ClawBot 凭证 POST 一个 iLink 接口，中止与客户端超时以结果返回，其他失败抛出 NodeApiError。 */
const postIlink = async (
	ctx: ITriggerFunctions,
	{ url, body, timeout, onDispatch }: IlinkRequest,
	signal: AbortSignal,
): Promise<IlinkOutcome> => {
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	const baseURL = baseURLFromCredentials(credentials);
	const request = new AbortController();
	const timer = new AbortController();
	let timedOut = false;
	const abortRequest = () => request.abort();
	signal.addEventListener('abort', abortRequest, { once: true });
	try {
		if (signal.aborted) return { status: 'aborted' };
		void sleep(timeout, timer.signal).then((elapsed) => {
			if (!elapsed) return;
			timedOut = true;
			request.abort();
		});
		onDispatch?.();
		const response = await ctx.helpers.httpRequest({
			method: 'POST',
			baseURL,
			url,
			headers: {
				...buildIlinkHeaders(credentials),
				Authorization: `Bearer ${String(credentials.bot_token ?? '').trim()}`,
			},
			body: withBaseInfo(body, credentials),
			json: true,
			encoding: 'arraybuffer',
			timeout,
			abortSignal: request.signal,
		});
		return {
			status: 'response',
			data: parseResponse(response),
			tokenHash: hashToken(credentials.bot_token),
		};
	} catch (error) {
		if (signal.aborted) return { status: 'aborted' };
		if (timedOut || isClientTimeout(error)) return { status: 'timeout' };
		throw error instanceof NodeApiError || error instanceof NodeOperationError
			? error
			: new NodeApiError(ctx.getNode(), error as JsonObject);
	} finally {
		timer.abort();
		signal.removeEventListener('abort', abortRequest);
	}
};

/** 发送上下线通知，失败或超时只写入日志，信号中止时静默结束。 */
const notify = async (
	ctx: ITriggerFunctions,
	endpoint: keyof typeof NOTIFY_ENDPOINTS,
	signal: AbortSignal,
	onDispatch?: () => void,
): Promise<void> => {
	const { url, label } = NOTIFY_ENDPOINTS[endpoint];
	try {
		const outcome = await postIlink(
			ctx,
			{ url, body: {}, timeout: NOTIFY_TIMEOUT_MS, onDispatch },
			signal,
		);
		if (outcome.status === 'aborted') return;
		if (outcome.status === 'timeout') {
			ctx.logger.warn(
				`Wechat ClawBot Trigger ${label}超时：${NOTIFY_TIMEOUT_MS / 1000} 秒内没有响应`,
			);
			return;
		}
		const { data } = outcome;
		if (readIlinkErrcode(data) !== undefined) {
			ctx.logger.warn(
				`Wechat ClawBot Trigger ${label}失败：${describeIlinkError(data)}，errmsg=${String(data.errmsg ?? '')}`,
			);
		}
	} catch (error) {
		if (signal.aborted) return;
		ctx.logger.warn(`Wechat ClawBot Trigger ${label}失败：${(error as Error).message}`);
	}
};

/** 判断消息第一个内容项的类型是否在所选的「消息类型」中。 */
const matchesMessageType = (message: IDataObject, messageTypes: string[]): boolean => {
	const items = message.item_list;
	const first = Array.isArray(items) && isPlainObject(items[0]) ? (items[0] as IDataObject) : {};
	const value = ITEM_TYPE_VALUES[Number(first.type)];
	return value !== undefined && messageTypes.includes(value);
};

/** 「下载媒体」开启时的下载配置。 */
interface MediaDownloadConfig {
	binaryPropertyName: string;
	maxBytes: number;
}

/** 单个 Trigger 实例的运行状态。 */
interface PollState {
	controller: AbortController;
	credentialId: string;
	manual: boolean;
	messageTypes: string[];
	startNotified: boolean;
	workflowId: string;
	nodeId: string;
	media?: MediaDownloadConfig;
}

/** 凭证处于令牌失效暂停期时等待到期，期间写一条预计恢复时间的日志；中止或换上新令牌时立即返回。 */
const waitWhilePaused = async (ctx: ITriggerFunctions, state: PollState): Promise<void> => {
	const { signal } = state.controller;
	let warned = false;
	while (!signal.aborted) {
		const remaining = await remainingPause(ctx, state.credentialId);
		if (remaining <= 0 || signal.aborted) return;
		if (!warned) {
			warned = true;
			const resumeAt = new Date(Date.now() + remaining).toISOString();
			ctx.logger.warn(
				`Wechat ClawBot Trigger 令牌失效，暂停收取至 ${resumeAt}（约 ${Math.ceil(remaining / 60_000)} 分钟后）；更新凭证的 bot_token 后重新激活工作流可立即恢复`,
			);
		}
		await sleep(remaining, signal);
	}
};

/** 记录一次失败并等待重试，返回更新后的连续失败次数。 */
const backoff = async (
	ctx: ITriggerFunctions,
	failures: number,
	reason: string,
	signal: AbortSignal,
): Promise<number> => {
	const count = failures + 1;
	const exhausted = count >= MAX_CONSECUTIVE_FAILURES;
	const delay = exhausted ? BACKOFF_DELAY_MS : RETRY_DELAY_MS;
	ctx.logger.warn(
		`Wechat ClawBot Trigger 收取消息失败（连续第 ${count} 次）：${reason}，${delay / 1000} 秒后重试`,
	);
	await sleep(delay, signal);
	return exhausted ? 0 : count;
};

/** 返回消息的 message_id 字符串，没有时返回空字符串。 */
const messageIdOf = (message: IDataObject): string => {
	const id = message.message_id;
	return typeof id === 'string' || typeof id === 'number' ? String(id) : '';
};

/** 读取节点静态数据中最近触发过的 message_id 列表。 */
const readRecentMessageIds = (nodeData: IDataObject): string[] =>
	Array.isArray(nodeData.recent_message_ids) ? nodeData.recent_message_ids.map(String) : [];

/** 把 message_id 记入节点静态数据，超出上限时淘汰最早的。 */
const rememberMessageId = (nodeData: IDataObject, id: string): void => {
	const ids = readRecentMessageIds(nodeData).filter((existing) => existing !== id);
	ids.push(id);
	nodeData.recent_message_ids = ids.slice(-RECENT_MESSAGE_IDS_LIMIT);
};

/** 返回正式运行时的触发去重键，手动测试、取不到工作流 ID 或消息没有 message_id 时返回 undefined。 */
const deduplicationKeyOf = (state: PollState, messageId: string): string | undefined => {
	if (state.manual || state.workflowId === '' || messageId === '') return undefined;
	const digest = createHash('sha256')
		.update(`${state.workflowId}\0${state.nodeId}\0${messageId}`)
		.digest('hex');
	return `${DEDUPLICATION_KEY_PREFIX}${digest}`;
};

/** 触发一次工作流，有去重键时作为 emit 的第四个参数传入。 */
const emitItem = (
	ctx: ITriggerFunctions,
	item: INodeExecutionData,
	deduplicationKey: string | undefined,
): void => {
	if (deduplicationKey === undefined) {
		ctx.emit([[item]]);
		return;
	}
	(ctx.emit as EmitWithDeduplicationKey).call(
		ctx,
		[[item]],
		undefined,
		undefined,
		deduplicationKey,
	);
};

/** 读取工作流 ID，上下文没有 getWorkflow 或 ID 为空时返回空字符串。 */
const readWorkflowId = (ctx: ITriggerFunctions): string => {
	if (typeof ctx.getWorkflow !== 'function') return '';
	const id = ctx.getWorkflow()?.id;
	return id === undefined || id === null ? '' : String(id);
};

/** 消息中第一个媒体内容项的类型与内容字段。 */
interface MediaItem {
	type: number;
	detail: IDataObject;
}

/** 返回 item_list 中第一个图片、语音、文件或视频内容项，没有时返回 undefined。 */
const findMediaItem = (message: IDataObject): MediaItem | undefined => {
	const items = Array.isArray(message.item_list) ? message.item_list : [];
	for (const item of items) {
		if (!isPlainObject(item)) continue;
		const type = Number((item as IDataObject).type);
		const field = MEDIA_ITEM_FIELDS[type];
		if (field === undefined) continue;
		const detail = (item as IDataObject)[field];
		return { type, detail: isPlainObject(detail) ? (detail as IDataObject) : {} };
	}
	return undefined;
};

/** 返回媒体内容项声明的大小（字节），没有可用的大小字段时返回 undefined。 */
const declaredSizeOf = ({ type, detail }: MediaItem): number | undefined => {
	const fields: Record<number, string[]> = {
		2: ['hd_size', 'mid_size'],
		4: ['len'],
		5: ['video_size'],
	};
	for (const field of fields[type] ?? []) {
		const raw = detail[field];
		if (raw === undefined || raw === null || raw === '') continue;
		const size = Number(raw);
		if (Number.isFinite(size) && size > 0) return size;
	}
	return undefined;
};

/** 解密密钥的取值结果：key 为 undefined 表示不解密，reason 为缺少或无法识别密钥的原因。 */
interface MediaKeyResult {
	key?: Buffer;
	reason?: string;
}

/** 返回媒体的解密密钥，图片优先用十六进制的 aeskey，图片没有任何密钥时不解密。 */
const resolveMediaKey = ({ type, detail }: MediaItem, media: CdnMediaRef): MediaKeyResult => {
	const hexKey = typeof detail.aeskey === 'string' ? detail.aeskey.trim() : '';
	if (type === IMAGE_ITEM_TYPE && /^[0-9a-fA-F]{32}$/.test(hexKey)) {
		return { key: Buffer.from(hexKey, 'hex') };
	}
	const aesKey = typeof media.aes_key === 'string' ? media.aes_key.trim() : '';
	if (aesKey !== '') return { key: parseAesKey(aesKey) };
	if (type !== IMAGE_ITEM_TYPE) return { reason: '缺少解密密钥' };
	return hexKey === '' ? {} : { reason: '密钥格式无法识别' };
};

/** 按媒体类型把解密后的内容转为二进制数据，并设置文件名与 MIME 类型。 */
const prepareMediaBinary = async (
	ctx: ITriggerFunctions,
	{ type, detail }: MediaItem,
	content: Buffer,
): Promise<IBinaryData> => {
	if (type === IMAGE_ITEM_TYPE) {
		const binary = await ctx.helpers.prepareBinaryData(content);
		binary.fileName = binary.fileExtension ? `image.${binary.fileExtension}` : 'image';
		return binary;
	}
	if (type === VOICE_ITEM_TYPE) {
		return await ctx.helpers.prepareBinaryData(content, 'voice.silk', 'audio/silk');
	}
	if (type === FILE_ITEM_TYPE) {
		const fileName =
			(typeof detail.file_name === 'string' ? detail.file_name.trim() : '') || 'file';
		const binary = await ctx.helpers.prepareBinaryData(content, fileName);
		binary.fileName = fileName;
		delete binary.directory;
		return binary;
	}
	return await ctx.helpers.prepareBinaryData(content, 'video.mp4', 'video/mp4');
};

/** 媒体下载的结果：明文内容、失败原因，或已被中止。 */
type MediaFetchResult = { content: Buffer } | { reason: string } | { aborted: true };

/** 下载并解密媒体内容，失败与中止都以结果返回。 */
const fetchMediaContent = async (
	ctx: ITriggerFunctions,
	config: MediaDownloadConfig,
	mediaItem: MediaItem,
	signal: AbortSignal,
): Promise<MediaFetchResult> => {
	const declared = declaredSizeOf(mediaItem);
	if (declared !== undefined && isOverLimit(declared, config.maxBytes)) {
		return {
			reason: `文件大小 ${formatMegabytes(declared)} 超过上限 ${formatMegabytes(config.maxBytes)}`,
		};
	}
	const media = (
		isPlainObject(mediaItem.detail.media) ? mediaItem.detail.media : {}
	) as CdnMediaRef;
	try {
		const url = buildDownloadUrl(media);
		const { key, reason } = resolveMediaKey(mediaItem, media);
		if (reason !== undefined) return { reason };
		const downloaded = await downloadCdnMedia(
			async (options) => await ctx.helpers.httpRequest(options),
			url,
			{ maxBytes: config.maxBytes, signal },
		);
		return { content: key ? decryptMedia(downloaded, key) : downloaded };
	} catch (error) {
		if (error instanceof MediaAbortedError || signal.aborted) return { aborted: true };
		if (error instanceof MediaError) return { reason: error.message };
		return { reason: `下载失败：${(error as Error).message}` };
	}
};

/** 为需要下载媒体的消息生成输出 item，失败时在 json 中附带 media_download_error；下载被中止时返回 undefined。 */
const buildMediaItem = async (
	ctx: ITriggerFunctions,
	config: MediaDownloadConfig,
	message: IDataObject,
	signal: AbortSignal,
): Promise<INodeExecutionData | undefined> => {
	const mediaItem = findMediaItem(message);
	if (!mediaItem) return { json: message };
	const fetched = await fetchMediaContent(ctx, config, mediaItem, signal);
	if ('aborted' in fetched || signal.aborted) return undefined;
	let reason = 'reason' in fetched ? fetched.reason : '';
	if ('content' in fetched) {
		try {
			const binary = await prepareMediaBinary(ctx, mediaItem, fetched.content);
			if (signal.aborted) return undefined;
			return { json: message, binary: { [config.binaryPropertyName]: binary } };
		} catch (error) {
			reason = `保存二进制数据失败：${(error as Error).message}`;
		}
	}
	const typeName = MESSAGE_TYPE_NAMES[ITEM_TYPE_VALUES[mediaItem.type]] ?? '媒体';
	ctx.logger.warn(
		`Wechat ClawBot Trigger 下载${typeName}失败（message_id=${messageIdOf(message)}）：${reason}`,
	);
	return { json: { ...message, media_download_error: reason } };
};

/** 把一次长轮询返回的消息按「消息类型」与 ID 记录筛选后逐条触发工作流，最后一条触发前保存游标。 */
const dispatchUpdates = async (
	ctx: ITriggerFunctions,
	state: PollState,
	data: IDataObject,
	messages: unknown[],
): Promise<void> => {
	const { signal } = state.controller;
	const nodeData = ctx.getWorkflowStaticData('node');
	const cursor =
		typeof data.get_updates_buf === 'string' && data.get_updates_buf !== ''
			? data.get_updates_buf
			: undefined;
	const recentIds = new Set(state.manual ? [] : readRecentMessageIds(nodeData));
	const candidates: IDataObject[] = [];
	for (const message of messages) {
		if (!isPlainObject(message)) continue;
		if (Number(message.message_type) === BOT_MESSAGE_TYPE) continue;
		if (typeof message.context_token === 'string' && message.context_token !== '') {
			cacheContextToken(
				ctx.getWorkflowStaticData('global'),
				state.credentialId,
				String(message.from_user_id ?? ''),
				message.context_token,
			);
		}
		if (!matchesMessageType(message as IDataObject, state.messageTypes)) continue;
		const messageId = messageIdOf(message as IDataObject);
		if (messageId !== '' && recentIds.has(messageId)) continue;
		candidates.push(message as IDataObject);
	}
	if (candidates.length === 0) {
		if (cursor !== undefined) nodeData.get_updates_buf = cursor;
		return;
	}
	for (const [index, message] of candidates.entries()) {
		if (signal.aborted) return;
		const item = state.media
			? await buildMediaItem(ctx, state.media, message, signal)
			: { json: message };
		if (!item || signal.aborted) return;
		if (index === candidates.length - 1 && cursor !== undefined) {
			nodeData.get_updates_buf = cursor;
		}
		const messageId = messageIdOf(message);
		if (!state.manual && messageId !== '') rememberMessageId(nodeData, messageId);
		emitItem(ctx, item, deduplicationKeyOf(state, messageId));
	}
};

/** 长轮询主循环：等待暂停期结束、发送启动通知，然后持续收取直到中止。 */
const runPollLoop = async (ctx: ITriggerFunctions, state: PollState): Promise<void> => {
	const { signal } = state.controller;
	await waitWhilePaused(ctx, state);
	if (signal.aborted) return;
	if (!state.manual) {
		await notify(ctx, 'start', signal, () => {
			state.startNotified = true;
		});
	}
	let nextTimeout = DEFAULT_LONG_POLL_TIMEOUT_MS;
	let failures = 0;
	while (!signal.aborted) {
		let outcome: IlinkOutcome;
		let startedAt = Date.now();
		try {
			await waitWhilePaused(ctx, state);
			if (signal.aborted) return;
			const cursor = ctx.getWorkflowStaticData('node').get_updates_buf;
			startedAt = Date.now();
			outcome = await postIlink(
				ctx,
				{
					url: GET_UPDATES_URL,
					body: { get_updates_buf: typeof cursor === 'string' ? cursor : '' },
					timeout: nextTimeout + CLIENT_TIMEOUT_MARGIN_MS,
				},
				signal,
			);
		} catch (error) {
			if (signal.aborted) return;
			failures = await backoff(ctx, failures, (error as Error).message, signal);
			continue;
		}
		if (outcome.status === 'aborted' || signal.aborted) return;
		if (outcome.status === 'timeout') {
			ctx.logger.debug('Wechat ClawBot Trigger 长轮询客户端超时，立即发起下一次');
			continue;
		}
		const { data, tokenHash } = outcome;
		const suggested = Number(data.longpolling_timeout_ms);
		if (suggested > 0) nextTimeout = suggested;
		const errcode = readIlinkErrcode(data);
		if (errcode === TOKEN_EXPIRED_ERRCODE) {
			failures = 0;
			tokenPauses.set(state.credentialId, { pausedUntil: Date.now() + TOKEN_PAUSE_MS, tokenHash });
			const detail = `${describeIlinkError(data)}，errmsg=${String(data.errmsg ?? '')}`;
			ctx.logger.warn(`Wechat ClawBot Trigger 令牌失效，暂停收取 1 小时：${detail}`);
			ctx.emitError(
				new NodeApiError(ctx.getNode(), data as JsonObject, {
					message: `ClawBot 令牌失效，已暂停收取消息 1 小时：${detail}`,
					description: getErrcodeHint(TOKEN_EXPIRED_ERRCODE),
				}),
			);
			continue;
		}
		if (errcode !== undefined) {
			const detail = `${describeIlinkError(data)}，errmsg=${String(data.errmsg ?? '')}`;
			failures = await backoff(ctx, failures, detail, signal);
			continue;
		}
		failures = 0;
		const messages = Array.isArray(data.msgs) ? data.msgs : [];
		await dispatchUpdates(ctx, state, data, messages);
		if (messages.length === 0 && Date.now() - startedAt < EMPTY_POLL_INTERVAL_MS) {
			await sleep(EMPTY_POLL_INTERVAL_MS, signal);
		}
	}
};

/** 读取「下载媒体」及其从属参数，未开启时返回 undefined，参数无效时抛出 NodeOperationError。 */
const readMediaDownloadConfig = (ctx: ITriggerFunctions): MediaDownloadConfig | undefined => {
	if (ctx.getNodeParameter('downloadMedia', false) !== true) return undefined;
	const binaryPropertyName = String(
		ctx.getNodeParameter('binaryPropertyName', 'data') ?? '',
	).trim();
	if (binaryPropertyName === '') {
		throw new NodeOperationError(ctx.getNode(), '「二进制字段」不能为空', {
			description: '填写用于存放下载媒体的二进制字段名，如 data',
		});
	}
	const rawMaxFileSize = ctx.getNodeParameter('maxFileSize', 100);
	const maxFileSize = Number(rawMaxFileSize);
	if (!Number.isFinite(maxFileSize) || maxFileSize < 1) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「文件大小上限」必须是不小于 1 的数字，当前为 ${String(rawMaxFileSize)}`,
			{ description: '填写以 MB 为单位、不小于 1 的数字，如 100' },
		);
	}
	return { binaryPropertyName, maxBytes: maxFileSize * MEGABYTE };
};

export class WechatClawBotTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat ClawBot Trigger',
		name: 'wechatClawBotTrigger',
		icon: 'file:WechatClawBot.svg',
		group: ['trigger'],
		version: 1,
		subtitle: `={{ [].concat($parameter["messageTypes"] || []).map((type) => (${JSON.stringify(MESSAGE_TYPE_NAMES)})[type] || type).join("、") }}`,
		description: '以长轮询接收用户在微信里发给 ClawBot 的私聊消息并触发工作流',
		defaults: { name: 'Wechat ClawBot Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL_TYPE, required: true }],
		properties: [
			{
				displayName:
					'同一凭证只应由一个 Trigger 收取消息，手动测试或多个工作流同时收取时，同一条消息可能被重复处理',
				name: 'singleConsumerNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: '消息类型',
				name: 'messageTypes',
				type: 'multiOptions',
				options: MESSAGE_TYPE_OPTIONS,
				default: ['text', 'image', 'voice', 'file', 'video'],
				hint: '只有所选类型的消息才触发工作流，按消息的第一个内容项 item_list[0].type 判断',
			},
			{
				displayName: '下载媒体',
				name: 'downloadMedia',
				type: 'boolean',
				default: false,
				description: 'Whether to download images, voice messages, files and videos as binary data',
				hint: '开启后把消息中的图片、语音、文件、视频从微信 CDN 下载并解密为二进制数据，排在媒体后面的消息要等它下载完才触发',
			},
			{
				displayName: '二进制字段',
				name: 'binaryPropertyName',
				type: 'string',
				default: 'data',
				displayOptions: { show: { downloadMedia: [true] } },
				hint: '下载到的媒体放在这个二进制字段中',
			},
			{
				displayName: '文件大小上限',
				name: 'maxFileSize',
				type: 'number',
				default: 100,
				typeOptions: { minValue: 1 },
				displayOptions: { show: { downloadMedia: [true] } },
				hint: '单位为 MB，超过上限的媒体不下载，消息照常触发并在 media_download_error 中说明原因',
			},
		],
	};

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const state: PollState = {
			controller: new AbortController(),
			credentialId: String(this.getNode().credentials?.[CREDENTIAL_TYPE]?.id ?? ''),
			manual: this.getMode() === 'manual',
			messageTypes: this.getNodeParameter('messageTypes', []) as string[],
			startNotified: false,
			workflowId: readWorkflowId(this),
			nodeId: String(this.getNode().id ?? ''),
			media: readMediaDownloadConfig(this),
		};
		runPollLoop(this, state).catch((error: Error) => {
			this.logger.error(`Wechat ClawBot Trigger 长轮询异常退出：${error.message}`);
			if (state.controller.signal.aborted) return;
			this.emitError(
				new NodeOperationError(
					this.getNode(),
					`Wechat ClawBot Trigger 长轮询异常退出：${error.message}`,
					{ description: 'n8n 会自动重新激活该工作流；反复出现时请检查凭证与工作流配置' },
				),
			);
		});
		const closeFunction = async () => {
			state.controller.abort();
			if (!state.startNotified) return;
			try {
				if ((await remainingPause(this, state.credentialId)) > 0) return;
			} catch (error) {
				this.logger.warn(`Wechat ClawBot Trigger 停止通知失败：${(error as Error).message}`);
				return;
			}
			await notify(this, 'stop', new AbortController().signal);
		};
		return { closeFunction };
	}
}
