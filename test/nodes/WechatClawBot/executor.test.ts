import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	clawBotRequest,
	CREDENTIAL_TYPE,
	CUSTOM_API_CALL_KEY,
	DEFAULT_BOT_AGENT,
	DEFAULT_CHANNEL_VERSION,
	executeClawBot,
	NON_JSON_RESPONSE_MESSAGE,
} from '../../../nodes/WechatClawBot/GenericFunctions';
import { createFakeContext } from '../../helpers/fakeExecuteFunctions';

const declarative = {
	option: {
		name: '发送',
		value: 'send',
		routing: { request: { method: 'POST', url: '/ilink/bot/sendmessage', body: { text: '' } } },
	},
	description: [],
};

const resources = {
	message: { description: [], send: declarative },
};

const credentials = {
	[CREDENTIAL_TYPE]: {
		bot_token: 'TOKEN',
		baseurl: 'https://custom.ilink.invalid/',
		channel_version: '',
		bot_agent: '',
	},
};

const raw = (text: string) => Buffer.from(text, 'utf8');

const HINT_MINUS_2 =
	'请求参数缺失或无效：请检查「接收方(to_user_id)」「用户ID(ilink_user_id)」是否填写；如果是在主动发送，请让用户先在微信里给 ClawBot 发一条消息再重试';

const messageContext = (itemCount = 1, continueOnFail = false) =>
	createFakeContext({
		parameters: { resource: 'message', operation: 'send' },
		itemParameters: Array.from({ length: itemCount }, (_, i) => ({ text: `hi ${i}` })),
		items: Array.from({ length: itemCount }, () => ({ json: {} })),
		credentials,
		continueOnFail,
		nodeName: 'Wechat ClawBot',
		nodeType: 'n8n-nodes-wechat.wechatClawBot',
	});

describe('ClawBot 执行器：请求构造', () => {
	it('发往凭证中的接口地址，补齐 iLink 请求头与 base_info，并要求返回原始字节', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0}'));
		const [output] = await executeClawBot(ctx, resources);
		expect(output).toEqual([{ json: { ret: 0 }, pairedItem: { item: 0 } }]);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe(CREDENTIAL_TYPE);
		expect(options).toMatchObject({
			baseURL: 'https://custom.ilink.invalid',
			method: 'POST',
			url: '/ilink/bot/sendmessage',
			json: true,
			encoding: 'arraybuffer',
			body: {
				text: 'hi 0',
				base_info: { channel_version: DEFAULT_CHANNEL_VERSION, bot_agent: DEFAULT_BOT_AGENT },
			},
			headers: {
				'iLink-App-Id': 'bot',
				'iLink-App-ClientVersion': '132106',
				AuthorizationType: 'ilink_bot_token',
			},
		});
		expect((options.headers as IDataObject)['X-WECHAT-UIN']).toEqual(expect.any(String));
	});

	it('接口地址留空时使用默认地址', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'message', operation: 'send', text: 'hi' },
			credentials: { [CREDENTIAL_TYPE]: { bot_token: 'TOKEN', baseurl: '' } },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0}'));
		await executeClawBot(ctx, resources);
		expect(httpRequestWithAuthentication.mock.calls[0][1].baseURL).toBe(
			'https://ilinkai.weixin.qq.com',
		);
	});

	it('响应中的超大消息 ID 以字符串原样输出', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"ret":0,"message_id":7225616052734251018}'),
		);
		const [output] = await executeClawBot(ctx, resources);
		expect(output[0].json.message_id).toBe('7225616052734251018');
	});

	it('实测样本：发送文本成功时只返回裸大数 message_id，没有 ret 也视为成功', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":7533497568937842440}'));
		const [output] = await executeClawBot(ctx, resources);
		expect(output).toEqual([
			{ json: { message_id: '7533497568937842440' }, pairedItem: { item: 0 } },
		]);
	});

	it('实测样本：响应体为空字符串时输出空对象，不报「不是 JSON」', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue('');
		const [output] = await executeClawBot(ctx, resources);
		expect(output).toEqual([{ json: {}, pairedItem: { item: 0 } }]);
	});

	it('实测样本：响应体为空 Buffer 时输出空对象，不报「不是 JSON」', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(Buffer.alloc(0));
		const [output] = await executeClawBot(ctx, resources);
		expect(output).toEqual([{ json: {}, pairedItem: { item: 0 } }]);
	});

	it('clawBotRequest 默认使用 ClawBot 凭证', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0,"typing_ticket":"T"}'));
		const result = await clawBotRequest(ctx, {
			method: 'POST',
			url: '/ilink/bot/getconfig',
			body: {},
		});
		expect(result).toEqual({ json: { ret: 0, typing_ticket: 'T' } });
		expect(httpRequestWithAuthentication.mock.calls[0][0]).toBe(CREDENTIAL_TYPE);
	});

	it('响应不是 JSON 时抛出 NodeOperationError', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('<html></html>'));
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(NON_JSON_RESPONSE_MESSAGE);
		expect(NON_JSON_RESPONSE_MESSAGE).toBe('ClawBot 接口返回的内容不是 JSON');
	});
});

describe('ClawBot 执行器：接口错误判定', () => {
	it('ret=-14 时抛出 NodeApiError，信息含原始 ret、errcode、errmsg，提示重新扫码', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"ret":-14,"errcode":-14,"errmsg":"session timeout"}'),
		);
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'ClawBot 接口返回错误：ret=-14，errcode=-14，errmsg=session timeout',
		);
		expect(error.description).toBe(
			'令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」',
		);
	});

	it('实测样本 ret=-2 时抛出 NodeApiError，提示检查参数或先给 ClawBot 发一条消息', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"ret":-2,"errmsg":"ilink_user_id required"}'),
		);
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('ClawBot 接口返回错误：ret=-2，errmsg=ilink_user_id required');
		expect(error.description).toBe(HINT_MINUS_2);
	});

	it('实测样本：令牌失效时 getconfig 只返回 errcode=-14，同样报错并提示重新扫码', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"errcode":-14,"errmsg":"session timeout"}'),
		);
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('ClawBot 接口返回错误：errcode=-14，errmsg=session timeout');
		expect(error.description).toBe(
			'令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」',
		);
	});

	it('实测样本：用户从未发过消息时 ret=-4，提示先给 ClawBot 发一条消息', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"ret":-4,"errmsg":"GetTypingTicket rpc failed"}'),
		);
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('ClawBot 接口返回错误：ret=-4，errmsg=GetTypingTicket rpc failed');
		expect(error.description).toBe(
			'无法获取输入状态凭据：请让用户先在微信里给 ClawBot 发一条消息再重试',
		);
	});

	it('ret 为 0 而 errcode 不为 0 时同样报错', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0,"errcode":-14,"errmsg":"x"}'));
		await expect(executeClawBot(ctx, resources)).rejects.toThrow(
			'ClawBot 接口返回错误：ret=0，errcode=-14，errmsg=x',
		);
	});

	it('开启出错时继续时 3 个 item 中第 2 个失败，输出 3 个 item 且都带 pairedItem', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext(3, true);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"ret":0,"message_id":1}'))
			.mockResolvedValueOnce(raw('{"ret":-2,"errmsg":"ilink_user_id required"}'))
			.mockResolvedValueOnce(raw('{"ret":0,"message_id":3}'));
		const [output] = await executeClawBot(ctx, resources);
		expect(output).toEqual([
			{ json: { ret: 0, message_id: '1' }, pairedItem: { item: 0 } },
			{
				json: {
					error: 'ClawBot 接口返回错误：ret=-2，errmsg=ilink_user_id required',
					description: HINT_MINUS_2,
				},
				pairedItem: { item: 1 },
			},
			{ json: { ret: 0, message_id: '3' }, pairedItem: { item: 2 } },
		]);
		expect(
			httpRequestWithAuthentication.mock.calls.map((c) => (c[1].body as IDataObject).text),
		).toEqual(['hi 0', 'hi 1', 'hi 2']);
	});
});

describe('ClawBot 执行器：Custom API Call', () => {
	it('选中 Custom API Call 时提示使用本节点提供的操作', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'message', operation: CUSTOM_API_CALL_KEY },
			credentials,
		});
		const error = await executeClawBot(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.description).toBe(
			'ClawBot 接口需要额外的请求头与 base_info，HTTP Request 节点无法补齐，请使用本节点提供的操作',
		);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('ClawBot 执行器：请求体与 base_info', () => {
	const built = (options: object) => ({
		message: {
			description: [],
			send: {
				option: { name: '发送', value: 'send' },
				description: [],
				buildRequest: () => options,
			},
		},
	});

	it('POST 请求没有请求体时补上只含 base_info 的请求体', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0}'));
		await executeClawBot(ctx, built({ method: 'POST', url: '/ilink/bot/msg/notifystart' }));
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			base_info: { channel_version: DEFAULT_CHANNEL_VERSION, bot_agent: DEFAULT_BOT_AGENT },
		});
	});

	it('GET 请求只补请求头，不加请求体', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext();
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":0}'));
		await executeClawBot(ctx, built({ method: 'GET', url: '/ilink/bot/demo', qs: { a: 1 } }));
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options).not.toHaveProperty('body');
		expect(options.headers).toMatchObject({ AuthorizationType: 'ilink_bot_token' });
	});
});
