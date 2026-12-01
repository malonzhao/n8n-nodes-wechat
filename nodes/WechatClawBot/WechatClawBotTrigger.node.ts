import { createHash } from 'crypto';
import {
	IDataObject,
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

/** 单个 Trigger 实例的运行状态。 */
interface PollState {
	controller: AbortController;
	credentialId: string;
	manual: boolean;
	messageTypes: string[];
	startNotified: boolean;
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

/** 处理一次长轮询返回的消息：保存游标、缓存上下文令牌并逐条触发工作流。 */
const dispatchUpdates = (
	ctx: ITriggerFunctions,
	state: PollState,
	data: IDataObject,
	messages: unknown[],
): void => {
	const { signal } = state.controller;
	if (typeof data.get_updates_buf === 'string' && data.get_updates_buf !== '') {
		ctx.getWorkflowStaticData('node').get_updates_buf = data.get_updates_buf;
	}
	for (const message of messages) {
		if (signal.aborted) return;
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
		ctx.emit([[{ json: message as IDataObject }]]);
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
		dispatchUpdates(ctx, state, data, messages);
		if (messages.length === 0 && Date.now() - startedAt < EMPTY_POLL_INTERVAL_MS) {
			await sleep(EMPTY_POLL_INTERVAL_MS, signal);
		}
	}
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
		],
	};

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const state: PollState = {
			controller: new AbortController(),
			credentialId: String(this.getNode().credentials?.[CREDENTIAL_TYPE]?.id ?? ''),
			manual: this.getMode() === 'manual',
			messageTypes: this.getNodeParameter('messageTypes', []) as string[],
			startNotified: false,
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
