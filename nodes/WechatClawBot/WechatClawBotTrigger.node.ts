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
	sleepWithAbort,
} from 'n8n-workflow';
import { cacheContextToken } from './ContextTokenCache';
import {
	buildIlinkHeaders,
	CREDENTIAL_TYPE,
	describeIlinkError,
	getErrcodeHint,
	isPlainObject,
	parseIlinkJson,
	readIlinkErrcode,
	resolveBaseURL,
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

/** 令牌失效的错误码。 */
const TOKEN_EXPIRED_ERRCODE = -14;

/** 用户发出的消息的 message_type。 */
const USER_MESSAGE_TYPE = 1;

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

/** 令牌失效后各凭证暂停收取到的时间戳（毫秒），同一进程内的 Trigger 实例共享。 */
const pausedUntil = new Map<string, number>();

/** 清空进程内的令牌失效暂停状态，仅供测试使用。 */
export const resetTokenPauses = (): void => pausedUntil.clear();

/** 返回凭证剩余的暂停时长（毫秒），未暂停时为 0。 */
const remainingPause = (credentialId: string): number =>
	Math.max(0, (pausedUntil.get(credentialId) ?? 0) - Date.now());

/** 等待指定时长，信号中止时立即结束且不抛错。 */
const pause = async (ms: number, signal: AbortSignal): Promise<void> => {
	try {
		await sleepWithAbort(ms, signal);
	} catch {
		return;
	}
};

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

/** 判断错误或其 cause 链是否为请求超时。 */
const isTimeoutError = (error: unknown): boolean => {
	let current = error as { code?: unknown; name?: unknown; cause?: unknown } | undefined;
	for (let depth = 0; current && depth < 5; depth++) {
		if (current.code === 'ECONNABORTED' || current.code === 'ETIMEDOUT') return true;
		if (current.name === 'TimeoutError') return true;
		current = current.cause as typeof current;
	}
	return false;
};

/** 以 ClawBot 凭证 POST 一个 iLink 接口，客户端超时返回 undefined，其他失败抛出原始错误。 */
const postIlink = async (
	ctx: ITriggerFunctions,
	url: string,
	body: IDataObject,
	timeout: number,
	signal: AbortSignal,
): Promise<IDataObject | undefined> => {
	const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
	const baseURL = await resolveBaseURL(ctx);
	const request = new AbortController();
	const timer = new AbortController();
	let timedOut = false;
	const abortRequest = () => request.abort();
	signal.addEventListener('abort', abortRequest, { once: true });
	sleepWithAbort(timeout, timer.signal).then(
		() => {
			timedOut = true;
			request.abort();
		},
		() => undefined,
	);
	try {
		const response = await ctx.helpers.httpRequestWithAuthentication.call(ctx, CREDENTIAL_TYPE, {
			method: 'POST',
			baseURL,
			url,
			headers: buildIlinkHeaders(credentials),
			body: withBaseInfo(body, credentials),
			json: true,
			encoding: 'arraybuffer',
			timeout,
			abortSignal: request.signal,
		});
		return parseResponse(response);
	} catch (error) {
		if (!signal.aborted && (timedOut || isTimeoutError(error))) return undefined;
		throw error instanceof NodeApiError || error instanceof NodeOperationError
			? error
			: new NodeApiError(ctx.getNode(), error as JsonObject);
	} finally {
		timer.abort();
		signal.removeEventListener('abort', abortRequest);
	}
};

/** 发送上下线通知，失败或超时只写入日志。 */
const notify = async (
	ctx: ITriggerFunctions,
	endpoint: keyof typeof NOTIFY_ENDPOINTS,
	signal: AbortSignal,
): Promise<void> => {
	const { url, label } = NOTIFY_ENDPOINTS[endpoint];
	try {
		const data = await postIlink(ctx, url, {}, NOTIFY_TIMEOUT_MS, signal);
		if (data === undefined) {
			ctx.logger.warn(
				`Wechat ClawBot Trigger ${label}超时：${NOTIFY_TIMEOUT_MS / 1000} 秒内没有响应`,
			);
			return;
		}
		if (readIlinkErrcode(data) !== undefined) {
			ctx.logger.warn(
				`Wechat ClawBot Trigger ${label}失败：${describeIlinkError(data)}，errmsg=${String(data.errmsg ?? '')}`,
			);
		}
	} catch (error) {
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
	await pause(delay, signal);
	return exhausted ? 0 : count;
};

/** 处理一次长轮询返回的消息：保存游标、缓存上下文令牌并逐条触发工作流。 */
const dispatchUpdates = (ctx: ITriggerFunctions, state: PollState, data: IDataObject): void => {
	const { signal } = state.controller;
	if (typeof data.get_updates_buf === 'string' && data.get_updates_buf !== '') {
		ctx.getWorkflowStaticData('node').get_updates_buf = data.get_updates_buf;
	}
	const messages = Array.isArray(data.msgs) ? data.msgs : [];
	for (const message of messages) {
		if (signal.aborted) return;
		if (!isPlainObject(message)) continue;
		const messageType = Number(message.message_type);
		if (messageType === BOT_MESSAGE_TYPE) continue;
		if (messageType === USER_MESSAGE_TYPE && typeof message.context_token === 'string') {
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
	while (!signal.aborted && remainingPause(state.credentialId) > 0) {
		await pause(remainingPause(state.credentialId), signal);
	}
	if (signal.aborted) return;
	if (!state.manual) {
		state.startNotified = true;
		await notify(ctx, 'start', signal);
	}
	let nextTimeout = DEFAULT_LONG_POLL_TIMEOUT_MS;
	let failures = 0;
	while (!signal.aborted) {
		const paused = remainingPause(state.credentialId);
		if (paused > 0) {
			await pause(paused, signal);
			continue;
		}
		const cursor = ctx.getWorkflowStaticData('node').get_updates_buf;
		let data: IDataObject | undefined;
		try {
			data = await postIlink(
				ctx,
				GET_UPDATES_URL,
				{ get_updates_buf: typeof cursor === 'string' ? cursor : '' },
				nextTimeout + CLIENT_TIMEOUT_MARGIN_MS,
				signal,
			);
		} catch (error) {
			if (signal.aborted) return;
			failures = await backoff(ctx, failures, (error as Error).message, signal);
			continue;
		}
		if (signal.aborted) return;
		if (data === undefined) {
			ctx.logger.debug('Wechat ClawBot Trigger 长轮询客户端超时，立即发起下一次');
			continue;
		}
		const suggested = Number(data.longpolling_timeout_ms);
		if (suggested > 0) nextTimeout = suggested;
		const errcode = readIlinkErrcode(data);
		if (errcode === TOKEN_EXPIRED_ERRCODE) {
			failures = 0;
			pausedUntil.set(state.credentialId, Date.now() + TOKEN_PAUSE_MS);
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
		dispatchUpdates(ctx, state, data);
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
				displayName: '同一凭证只应由一个 Trigger 收取消息，手动测试或多个工作流同时收取会分走消息',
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
		});
		const closeFunction = async () => {
			state.controller.abort();
			if (!state.startNotified || remainingPause(state.credentialId) > 0) return;
			await notify(this, 'stop', new AbortController().signal);
		};
		return { closeFunction };
	}
}
