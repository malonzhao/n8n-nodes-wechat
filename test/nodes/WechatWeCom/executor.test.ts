import FormData from 'form-data';
import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	CUSTOM_API_CALL_KEY,
	executeWechatWeCom,
	getErrcodeHint,
	NON_JSON_RESPONSE_MESSAGE,
	pruneEmpty,
	wechatWeComRequest,
} from '../../../nodes/WechatWeCom/GenericFunctions';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const API_CRED = {
	baseURL: 'https://qyapi.weixin.qq.com',
	corpid: 'ww1',
	corpsecret: 's1',
	sessionToken: 'T',
};
const freshCred = () => ({ ...API_CRED, expiresAt: Date.now() + 3600 * 1000 });

const declarative = (url: string, body: IDataObject, qs: IDataObject = {}) => ({
	option: { name: url, value: url, routing: { request: { method: 'POST', url, qs, body } } },
	description: [],
});

const customExecute = jest.fn();
const resources = {
	customer: {
		description: [],
		demo: declarative(
			'/cgi-bin/demo',
			{
				chat_id: '',
				empty_str: '',
				empty_list: '',
				blank_list: '',
				empty_obj: '',
				owner_filter: '',
				zero: '',
				no: '',
				missing: '',
			},
			{ q: '', debug: '' },
		),
	},
	messagePush: {
		description: [],
		send: declarative('/cgi-bin/webhook/send', { msgtype: '' }),
		run: { option: { name: 'run', value: 'run' }, description: [], execute: customExecute },
	},
	response: { description: [], demo: declarative('/cgi-bin/demo', { chat_id: '' }) },
	custom: {
		description: [],
		run: { option: { name: 'run', value: 'run' }, description: [], execute: customExecute },
	},
};

const isBusinessCall = (call: unknown[]) => (call[1] as IDataObject).url === '/cgi-bin/demo';

describe('执行器：逐项执行与输出', () => {
	it('3 个 item 逐项发起 3 次请求，按输入顺序输出并设置 pairedItem', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'customer', operation: 'demo' },
			itemParameters: [{ chat_id: 'c0' }, { chat_id: 'c1' }, { chat_id: 'c2' }],
			items: [{ json: {} }, { json: {} }, { json: {} }],
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockImplementation(async (_type: string, options: IDataObject) =>
			fullResponse({ errcode: 0, echo: (options.body as IDataObject).chat_id }),
		);
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(3);
		expect(httpRequestWithAuthentication.mock.calls.map((c) => c[1].body.chat_id)).toEqual([
			'c0',
			'c1',
			'c2',
		]);
		expect(output.map((o) => o.json.echo)).toEqual(['c0', 'c1', 'c2']);
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }, { item: 2 }]);
	});

	it('请求体剔除空值字段，保留 0 与 false', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: {
				resource: 'customer',
				operation: 'demo',
				chat_id: 'c0',
				empty_str: '',
				empty_list: [],
				blank_list: ['', ''],
				empty_obj: {},
				owner_filter: { userid_list: [''] },
				zero: 0,
				no: false,
				missing: undefined,
				q: '',
				debug: 1,
			},
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await executeWechatWeCom(ctx, resources);
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options.body).toEqual({ chat_id: 'c0', zero: 0, no: false });
		expect(options.qs).toEqual({ debug: 1 });
	});

	it('自定义 execute 收到 itemIndex，返回数组时逐条输出并配对到同一输入', async () => {
		customExecute.mockReset();
		customExecute.mockImplementation(async (_ctx, i: number) => [
			{ i, n: 1 },
			{ i, n: 2 },
		]);
		const { ctx } = createFakeContext({
			parameters: { resource: 'custom', operation: 'run' },
			items: [{ json: {} }, { json: {} }],
		});
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(customExecute.mock.calls.map((c) => c[1])).toEqual([0, 1]);
		expect(output).toEqual([
			{ json: { i: 0, n: 1 }, pairedItem: { item: 0 } },
			{ json: { i: 0, n: 2 }, pairedItem: { item: 0 } },
			{ json: { i: 1, n: 1 }, pairedItem: { item: 1 } },
			{ json: { i: 1, n: 2 }, pairedItem: { item: 1 } },
		]);
	});
});

describe('执行器：errcode 判定', () => {
	const build = (continueOnFail = false) =>
		createFakeContext({
			parameters: { resource: 'customer', operation: 'demo' },
			itemParameters: [{ chat_id: 'c0' }, { chat_id: 'c1' }, { chat_id: 'c2' }],
			items: [{ json: {} }, { json: {} }, { json: {} }],
			credentials: { wechatWeComApi: freshCred() },
			continueOnFail,
		});

	it('errcode 不为 0 时抛 NodeApiError，信息包含 errcode 与 errmsg', async () => {
		const { ctx, httpRequestWithAuthentication } = build();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40003, errmsg: 'invalid userid' }),
		);
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40003');
		expect(error.message).toContain('invalid userid');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('开启 continueOnFail 时第 2 个 item 输出错误信息，第 1、3 个正常输出', async () => {
		const { ctx, httpRequestWithAuthentication } = build(true);
		httpRequestWithAuthentication.mockImplementation(
			async (_type: string, options: IDataObject) => {
				const chatId = (options.body as IDataObject).chat_id;
				return chatId === 'c1'
					? fullResponse({ errcode: 40003, errmsg: 'invalid userid' })
					: fullResponse({ errcode: 0, chat_id: chatId });
			},
		);
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(output).toHaveLength(3);
		expect(output[0]).toEqual({ json: { errcode: 0, chat_id: 'c0' }, pairedItem: { item: 0 } });
		expect(output[1].pairedItem).toEqual({ item: 1 });
		expect(output[1].json.error).toEqual(expect.stringContaining('40003'));
		expect(output[1].json.error).toEqual(expect.stringContaining('invalid userid'));
		expect(output[2]).toEqual({ json: { errcode: 0, chat_id: 'c2' }, pairedItem: { item: 2 } });
	});

	it.each([
		[48002, '客户联系'],
		[60020, '可信 IP'],
	])('customer 资源 errcode %d 命中提示表，description 包含「%s」', async (errcode, hint) => {
		const { ctx, httpRequestWithAuthentication } = build();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode, errmsg: 'some error' }),
		);
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error.message).toContain(String(errcode));
		expect(error.description).toContain(hint);
	});

	it('customer 资源返回 45009 时不给消息推送提示', async () => {
		const { ctx, httpRequestWithAuthentication } = build();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 45009, errmsg: 'api freq out of limit' }),
		);
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('45009');
		expect(error.description ?? '').not.toContain('消息推送');
	});

	it('customer 资源返回 93000 时不给消息推送 key 提示', async () => {
		const { ctx, httpRequestWithAuthentication } = build();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 93000, errmsg: 'invalid webhook url' }),
		);
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('93000');
		expect(error.description ?? '').not.toContain('消息推送');
	});

	it('messagePush 资源声明式请求返回 45009 时给消息推送限频提示', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'messagePush', operation: 'send', msgtype: 'text' },
			credentials: { wechatWeComMessagePushApi: { key: 'K' } },
		});
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 45009, errmsg: 'freq' });
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error.description).toContain('每个消息推送');
		expect(error.description).toContain('20 条');
	});

	it('messagePush 资源声明式请求返回 93000 时给 key 核对提示', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'messagePush', operation: 'send', msgtype: 'text' },
			credentials: { wechatWeComMessagePushApi: { key: 'K' } },
		});
		httpRequestWithAuthentication.mockResolvedValue({
			errcode: 93000,
			errmsg: 'invalid webhook url',
		});
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error.message).toMatch(/93000.*invalid webhook url/);
		expect(error.description).toContain('36 位');
		expect(error.description).toContain('智能机器人');
	});

	it.each([
		['messagePush', '消息推送'],
		['custom', undefined],
	])('自定义 execute 输出 45009 时按资源 %s 的来源取提示', async (resource, hint) => {
		customExecute.mockReset();
		customExecute.mockResolvedValue({ errcode: 45009, errmsg: 'freq' });
		const { ctx } = createFakeContext({ parameters: { resource, operation: 'run' } });
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		if (hint) expect(error.description).toContain(hint);
		else expect(error.description ?? '').not.toContain('消息推送');
	});

	it('自定义 execute 返回的 errcode 也按失败处理', async () => {
		customExecute.mockReset();
		customExecute.mockResolvedValue({ errcode: 93000, errmsg: 'invalid webhook url' });
		const { ctx } = createFakeContext({ parameters: { resource: 'custom', operation: 'run' } });
		await expect(executeWechatWeCom(ctx, resources)).rejects.toThrow(/93000.*invalid webhook url/);
	});

	it('自定义 execute 返回两条且第 2 条带 errcode 时，开启 continueOnFail 该 item 只输出一条错误', async () => {
		customExecute.mockReset();
		customExecute.mockResolvedValue([
			{ errcode: 0, n: 1 },
			{ errcode: 40003, errmsg: 'invalid userid' },
		]);
		const { ctx } = createFakeContext({
			parameters: { resource: 'custom', operation: 'run' },
			continueOnFail: true,
		});
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(output).toHaveLength(1);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toEqual(expect.stringContaining('40003'));
	});

	it('48002 且开启 continueOnFail 时，错误 item 带上提示表中的 description', async () => {
		const { ctx, httpRequestWithAuthentication } = build(true);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 48002, errmsg: 'api forbidden' }),
		);
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(output).toHaveLength(3);
		expect(output[0].json.error).toEqual(expect.stringContaining('48002'));
		expect(output[0].json.description).toEqual(expect.stringContaining('客户联系'));
	});

	it('没有 description 的错误，continueOnFail 输出中不带 description 字段', async () => {
		const { ctx, httpRequestWithAuthentication } = build(true);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40003, errmsg: 'invalid userid' }),
		);
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(Object.keys(output[0].json)).toEqual(['error']);
	});

	it('资源没有对应凭证时声明式请求直接报错，不回落到 API 凭证', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'response', operation: 'demo', chat_id: 'c0' },
			credentials: { wechatWeComApi: freshCred() },
		});
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('资源 response 不支持声明式请求');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it('自定义 execute 抛出普通 Error 时包装为 NodeOperationError', async () => {
		customExecute.mockReset();
		customExecute.mockRejectedValue(new Error('本地校验失败'));
		const { ctx } = createFakeContext({ parameters: { resource: 'custom', operation: 'run' } });
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('本地校验失败');
	});
});

describe('执行器：access_token 缓存与失效重试', () => {
	const build = (cred: IDataObject) =>
		createFakeContext({
			parameters: { resource: 'customer', operation: 'demo', chat_id: 'c0' },
			credentials: { wechatWeComApi: cred },
		});

	it('缓存距过期还有 1 小时，直接请求，不触发刷新', async () => {
		const { ctx, httpRequestWithAuthentication } = build(freshCred());
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await executeWechatWeCom(ctx, resources);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication.mock.calls[0][2]).toBeUndefined();
	});

	it.each([
		['expiresAt 为 0', { ...API_CRED, sessionToken: '', expiresAt: 0 }],
		['expiresAt 缺失', { ...API_CRED, sessionToken: '' }],
	])('首次调用（%s、sessionToken 为空）先刷新再请求业务接口', async (_label, cred) => {
		const { ctx, httpRequestWithAuthentication } = build(cred);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await executeWechatWeCom(ctx, resources);
		const [refresh, business] = httpRequestWithAuthentication.mock.calls;
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(refresh[1].url).toBe('/cgi-bin/get_api_domain_ip');
		expect(refresh[2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(business[1].url).toBe('/cgi-bin/demo');
		expect(business[2]).toBeUndefined();
	});

	it('缓存距过期不足 5 分钟，先强制刷新再请求业务接口', async () => {
		const { ctx, httpRequestWithAuthentication } = build({
			...API_CRED,
			expiresAt: Date.now() + 60 * 1000,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await executeWechatWeCom(ctx, resources);
		const [refresh, business] = httpRequestWithAuthentication.mock.calls;
		expect(refresh[1].url).toBe('/cgi-bin/get_api_domain_ip');
		expect(refresh[2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(refresh[2].credentialsDecrypted.data.corpid).toBe('ww1');
		expect(business[1].url).toBe('/cgi-bin/demo');
		expect(business[2]).toBeUndefined();
	});

	it('首次返回 42001 后强制刷新并重放，重试成功时正常输出', async () => {
		const { ctx, httpRequestWithAuthentication } = build(freshCred());
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 42001, errmsg: 'access_token expired' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, ok: true }));
		const [output] = await executeWechatWeCom(ctx, resources);
		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls.filter(isBusinessCall)).toHaveLength(2);
		expect(calls[1][0]).toBe('wechatWeComApi');
		expect(calls[1][1].body).toEqual(calls[0][1].body);
		expect(calls[1][1]).toMatchObject({ returnFullResponse: true, encoding: 'arraybuffer' });
		expect(calls[1][2].credentialsDecrypted).toMatchObject({
			id: 'wechatWeComApi-id',
			type: 'wechatWeComApi',
			data: { sessionToken: '', corpid: 'ww1' },
		});
		expect(output).toEqual([{ json: { errcode: 0, ok: true }, pairedItem: { item: 0 } }]);
	});

	it('重试仍返回 40014 时按接口错误报错，业务请求总共只发出 2 次', async () => {
		const { ctx, httpRequestWithAuthentication } = build(freshCred());
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40014, errmsg: 'invalid access_token' }),
		);
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40014');
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(2);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});
});

describe('wechatWeComRequest：传入请求选项构造函数', () => {
	const buildForm = () => {
		const form = new FormData();
		form.append('media', Buffer.from('X'), { filename: 'x.txt', contentType: 'text/plain' });
		return {
			method: 'POST' as const,
			url: '/cgi-bin/media/upload',
			qs: { type: 'file' },
			headers: form.getHeaders(),
			body: form,
		};
	};

	it('未触发重放时构造函数只调用一次', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, media_id: 'M' }));
		const factory = jest.fn(buildForm);
		const res = await wechatWeComRequest(ctx, factory);
		expect(factory).toHaveBeenCalledTimes(1);
		expect(res.json.media_id).toBe('M');
	});

	it('首次返回 40014 时再次调用构造函数，重放的 body 是新的 FormData 实例', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 40014, errmsg: 'invalid access_token' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, media_id: 'M' }));
		const factory = jest.fn(async () => buildForm());
		await wechatWeComRequest(ctx, factory);
		const [first, second] = httpRequestWithAuthentication.mock.calls.map((c) => c[1]);
		expect(factory).toHaveBeenCalledTimes(2);
		expect(second.body).toBeInstanceOf(FormData);
		expect(second.body).not.toBe(first.body);
		expect((second.body as FormData).getBuffer().toString()).toContain('name="media"');
		expect(
			httpRequestWithAuthentication.mock.calls[1][2].credentialsDecrypted.data.sessionToken,
		).toBe('');
	});

	it('消息推送凭证下构造函数只调用一次', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext();
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 0, media_id: 'M' });
		const factory = jest.fn(buildForm);
		await wechatWeComRequest(ctx, factory, { credentialType: 'wechatWeComMessagePushApi' });
		expect(factory).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toBeInstanceOf(FormData);
	});
});

describe('执行器：消息推送凭证', () => {
	it('messagePush 资源只用 wechatWeComMessagePushApi，不读取 API 凭证、不刷新、不重试', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'messagePush', operation: 'send', msgtype: 'text' },
			credentials: { wechatWeComMessagePushApi: { key: 'K' } },
		});
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 42001, errmsg: 'expired' });
		await expect(executeWechatWeCom(ctx, resources)).rejects.toThrow(/42001/);
		expect(ctx.getCredentials).not.toHaveBeenCalled();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [type, options, extra] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComMessagePushApi');
		expect(options).toMatchObject({
			baseURL: 'https://qyapi.weixin.qq.com',
			url: '/cgi-bin/webhook/send',
			body: { msgtype: 'text' },
		});
		expect(extra).toBeUndefined();
	});

	it('wechatWeComRequest 指定消息推送凭证时成功返回 JSON', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext();
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 0, errmsg: 'ok' });
		const res = await wechatWeComRequest(
			ctx,
			{ method: 'POST', url: '/cgi-bin/webhook/send', body: {} },
			{ credentialType: 'wechatWeComMessagePushApi' },
		);
		expect(res).toEqual({ json: { errcode: 0, errmsg: 'ok' } });
	});
});

describe('执行器：附件响应', () => {
	it('content-disposition 为 attachment 时输出二进制', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': 'attachment; filename="a.png"',
				'content-type': 'image/png',
			},
			body: Buffer.from('PNG'),
		});
		const res = await wechatWeComRequest(ctx, { method: 'GET', url: '/cgi-bin/media/get' });
		expect(res.binary?.data).toMatchObject({ fileName: 'a.png', mimeType: 'image/png' });
	});

	it('响应不是 JSON 时抛 NodeOperationError，description 带上 content-type 与 itemIndex', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-type': 'text/html; charset=utf-8' },
			body: Buffer.from('<html><body>502 Bad Gateway</body></html>'),
		});
		const error = await wechatWeComRequest(
			ctx,
			{ method: 'GET', url: '/cgi-bin/demo' },
			{ itemIndex: 2 },
		).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(NON_JSON_RESPONSE_MESSAGE);
		expect(error.description).toContain('text/html');
		expect(error.context.itemIndex).toBe(2);
	});

	it('响应不是 JSON 且没有 content-type 时 description 写明未知', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {},
			body: Buffer.from('not json'),
		});
		const error = await wechatWeComRequest(ctx, { method: 'GET', url: '/cgi-bin/demo' }).catch(
			(e) => e,
		);
		expect(error.message).toBe(NON_JSON_RESPONSE_MESSAGE);
		expect(error.description).toContain('未知');
	});

	it('正常 JSON 响应输出不变', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			credentials: { wechatWeComApi: freshCred() },
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, list: [1] }, { 'content-type': 'application/json' }),
		);
		const res = await wechatWeComRequest(ctx, { method: 'GET', url: '/cgi-bin/demo' });
		expect(res).toEqual({ json: { errcode: 0, list: [1] } });
	});
});

describe('getErrcodeHint：按来源选取提示', () => {
	it.each([
		[45009, { credentialType: 'wechatWeComMessagePushApi', resource: 'messagePush' }, '消息推送'],
		[45009, { credentialType: 'wechatWeComApi', resource: 'message' }, undefined],
		[93000, { credentialType: 'wechatWeComMessagePushApi', resource: 'messagePush' }, '36 位'],
		[93000, { credentialType: 'wechatWeComMessagePushApi' }, '智能机器人'],
		[93000, { credentialType: 'wechatWeComApi', resource: 'message' }, undefined],
		[93000, { credentialType: 'wechatWeComApi', resource: 'customer' }, undefined],
		[93000, {}, undefined],
		[48002, { credentialType: 'wechatWeComApi', resource: 'customer' }, '客户联系'],
		[48002, { credentialType: 'wechatWeComApi', resource: 'generic' }, '有权调用该接口'],
		[48002, { credentialType: 'wechatWeComApi', resource: 'media' }, undefined],
		[48002, { credentialType: 'wechatWeComApi', resource: 'message' }, undefined],
		[60020, { credentialType: 'wechatWeComApi', resource: 'media' }, '可信 IP'],
		[60020, { credentialType: 'wechatWeComApi' }, '可信 IP'],
		[60020, { credentialType: 'wechatWeComMessagePushApi', resource: 'messagePush' }, undefined],
		[40003, { credentialType: 'wechatWeComApi', resource: 'customer' }, undefined],
		[40013, { credentialType: 'wechatWeComApi', resource: 'generic' }, undefined],
		[40001, { credentialType: 'wechatWeComApi', resource: 'generic' }, undefined],
	])('errcode %d、来源 %j 时提示包含 %s', (errcode, source, hint) => {
		const result = getErrcodeHint(errcode, source);
		if (hint) expect(result).toContain(hint);
		else expect(result).toBeUndefined();
	});
});

describe('getErrcodeHint：48002 按资源区分', () => {
	it('customer 与 generic 的提示互不包含对方的特征文字', () => {
		const customer = getErrcodeHint(48002, {
			credentialType: 'wechatWeComApi',
			resource: 'customer',
		});
		const generic = getErrcodeHint(48002, {
			credentialType: 'wechatWeComApi',
			resource: 'generic',
		});
		expect(customer).toContain(
			'客户联系接口需在凭证的「应用Secret(corpsecret)」中填写「客户联系」Secret',
		);
		expect(customer).not.toContain('有权调用该接口');
		expect(customer).not.toContain('通讯录');
		expect(generic).toContain('有权调用该接口');
		expect(generic).toContain('通讯录同步');
		expect(generic).not.toContain('在企业微信后台把该自建应用配置为客户联系的可调用应用');
	});
});

describe('执行器：Custom API Call', () => {
	it('CUSTOM_API_CALL_KEY 与 n8n 注入的取值一致', () => {
		expect(CUSTOM_API_CALL_KEY).toBe('__CUSTOM_API_CALL__');
	});

	it.each([
		['资源选中', { resource: CUSTOM_API_CALL_KEY }, ['Wechat WeCom 节点', '通用接口', '调用接口']],
		[
			'应用消息的操作选中',
			{ resource: 'message', operation: CUSTOM_API_CALL_KEY },
			['通用接口', '调用接口'],
		],
		[
			'消息推送的操作选中',
			{ resource: 'messagePush', operation: CUSTOM_API_CALL_KEY },
			['HTTP Request', 'Wechat WeCom Message Push API'],
		],
		['被动回复的操作选中', { resource: 'response', operation: CUSTOM_API_CALL_KEY }, ['不支持']],
	])('%s时报出明确的错误，且不发请求、不读凭证', async (_label, parameters, keywords) => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters,
			credentials: {
				wechatWeComApi: freshCred(),
				wechatWeComMessagePushApi: { key: 'K' },
			},
		});
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		for (const keyword of keywords) expect(error.message).toContain(keyword);
		expect(error.message).not.toContain('Could not get parameter');
		expect(error.message).not.toContain('不支持的操作');
		expect(error.message).not.toContain('未定义的参数');
		expect(error.description).toBeTruthy();
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it('API 凭证资源的操作选中时说明 HTTP Request 中 token 过期不会自动刷新', async () => {
		const { ctx } = createFakeContext({
			parameters: { resource: 'customer', operation: CUSTOM_API_CALL_KEY },
		});
		const error = await executeWechatWeCom(ctx, resources).catch((e) => e);
		expect(error.description).toContain('HTTP Request');
		expect(error.description).toContain('不会自动刷新');
	});

	it('开启 continueOnFail 时作为错误 item 输出 error 与 description', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: CUSTOM_API_CALL_KEY },
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
		});
		const [output] = await executeWechatWeCom(ctx, resources);
		expect(output).toHaveLength(2);
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
		expect(Object.keys(output[0].json)).toEqual(['error', 'description']);
		expect(output[0].json.error).toEqual(expect.stringContaining('通用接口'));
		expect(output[0].json.description).toEqual(
			expect.stringContaining('Wechat WeCom Message Push API'),
		);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('企业微信执行器：剔除空值字段（pruneEmpty）', () => {
	it('剔除 undefined、空字符串、空数组、只含空字符串的数组、空对象，保留 0、false 与 null', () => {
		expect(
			pruneEmpty({
				a: undefined,
				b: '',
				c: [],
				d: ['', ''],
				e: {},
				f: { g: [''] },
				h: 0,
				i: false,
				j: null,
				k: ['x', ''],
				l: [{ m: '' }, { n: 1 }],
			}),
		).toEqual({ h: 0, i: false, j: null, k: ['x'], l: [{ n: 1 }] });
	});
});
