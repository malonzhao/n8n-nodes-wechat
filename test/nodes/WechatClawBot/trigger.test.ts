import { getEventListeners } from 'events';
import {
	IDataObject,
	IHttpRequestOptions,
	NodeApiError,
	NodeOperationError,
	WorkflowExecuteMode,
} from 'n8n-workflow';
import {
	resetTokenPauses,
	WechatClawBotTrigger,
} from '../../../nodes/WechatClawBot/WechatClawBotTrigger.node';
import {
	createFakeTriggerContext,
	createStaticData,
	FakeStaticData,
	rawBody,
	ScriptedResponse,
} from '../../helpers/fakeTriggerFunctions';
import { evaluateSubtitle } from '../../helpers/subtitle';

const GET_UPDATES = '/ilink/bot/getupdates';
const NOTIFY_START = '/ilink/bot/msg/notifystart';
const NOTIFY_STOP = '/ilink/bot/msg/notifystop';
const ALL_TYPES = ['text', 'image', 'voice', 'file', 'video'];
const CREDENTIAL_ID = 'cred-1';
const HOUR = 60 * 60 * 1000;
const HINT_MINUS_14 =
	'令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」';

const credentials = {
	wechatClawBotApi: { bot_token: 'TOKEN', baseurl: '', channel_version: '', bot_agent: '' },
};

const userMessage = (overrides: IDataObject = {}): IDataObject => ({
	seq: 1,
	message_id: '100',
	from_user_id: 'user-a@im.wechat',
	to_user_id: 'bot@im.bot',
	create_time_ms: 1764547200000,
	message_type: 1,
	message_state: 2,
	item_list: [{ type: 1, text_item: { text: '你好' } }],
	context_token: 'ctx-1',
	...overrides,
});

const updates = (msgs: IDataObject[], extra: IDataObject = {}): ScriptedResponse => ({
	body: { ret: 0, msgs, get_updates_buf: 'buf-next', ...extra },
});

interface StartOptions {
	responses?: Record<string, ScriptedResponse[]>;
	messageTypes?: string[];
	mode?: WorkflowExecuteMode;
	staticData?: FakeStaticData;
	botToken?: string;
}

const closers: Array<() => Promise<void>> = [];

const flush = async () => {
	await jest.advanceTimersByTimeAsync(0);
};

const start = async ({
	responses = {},
	messageTypes = ALL_TYPES,
	mode = 'trigger',
	staticData = createStaticData(),
	botToken,
}: StartOptions = {}) => {
	const fake = createFakeTriggerContext({
		parameters: { messageTypes },
		credentials: botToken
			? { wechatClawBotApi: { ...credentials.wechatClawBotApi, bot_token: botToken } }
			: credentials,
		credentialId: CREDENTIAL_ID,
		mode,
		staticData,
		responses,
	});
	const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
	fake.markActivated();
	const close = response.closeFunction as () => Promise<void>;
	closers.push(close);
	await flush();
	return { ...fake, close };
};

const bodyOf = (request: IHttpRequestOptions) => request.body as IDataObject;

beforeEach(() => {
	jest.useFakeTimers();
	resetTokenPauses();
});

afterEach(async () => {
	while (closers.length) await (closers.pop() as () => Promise<void>)();
	await flush();
	resetTokenPauses();
	jest.useRealTimers();
});

describe('伪造 Trigger 上下文', () => {
	it('冒烟：按路径编排响应，默认长轮询挂起，静态数据可读写', async () => {
		const fake = createFakeTriggerContext({
			credentials,
			responses: { '/a': [{ body: { ret: 0 } }, { error: new Error('boom') }] },
		});
		const call = (url: string, extra: Partial<IHttpRequestOptions> = {}) =>
			fake.ctx.helpers.httpRequest.call(fake.ctx, {
				url,
				...extra,
			});
		await expect(call('/a')).resolves.toEqual(rawBody({ ret: 0 }));
		await expect(call('/a')).rejects.toThrow('boom');
		await expect(call('/b')).resolves.toEqual(rawBody({ ret: 0 }));
		const pending = call(GET_UPDATES, { timeout: 1000 });
		const settled = expect(pending).rejects.toMatchObject({ code: 'ECONNABORTED' });
		await jest.advanceTimersByTimeAsync(1000);
		await settled;
		fake.ctx.getWorkflowStaticData('node').get_updates_buf = 'x';
		expect(fake.staticData.node).toEqual({ get_updates_buf: 'x' });
		expect(fake.ctx.getMode()).toBe('trigger');
		expect(fake.requestsTo('/a')).toHaveLength(2);
	});

	it('markActivated 之后读取参数抛错，模拟激活结束后不能求值表达式', () => {
		const fake = createFakeTriggerContext({ parameters: { messageTypes: ['text'] } });
		expect(fake.ctx.getNodeParameter('messageTypes', [])).toEqual(['text']);
		fake.markActivated();
		expect(() => fake.ctx.getNodeParameter('messageTypes', [])).toThrow('trigger() 返回后');
	});
});

describe('ClawBot Trigger：描述', () => {
	const { description } = new WechatClawBotTrigger();

	it('节点名、显示名、凭证与参数', () => {
		expect(description).toMatchObject({
			name: 'wechatClawBotTrigger',
			displayName: 'Wechat ClawBot Trigger',
			defaults: { name: 'Wechat ClawBot Trigger' },
			group: ['trigger'],
			version: 1,
			inputs: [],
			icon: { light: 'file:WechatClawBot.svg', dark: 'file:WechatClawBot.svg' },
			credentials: [{ name: 'wechatClawBotApi', required: true }],
		});
		const [notice, messageTypes] = description.properties;
		expect(notice).toMatchObject({
			type: 'notice',
			displayName:
				'同一凭证只应由一个 Trigger 收取消息，手动测试或多个工作流同时收取时，同一条消息可能被重复处理',
		});
		expect(messageTypes).toMatchObject({
			displayName: '消息类型',
			name: 'messageTypes',
			type: 'multiOptions',
			default: ALL_TYPES,
		});
		expect(messageTypes.options).toEqual([
			{ name: '文本', value: 'text' },
			{ name: '图片', value: 'image' },
			{ name: '语音', value: 'voice' },
			{ name: '文件', value: 'file' },
			{ name: '视频', value: 'video' },
		]);
	});

	it('副标题显示所选消息类型的中文名，没有显示名时回退原值', () => {
		const subtitle = description.subtitle as string;
		expect(evaluateSubtitle(subtitle, { messageTypes: ['text', 'voice'] })).toBe('文本、语音');
		expect(evaluateSubtitle(subtitle, { messageTypes: ALL_TYPES })).toBe(
			'文本、图片、语音、文件、视频',
		);
		expect(evaluateSubtitle(subtitle, { messageTypes: ['text', 'sticker'] })).toBe('文本、sticker');
		expect(evaluateSubtitle(subtitle, { messageTypes: [] })).toBe('');
	});
});

describe('ClawBot Trigger：长轮询接收消息', () => {
	it('先发送启动通知，再以空游标发起长轮询，请求构造正确', async () => {
		const { httpRequest, requestsTo } = await start();
		expect(httpRequest.mock.calls.map(([r]) => r.url)).toEqual([NOTIFY_START, GET_UPDATES]);
		const [request] = requestsTo(GET_UPDATES);
		expect(request.headers).toMatchObject({
			Authorization: `Bearer ${credentials.wechatClawBotApi.bot_token}`,
		});
		expect(request).toMatchObject({
			method: 'POST',
			baseURL: 'https://ilinkai.weixin.qq.com',
			url: GET_UPDATES,
			json: true,
			encoding: 'arraybuffer',
			timeout: 40000,
			headers: { 'iLink-App-Id': 'bot', AuthorizationType: 'ilink_bot_token' },
			body: {
				get_updates_buf: '',
				base_info: {
					channel_version: '2.4.10/n8n-nodes-wechat',
					bot_agent: 'n8n-nodes-wechat/1',
				},
			},
		});
		expect(request.abortSignal).toBeDefined();
		const [notifyRequest] = requestsTo(NOTIFY_START);
		expect(notifyRequest).toMatchObject({
			method: 'POST',
			timeout: 10000,
			headers: { Authorization: 'Bearer TOKEN', AuthorizationType: 'ilink_bot_token' },
		});
		expect(bodyOf(notifyRequest)).toEqual({
			base_info: { channel_version: '2.4.10/n8n-nodes-wechat', bot_agent: 'n8n-nodes-wechat/1' },
		});
	});

	it('收到一条消息时触发一次，只有该条消息', async () => {
		const message = userMessage();
		const { emit } = await start({ responses: { [GET_UPDATES]: [updates([message])] } });
		expect(emit).toHaveBeenCalledTimes(1);
		expect(emit).toHaveBeenCalledWith([[{ json: message }]]);
	});

	it('一次收到多条消息时按顺序逐条触发', async () => {
		const messages = ['一', '二', '三'].map((text, i) =>
			userMessage({ seq: i + 1, item_list: [{ type: 1, text_item: { text } }] }),
		);
		const { emit } = await start({ responses: { [GET_UPDATES]: [updates(messages)] } });
		expect(emit.mock.calls).toEqual(messages.map((message) => [[[{ json: message }]]]));
	});

	it('跳过 message_type 为 2 的 bot 消息', async () => {
		const bot = userMessage({ message_type: 2, from_user_id: 'bot@im.bot' });
		const user = userMessage();
		const { emit } = await start({ responses: { [GET_UPDATES]: [updates([bot, user])] } });
		expect(emit).toHaveBeenCalledTimes(1);
		expect(emit).toHaveBeenCalledWith([[{ json: user }]]);
	});

	it('按「消息类型」过滤，只看第一个内容项的类型', async () => {
		const image = userMessage({ item_list: [{ type: 2, image_item: {} }] });
		const text = userMessage({
			item_list: [
				{ type: 1, text_item: { text: '文' } },
				{ type: 2, image_item: {} },
			],
		});
		const unknown = userMessage({ item_list: [] });
		const { emit } = await start({
			messageTypes: ['text'],
			responses: { [GET_UPDATES]: [updates([image, text, unknown])] },
		});
		expect(emit).toHaveBeenCalledTimes(1);
		expect(emit).toHaveBeenCalledWith([[{ json: text }]]);
	});

	it('客户端超时不触发，并立即发起下一次长轮询', async () => {
		const { emit, requestsTo, logger } = await start({
			responses: { [GET_UPDATES]: [{ hang: true }] },
		});
		await jest.advanceTimersByTimeAsync(39999);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
		expect(emit).not.toHaveBeenCalled();
		expect(logger.warn).not.toHaveBeenCalled();
	});

	it('请求库先报告超时（cause 链中 code 为 ECONNABORTED）时同样视为空结果', async () => {
		const timeout = Object.assign(new Error('The connection was aborted'), {
			cause: Object.assign(new Error('timeout of 40000ms exceeded'), { code: 'ECONNABORTED' }),
		});
		const { requestsTo, logger, emit } = await start({
			responses: { [GET_UPDATES]: [{ error: timeout }] },
		});
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
		expect(logger.warn).not.toHaveBeenCalled();
		expect(emit).not.toHaveBeenCalled();
	});

	it('采用服务端建议的 longpolling_timeout_ms 加 5 秒作为下一次的客户端超时', async () => {
		const { requestsTo } = await start({
			responses: {
				[GET_UPDATES]: [
					{ body: { ret: 0, msgs: [], longpolling_timeout_ms: 20000 } },
					{ body: { sync_buf: 'x', get_updates_buf: 'b', msgs: [] } },
				],
			},
		});
		await jest.advanceTimersByTimeAsync(2000);
		expect(requestsTo(GET_UPDATES).map((r) => r.timeout)).toEqual([40000, 25000, 25000]);
	});

	it('语音转写与引用消息 ref_msg 原样输出，大数消息 ID 为字符串', async () => {
		const text =
			'{"ret":0,"get_updates_buf":"b","msgs":[{"message_id":7449218453958367234,"message_type":1,' +
			'"from_user_id":"u","context_token":"c","item_list":[{"type":3,"msg_id":18446744073709551615,' +
			'"voice_item":{"text":"明天天气怎么样","playtime":3000},' +
			'"ref_msg":{"title":"上一条","message_item":{"type":1,"text_item":{"text":"旧回复"}}}}]}]}';
		const { emit } = await start({ responses: { [GET_UPDATES]: [{ body: text }] } });
		const [[[[{ json }]]]] = emit.mock.calls;
		expect(json.message_id).toBe('7449218453958367234');
		expect(json.item_list).toEqual([
			{
				type: 3,
				msg_id: '18446744073709551615',
				voice_item: { text: '明天天气怎么样', playtime: 3000 },
				ref_msg: { title: '上一条', message_item: { type: 1, text_item: { text: '旧回复' } } },
			},
		]);
	});

	it('每次长轮询只读取一次凭证', async () => {
		const fake = await start({
			mode: 'manual',
			responses: { [GET_UPDATES]: [updates([userMessage()]), updates([userMessage()])] },
		});
		expect(fake.requestsTo(GET_UPDATES)).toHaveLength(3);
		expect(fake.ctx.getCredentials).toHaveBeenCalledTimes(3);
	});

	it('空响应体视为空结果，继续下一次长轮询', async () => {
		const { emit, requestsTo, logger } = await start({
			responses: { [GET_UPDATES]: [{ body: '' }] },
		});
		await jest.advanceTimersByTimeAsync(1000);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
		expect(emit).not.toHaveBeenCalled();
		expect(logger.warn).not.toHaveBeenCalled();
	});
});

describe('ClawBot Trigger：游标与上下文令牌缓存', () => {
	it('游标原样回传，空游标不覆盖已保存的游标', async () => {
		const { requestsTo, staticData } = await start({
			responses: {
				[GET_UPDATES]: [
					{ body: { msgs: [], get_updates_buf: 'buf-1==' } },
					{ body: { msgs: [], get_updates_buf: '' } },
				],
			},
		});
		await jest.advanceTimersByTimeAsync(2000);
		expect(requestsTo(GET_UPDATES).map((r) => bodyOf(r).get_updates_buf)).toEqual([
			'',
			'buf-1==',
			'buf-1==',
		]);
		expect(staticData.node.get_updates_buf).toBe('buf-1==');
	});

	it('重新创建 Trigger 后从已保存的游标继续', async () => {
		const staticData = createStaticData();
		const first = await start({
			staticData,
			responses: { [GET_UPDATES]: [{ body: { msgs: [], get_updates_buf: 'saved' } }] },
		});
		await first.close();
		const second = await start({ staticData });
		expect(bodyOf(second.requestsTo(GET_UPDATES)[0]).get_updates_buf).toBe('saved');
	});

	it('同一用户的上下文令牌被新消息覆盖，bot 消息不写入缓存', async () => {
		const { staticData } = await start({
			messageTypes: ['text'],
			responses: {
				[GET_UPDATES]: [
					updates([userMessage({ context_token: 'ctx-1' })]),
					updates([
						userMessage({ context_token: 'ctx-2', item_list: [{ type: 2, image_item: {} }] }),
						userMessage({ message_type: 2, from_user_id: 'bot@im.bot', context_token: 'b' }),
						userMessage({ from_user_id: 'user-b', context_token: '' }),
					]),
				],
			},
		});
		const cache = (staticData.global.clawbot as IDataObject)[CREDENTIAL_ID] as IDataObject;
		expect(Object.keys(cache)).toEqual(['user-a@im.wechat']);
		expect(cache['user-a@im.wechat']).toMatchObject({ context_token: 'ctx-2' });
		expect(typeof (cache['user-a@im.wechat'] as IDataObject).updatedAt).toBe('number');
	});
});

describe('ClawBot Trigger：令牌失效', () => {
	const expired: ScriptedResponse = { body: { errcode: -14, errmsg: 'session timeout' } };

	it('返回 -14 时 emitError，一小时内不再请求，到期后重试', async () => {
		const { emitError, requestsTo, emit } = await start({
			responses: { [GET_UPDATES]: [expired] },
		});
		expect(emitError).toHaveBeenCalledTimes(1);
		const [[error]] = emitError.mock.calls;
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('-14');
		expect(error.message).toContain('session timeout');
		expect(error.description).toBe(HINT_MINUS_14);
		expect(emit).not.toHaveBeenCalled();
		await jest.advanceTimersByTimeAsync(HOUR - 1);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
		expect(emitError).toHaveBeenCalledTimes(1);
	});

	it('n8n 关闭并重新创建 Trigger 后，新实例在暂停期内不请求接口', async () => {
		const staticData = createStaticData();
		const first = await start({ staticData, responses: { [GET_UPDATES]: [expired] } });
		expect(first.emitError).toHaveBeenCalledTimes(1);
		await first.close();
		expect(first.requestsTo(NOTIFY_STOP)).toHaveLength(0);
		await jest.advanceTimersByTimeAsync(1000);
		const second = await start({ staticData });
		await jest.advanceTimersByTimeAsync(HOUR - 1001);
		expect(first.httpRequest).toHaveBeenCalledTimes(2);
		expect(second.httpRequest).not.toHaveBeenCalled();
		expect(second.emitError).not.toHaveBeenCalled();
		await jest.advanceTimersByTimeAsync(1);
		expect(second.httpRequest.mock.calls.map(([r]) => r.url)).toEqual([NOTIFY_START, GET_UPDATES]);
	});

	it('暂停期间停用立即完成，之后不再请求', async () => {
		const { close, requestsTo } = await start({ responses: { [GET_UPDATES]: [expired] } });
		let closed = false;
		void close().then(() => {
			closed = true;
		});
		await flush();
		expect(closed).toBe(true);
		expect(requestsTo(NOTIFY_STOP)).toHaveLength(0);
		await jest.advanceTimersByTimeAsync(2 * HOUR);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
	});

	it('按凭证隔离暂停状态，使用其他凭证的 Trigger 不受影响', async () => {
		await start({ responses: { [GET_UPDATES]: [expired] } });
		const other = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: 'cred-2',
		});
		const response = await new WechatClawBotTrigger().trigger.call(other.ctx);
		closers.push(response.closeFunction as () => Promise<void>);
		await flush();
		expect(other.requestsTo(GET_UPDATES)).toHaveLength(1);
	});
});

describe('ClawBot Trigger：失败退避', () => {
	const failed: ScriptedResponse = { body: { ret: -1, errmsg: 'system error' } };

	it('前两次失败各等待 2 秒，第 3 次失败等待 30 秒并重新计数', async () => {
		const { requestsTo, emit, emitError, logger } = await start({
			responses: { [GET_UPDATES]: [failed, failed, failed, failed] },
		});
		const count = () => requestsTo(GET_UPDATES).length;
		expect(count()).toBe(1);
		await jest.advanceTimersByTimeAsync(1999);
		expect(count()).toBe(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(count()).toBe(2);
		await jest.advanceTimersByTimeAsync(2000);
		expect(count()).toBe(3);
		await jest.advanceTimersByTimeAsync(29999);
		expect(count()).toBe(3);
		await jest.advanceTimersByTimeAsync(1);
		expect(count()).toBe(4);
		await jest.advanceTimersByTimeAsync(1999);
		expect(count()).toBe(4);
		await jest.advanceTimersByTimeAsync(1);
		expect(count()).toBe(5);
		expect(emit).not.toHaveBeenCalled();
		expect(emitError).not.toHaveBeenCalled();
		expect(logger.warn).toHaveBeenCalledTimes(4);
		expect(logger.warn.mock.calls[0][0]).toContain('ret=-1，errmsg=system error');
		expect(logger.warn.mock.calls[2][0]).toContain('30 秒后重试');
	});

	it('网络异常与 HTTP 错误走同一套退避，成功一次后清零计数', async () => {
		const network = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
		const { requestsTo, emitError } = await start({
			responses: {
				[GET_UPDATES]: [
					{ error: network },
					{ error: new Error('Request failed with status code 502') },
					updates([]),
					{ error: network },
				],
			},
		});
		const count = () => requestsTo(GET_UPDATES).length;
		await jest.advanceTimersByTimeAsync(2000);
		expect(count()).toBe(2);
		await jest.advanceTimersByTimeAsync(2000);
		expect(count()).toBe(3);
		await jest.advanceTimersByTimeAsync(1000);
		expect(count()).toBe(4);
		await jest.advanceTimersByTimeAsync(1999);
		expect(count()).toBe(4);
		await jest.advanceTimersByTimeAsync(1);
		expect(count()).toBe(5);
		expect(emitError).not.toHaveBeenCalled();
	});
});

describe('ClawBot Trigger：上下线通知与停用', () => {
	it('启动通知失败只记日志，照常开始长轮询', async () => {
		const { requestsTo, logger } = await start({
			responses: { [NOTIFY_START]: [{ error: new Error('Request failed with status code 500') }] },
		});
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		expect(logger.warn).toHaveBeenCalledWith(
			'Wechat ClawBot Trigger 启动通知失败：Request failed with status code 500',
		);
	});

	it('启动通知挂起时 trigger() 立即返回，10 秒超时后开始长轮询', async () => {
		const { requestsTo, logger } = await start({
			responses: { [NOTIFY_START]: [{ hang: true }] },
		});
		expect(requestsTo(GET_UPDATES)).toHaveLength(0);
		await jest.advanceTimersByTimeAsync(10000);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		expect(logger.warn.mock.calls[0][0]).toContain('启动通知超时');
	});

	it('启动通知返回错误码时只记日志', async () => {
		const { requestsTo, logger } = await start({
			responses: { [NOTIFY_START]: [{ body: { ret: -1, errmsg: 'x' } }] },
		});
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		expect(logger.warn).toHaveBeenCalledWith(
			'Wechat ClawBot Trigger 启动通知失败：ret=-1，errmsg=x',
		);
	});

	it('停用时取消进行中的请求并发送停止通知，之后不再请求', async () => {
		const { close, requestsTo } = await start();
		const [pending] = requestsTo(GET_UPDATES);
		expect((pending.abortSignal as AbortSignal).aborted).toBe(false);
		await close();
		expect((pending.abortSignal as AbortSignal).aborted).toBe(true);
		const [stop] = requestsTo(NOTIFY_STOP);
		expect(stop).toMatchObject({
			method: 'POST',
			timeout: 10000,
			headers: { Authorization: 'Bearer TOKEN', AuthorizationType: 'ilink_bot_token' },
		});
		expect(bodyOf(stop)).toEqual({
			base_info: { channel_version: '2.4.10/n8n-nodes-wechat', bot_agent: 'n8n-nodes-wechat/1' },
		});
		await jest.advanceTimersByTimeAsync(HOUR);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
	});

	it('停用后才返回的消息不触发工作流，也不保存游标', async () => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: CREDENTIAL_ID,
		});
		fake.httpRequest.mockImplementation(async (request) => {
			if (request.url !== GET_UPDATES) return rawBody({ ret: 0 });
			await new Promise((resolve) => setTimeout(resolve, 5000));
			return rawBody({ ret: 0, msgs: [userMessage()], get_updates_buf: 'late' });
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		await flush();
		await jest.advanceTimersByTimeAsync(1000);
		await (response.closeFunction as () => Promise<void>)();
		await jest.advanceTimersByTimeAsync(10000);
		expect(fake.emit).not.toHaveBeenCalled();
		expect(fake.staticData.node.get_updates_buf).toBeUndefined();
		expect(fake.requestsTo(GET_UPDATES)).toHaveLength(1);
	});

	it('停止通知失败只记日志，停用照常完成', async () => {
		const { close, logger } = await start({
			responses: { [NOTIFY_STOP]: [{ error: new Error('socket hang up') }] },
		});
		await expect(close()).resolves.toBeUndefined();
		expect(logger.warn).toHaveBeenCalledWith('Wechat ClawBot Trigger 停止通知失败：socket hang up');
	});

	it('手动测试模式不发上下线通知，照常收取并触发', async () => {
		const message = userMessage();
		const { close, emit, httpRequest } = await start({
			mode: 'manual',
			responses: { [GET_UPDATES]: [updates([message])] },
		});
		await close();
		expect(emit).toHaveBeenCalledWith([[{ json: message }]]);
		expect(httpRequest.mock.calls.map(([r]) => r.url)).toEqual([GET_UPDATES, GET_UPDATES]);
	});
});

describe('ClawBot Trigger：更新令牌后恢复', () => {
	const expired: ScriptedResponse = { body: { errcode: -14, errmsg: 'session timeout' } };

	it('令牌不变时重新创建的实例继续等待，并写一条带预计恢复时间的日志', async () => {
		const staticData = createStaticData();
		const pausedAt = Date.now();
		const first = await start({ staticData, responses: { [GET_UPDATES]: [expired] } });
		const resumeAt = new Date(pausedAt + HOUR).toISOString();
		expect(first.logger.warn).toHaveBeenCalledWith(expect.stringContaining(resumeAt));
		await first.close();
		const same = await start({ staticData });
		await jest.advanceTimersByTimeAsync(HOUR - 1);
		expect(same.httpRequest).not.toHaveBeenCalled();
		expect(same.logger.warn).toHaveBeenCalledTimes(1);
		const [[warning]] = same.logger.warn.mock.calls;
		expect(warning).toContain(`暂停收取至 ${resumeAt}`);
		expect(warning).toContain('约 60 分钟后');
		expect(warning).toContain('bot_token');
	});

	it('凭证换上新的 bot_token 后，重新创建的实例立即发起长轮询', async () => {
		const staticData = createStaticData();
		const first = await start({ staticData, responses: { [GET_UPDATES]: [expired] } });
		expect(first.emitError).toHaveBeenCalledTimes(1);
		await first.close();
		const renewed = await start({ staticData, botToken: 'NEW_TOKEN' });
		expect(renewed.httpRequest.mock.calls.map(([r]) => r.url)).toEqual([NOTIFY_START, GET_UPDATES]);
		expect(renewed.requestsTo(GET_UPDATES)[0].headers).toMatchObject({
			Authorization: 'Bearer NEW_TOKEN',
		});
		expect(renewed.logger.warn).not.toHaveBeenCalled();
	});

	it('运行中凭证换上新令牌后，下一次长轮询的请求头使用新令牌', async () => {
		const fake = await start({ responses: { [GET_UPDATES]: [updates([])] } });
		(fake.ctx.getCredentials as jest.Mock).mockResolvedValue({
			...credentials.wechatClawBotApi,
			bot_token: 'NEW_TOKEN',
		});
		await jest.advanceTimersByTimeAsync(1000);
		const headers = fake
			.requestsTo(GET_UPDATES)
			.map((r) => (r.headers as IDataObject).Authorization);
		expect(headers).toEqual(['Bearer TOKEN', 'Bearer NEW_TOKEN']);
	});

	it('令牌只在首尾空白上不同时视为同一令牌，重新创建的实例继续等待', async () => {
		const staticData = createStaticData();
		const first = await start({ staticData, responses: { [GET_UPDATES]: [expired] } });
		await first.close();
		const padded = await start({ staticData, botToken: '  TOKEN \n' });
		await jest.advanceTimersByTimeAsync(HOUR - 1);
		expect(padded.httpRequest).not.toHaveBeenCalled();
	});

	it('请求头中的令牌去掉首尾空白', async () => {
		const { requestsTo } = await start({ botToken: '  TOKEN \n' });
		expect(requestsTo(NOTIFY_START)[0].headers).toMatchObject({ Authorization: 'Bearer TOKEN' });
		expect(requestsTo(GET_UPDATES)[0].headers).toMatchObject({ Authorization: 'Bearer TOKEN' });
	});

	it('暂停期间换上新令牌后停用，照常发送停止通知', async () => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials: { wechatClawBotApi: { ...credentials.wechatClawBotApi } },
			credentialId: CREDENTIAL_ID,
			responses: { [GET_UPDATES]: [expired] },
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		await flush();
		expect(fake.emitError).toHaveBeenCalledTimes(1);
		(fake.ctx.getCredentials as jest.Mock).mockResolvedValue({
			...credentials.wechatClawBotApi,
			bot_token: 'NEW_TOKEN',
		});
		await (response.closeFunction as () => Promise<void>)();
		expect(fake.requestsTo(NOTIFY_STOP)).toHaveLength(1);
	});
});

describe('ClawBot Trigger：激活后立即停用', () => {
	it('trigger() 返回后立刻停用：不发启动通知、不发长轮询、也不发停止通知', async () => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: CREDENTIAL_ID,
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		await (response.closeFunction as () => Promise<void>)();
		await flush();
		await jest.advanceTimersByTimeAsync(HOUR);
		expect(fake.httpRequest).not.toHaveBeenCalled();
		expect(fake.logger.warn).not.toHaveBeenCalled();
	});

	it.each<[string, WorkflowExecuteMode]>([
		['启动通知', 'trigger'],
		['长轮询', 'manual'],
	])('读取凭证挂起期间停用（%s之前）：之后不发出任何请求', async (_, mode) => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: CREDENTIAL_ID,
			mode,
		});
		let release = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		(fake.ctx.getCredentials as jest.Mock).mockImplementation(async () => {
			await gate;
			return credentials.wechatClawBotApi;
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		await flush();
		expect(fake.ctx.getCredentials).toHaveBeenCalled();
		await (response.closeFunction as () => Promise<void>)();
		release();
		await flush();
		await jest.advanceTimersByTimeAsync(HOUR);
		expect(fake.httpRequest).not.toHaveBeenCalled();
		expect(fake.logger.warn).not.toHaveBeenCalled();
		expect(fake.emitError).not.toHaveBeenCalled();
	});
});

describe('ClawBot Trigger：等待与监听清理', () => {
	const failed: ScriptedResponse = { body: { ret: -1, errmsg: 'system error' } };

	it('多次退避后，任一 AbortSignal 上的 abort 监听都不累积', async () => {
		const addListener = jest.spyOn(EventTarget.prototype, 'addEventListener');
		try {
			const { requestsTo } = await start({
				responses: { [GET_UPDATES]: Array.from({ length: 12 }, () => failed) },
			});
			await jest.advanceTimersByTimeAsync(4 * 34_000);
			expect(requestsTo(GET_UPDATES).length).toBeGreaterThan(12);
			const signals = new Set(
				addListener.mock.contexts.filter(
					(context): context is AbortSignal => context instanceof AbortSignal,
				),
			);
			expect(signals.size).toBeGreaterThan(0);
			for (const signal of signals) {
				expect(getEventListeners(signal, 'abort').length).toBeLessThanOrEqual(1);
			}
		} finally {
			addListener.mockRestore();
		}
	});

	it('1 秒内返回且没有消息时，等待 1 秒再发下一次', async () => {
		const { requestsTo } = await start({ responses: { [GET_UPDATES]: [updates([])] } });
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(999);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
	});

	it('超过 1 秒才返回的空结果不再等待', async () => {
		const { requestsTo } = await start({
			responses: { [GET_UPDATES]: [{ ...updates([]), delayMs: 1500 }] },
		});
		await jest.advanceTimersByTimeAsync(1500);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
	});

	it('有消息时不等待，立即发起下一次', async () => {
		const { requestsTo, emit } = await start({
			responses: { [GET_UPDATES]: [updates([userMessage()])] },
		});
		expect(emit).toHaveBeenCalledTimes(1);
		expect(requestsTo(GET_UPDATES)).toHaveLength(2);
	});

	it('空结果等待期间停用立即完成，之后不再请求', async () => {
		const { close, requestsTo } = await start({ responses: { [GET_UPDATES]: [updates([])] } });
		await close();
		await jest.advanceTimersByTimeAsync(HOUR);
		expect(requestsTo(GET_UPDATES)).toHaveLength(1);
	});
});

describe('ClawBot Trigger：异常退出与手动模式', () => {
	it('主循环意外抛错时 emitError 交给 n8n 处理，并写错误日志', async () => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: CREDENTIAL_ID,
			responses: { [GET_UPDATES]: [updates([userMessage()])] },
		});
		fake.emit.mockImplementation(() => {
			throw new Error('emit boom');
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		closers.push(response.closeFunction as () => Promise<void>);
		await flush();
		expect(fake.emitError).toHaveBeenCalledTimes(1);
		const [[error]] = fake.emitError.mock.calls;
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('emit boom');
		expect(fake.logger.error).toHaveBeenCalledWith(expect.stringContaining('emit boom'));
		expect(fake.requestsTo(GET_UPDATES)).toHaveLength(1);
	});

	it('手动模式：n8n 在 trigger() 返回后替换 emit 与 emitError，消息与错误走新的函数', async () => {
		const message = userMessage();
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES },
			credentials,
			credentialId: CREDENTIAL_ID,
			mode: 'manual',
			responses: {
				[GET_UPDATES]: [
					{ ...updates([message]), delayMs: 100 },
					{ body: { errcode: -14, errmsg: 'session timeout' } },
				],
			},
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		closers.push(response.closeFunction as () => Promise<void>);
		const emit = jest.fn();
		const emitError = jest.fn();
		Object.assign(fake.ctx, { emit, emitError });
		await jest.advanceTimersByTimeAsync(100);
		expect(emit).toHaveBeenCalledWith([[{ json: message }]]);
		expect(emitError).toHaveBeenCalledTimes(1);
		expect(fake.emit).not.toHaveBeenCalled();
		expect(fake.emitError).not.toHaveBeenCalled();
	});
});
