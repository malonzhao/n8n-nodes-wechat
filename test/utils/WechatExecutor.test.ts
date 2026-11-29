import { IDataObject, IExecuteFunctions, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	buildGenericApiRequest,
	createWechatExecutor,
	CUSTOM_API_CALL_KEY,
	WechatExecutorConfig,
} from '../../utils/WechatExecutor';
import { createFakeContext, fullResponse } from '../helpers/fakeExecuteFunctions';

const freshCred = (baseURL: string) => ({
	baseURL,
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

const makeConfig = (overrides: Partial<WechatExecutorConfig>): WechatExecutorConfig => ({
	productName: '产品',
	baseURL: 'https://base.invalid',
	tokenInvalidErrcodes: [],
	resourceCredentials: {},
	errcodeHints: {},
	customApiCallError: (ctx, _resource, _operation, itemIndex) =>
		new NodeOperationError(ctx.getNode(), 'Custom API Call', { itemIndex }),
	staticAuthCredentials: [],
	...overrides,
});

const customApiCallA = jest.fn(
	(ctx: IExecuteFunctions, resource: string, operation: string | undefined, itemIndex: number) =>
		new NodeOperationError(ctx.getNode(), `A 不支持 Custom API Call：${resource}/${operation}`, {
			itemIndex,
		}),
);

const executorA = createWechatExecutor(
	makeConfig({
		productName: '产品甲',
		baseURL: 'https://a.invalid',
		tokenInvalidErrcodes: [40014],
		resourceCredentials: { demo: 'credA' },
		errcodeHints: { 50001: { hint: '甲的提示' } },
		customApiCallError: customApiCallA,
	}),
);

const executorB = createWechatExecutor(
	makeConfig({
		productName: '产品乙',
		baseURL: 'https://b.invalid',
		tokenInvalidErrcodes: [40001],
		resourceCredentials: { demo: 'credB', push: 'credStatic' },
		errcodeHints: { 50001: [{ resource: 'demo', hint: '乙的提示' }] },
		staticAuthCredentials: ['credStatic'],
	}),
);

const declarative = {
	option: {
		name: 'send',
		value: 'send',
		routing: { request: { method: 'POST', url: '/cgi-bin/demo', body: { msg: '' } } },
	},
	description: [],
};

const resources = {
	demo: { description: [], send: declarative },
	push: { description: [], send: declarative },
};

const credentials = {
	credA: freshCred('https://a.invalid'),
	credB: freshCred('https://b.invalid'),
	credStatic: { key: 'K' },
};

const isBusinessCall = (call: unknown[]) => (call[1] as IDataObject).url === '/cgi-bin/demo';

const demoContext = (resource = 'demo') =>
	createFakeContext({
		parameters: { resource, operation: 'send', msg: 'hi' },
		credentials,
	});

describe('共用执行器：实例间报错与提示隔离', () => {
	it('同一 errcode 在两个实例中给出各自的报错前缀与提示', async () => {
		const a = demoContext();
		a.httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 50001, errmsg: 'bad' }),
		);
		const b = demoContext();
		b.httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 50001, errmsg: 'bad' }),
		);
		const errorA = await executorA.execute(a.ctx, resources).catch((e) => e);
		const errorB = await executorB.execute(b.ctx, resources).catch((e) => e);
		expect(errorA).toBeInstanceOf(NodeApiError);
		expect(errorA.message).toBe('产品甲接口返回错误：errcode=50001，errmsg=bad');
		expect(errorA.description).toBe('甲的提示');
		expect(errorB).toBeInstanceOf(NodeApiError);
		expect(errorB.message).toBe('产品乙接口返回错误：errcode=50001，errmsg=bad');
		expect(errorB.description).toBe('乙的提示');
	});

	it('getErrcodeHint 只读取本实例的登记表，并按来源过滤', () => {
		expect(executorA.getErrcodeHint(50001)).toBe('甲的提示');
		expect(executorB.getErrcodeHint(50001, { resource: 'demo' })).toBe('乙的提示');
		expect(executorB.getErrcodeHint(50001, { resource: 'push' })).toBeUndefined();
		expect(executorA.getErrcodeHint(40014)).toBeUndefined();
	});

	it('非 JSON 响应的报错使用各自的产品名', async () => {
		expect(executorA.nonJsonResponseMessage).toBe('产品甲接口返回的内容不是 JSON');
		expect(executorB.nonJsonResponseMessage).toBe('产品乙接口返回的内容不是 JSON');
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-type': 'text/html' },
			body: Buffer.from('<html></html>'),
		});
		const error = await executorB.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('产品乙接口返回的内容不是 JSON');
	});

	it('分页游标重复的说明使用本实例的产品名', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, list: [], next_cursor: 'C' }),
		);
		const error = await executorA
			.requestAllPages(
				ctx,
				{ method: 'POST', url: '/cgi-bin/demo', body: {} },
				{ itemsField: 'list', cursorParam: 'cursor', nextCursorField: 'next_cursor' },
				{ credentialType: 'credA', resource: 'demo', itemIndex: 0 },
			)
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.description).toBe('产品甲返回的 next_cursor 与之前的页相同，继续翻页会无限循环');
	});
});

describe('共用执行器：按配置重放 errcode', () => {
	it.each([
		['甲', executorA, 40014],
		['乙', executorB, 40001],
	])(
		'%s 配置的 errcode 触发一次重放，重放后仍失败只发两次业务调用',
		async (_name, executor, code) => {
			const { ctx, httpRequestWithAuthentication } = demoContext();
			httpRequestWithAuthentication.mockResolvedValue(
				fullResponse({ errcode: code, errmsg: 'invalid' }),
			);
			await expect(executor.execute(ctx, resources)).rejects.toThrow(new RegExp(`errcode=${code}`));
			const calls = httpRequestWithAuthentication.mock.calls.filter(isBusinessCall);
			expect(calls).toHaveLength(2);
			expect(calls[0][2]).toBeUndefined();
			expect(calls[1][2]).toMatchObject({ credentialsDecrypted: { data: { sessionToken: '' } } });
		},
	);

	it('重放成功时输出重放后的响应', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 40001, errmsg: 'invalid' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, ok: true }));
		const [output] = await executorB.execute(ctx, resources);
		expect(output).toEqual([{ json: { errcode: 0, ok: true }, pairedItem: { item: 0 } }]);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});

	it.each([
		['甲', executorA, 40001],
		['乙', executorB, 40014],
	])('%s 未配置的 errcode 不重放，只发一次业务调用', async (_name, executor, code) => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: code, errmsg: 'invalid' }),
		);
		await expect(executor.execute(ctx, resources)).rejects.toThrow(new RegExp(`errcode=${code}`));
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
	});
});

describe('共用执行器：staticAuthCredentials', () => {
	it('列出的凭证直接带认证请求，不读取凭证换 token、不重放，并以 config.baseURL 补全地址', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 40001, errmsg: 'invalid' });
		await expect(executorB.execute(ctx, resources)).rejects.toThrow(
			'产品乙接口返回错误：errcode=40001，errmsg=invalid',
		);
		expect(ctx.getCredentials).not.toHaveBeenCalled();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [type, options, extra] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('credStatic');
		expect(options).toEqual({
			baseURL: 'https://b.invalid',
			json: true,
			method: 'POST',
			url: '/cgi-bin/demo',
			qs: {},
			body: { msg: 'hi' },
		});
		expect(extra).toBeUndefined();
	});

	it('未列出的凭证读取凭证并使用凭证中的 baseURL', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await executorB.execute(ctx, resources);
		expect(ctx.getCredentials).toHaveBeenCalledWith('credB');
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('credB');
		expect(options).toMatchObject({ baseURL: 'https://b.invalid', returnFullResponse: true });
	});
});

describe('共用执行器：Custom API Call', () => {
	beforeEach(() => customApiCallA.mockClear());

	it('资源选中 Custom API Call 时以 operation 为 undefined 调用 customApiCallError', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: CUSTOM_API_CALL_KEY, operation: 'send' },
			credentials,
		});
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(customApiCallA).toHaveBeenCalledTimes(1);
		expect(customApiCallA).toHaveBeenCalledWith(ctx, CUSTOM_API_CALL_KEY, undefined, 0);
		expect(error).toBe(customApiCallA.mock.results[0].value);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('操作选中 Custom API Call 时传入资源名与操作值', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'demo', operation: CUSTOM_API_CALL_KEY },
			credentials,
		});
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(customApiCallA).toHaveBeenCalledTimes(1);
		expect(customApiCallA).toHaveBeenCalledWith(ctx, 'demo', CUSTOM_API_CALL_KEY, 0);
		expect(error).toBe(customApiCallA.mock.results[0].value);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('出错时继续时按 item 下标调用并输出失败项', async () => {
		const { ctx } = createFakeContext({
			parameters: { operation: CUSTOM_API_CALL_KEY },
			itemParameters: [{ resource: 'demo' }, { resource: CUSTOM_API_CALL_KEY }],
			items: [{ json: {} }, { json: {} }],
			credentials,
			continueOnFail: true,
		});
		const [output] = await executorA.execute(ctx, resources);
		expect(customApiCallA.mock.calls.map((c) => c.slice(1))).toEqual([
			['demo', CUSTOM_API_CALL_KEY, 0],
			[CUSTOM_API_CALL_KEY, undefined, 1],
		]);
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
		expect(output[1].json.error).toBe(`A 不支持 Custom API Call：${CUSTOM_API_CALL_KEY}/undefined`);
	});
});

describe('共用执行器：通用接口校验', () => {
	it('路径报错说明使用调用方传入的示例路径', () => {
		const { ctx } = createFakeContext({ parameters: { method: 'GET', path: 'cgi-bin/x' } });
		expect(() => buildGenericApiRequest(ctx, 0, '/cgi-bin/ticket/getticket')).toThrow(
			expect.objectContaining({
				message: '接口路径需以 / 开头，且不能是完整地址',
				description: '例如 /cgi-bin/ticket/getticket，节点会把它拼接到凭证中的接口基础地址之后',
			}),
		);
	});

	it('合并路径查询串与查询参数，并拒绝任意大小写的 access_token', () => {
		const { ctx } = createFakeContext({
			parameters: {
				method: 'POST',
				path: '/cgi-bin/x?a=1',
				queryParameters: { parameters: [{ name: 'b', value: '2' }] },
				jsonBody: { k: 'v' },
			},
		});
		expect(buildGenericApiRequest(ctx, 0, '/e')).toEqual({
			method: 'POST',
			url: '/cgi-bin/x',
			qs: { a: '1', b: '2' },
			body: { k: 'v' },
		});
		const bad = createFakeContext({
			parameters: { method: 'GET', path: '/cgi-bin/x?Access_Token=1' },
		});
		expect(() => buildGenericApiRequest(bad.ctx, 0, '/e')).toThrow('不需要填写 access_token');
	});
});
