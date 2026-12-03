import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import {
	assertUploadBinary,
	BINARY_FIELD_LABEL,
	buildGenericApiRequest,
	createWechatExecutor,
	CUSTOM_API_CALL_KEY,
	toUploadSource,
	WechatExecutorConfig,
} from '../../utils/WechatExecutor';
import { PROXY_HINT, toTokenRequestError } from '../../utils/CredentialProxy';
import {
	binaryItem,
	createFakeContext,
	FakeContextOptions,
	fullResponse,
} from '../helpers/fakeExecuteFunctions';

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
				message: '「接口路径」需以 / 开头，且不能是完整地址',
				description:
					'例如 /cgi-bin/ticket/getticket，节点会把它拼接到接口域名之后（公众号为 https://api.weixin.qq.com，企业微信为 https://qyapi.weixin.qq.com）',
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

/** 声明了 kind 的分页测试使用的请求上下文。 */
const pageContext = { credentialType: 'credA', resource: 'demo', itemIndex: 0 };

/** 按顺序返回给定响应的分页测试上下文。 */
const pagedContext = (...responses: IDataObject[]) => {
	const fake = demoContext();
	for (const response of responses) {
		fake.httpRequestWithAuthentication.mockResolvedValueOnce(fullResponse(response));
	}
	return fake;
};

/** 取出各次业务请求中指定位置的参数。 */
const sentParams = (mock: jest.Mock, target: 'body' | 'qs' = 'body') =>
	mock.mock.calls.filter(isBusinessCall).map((call) => (call[1] as IDataObject)[target]);

/** 生成 id 从 start 开始的 n 条记录。 */
const idRecords = (start: number, n: number) =>
	Array.from({ length: n }, (_, k) => ({ id: start + k }));

describe('共用执行器：cursor 分页', () => {
	it('未设置 firstCursor 时第一页不带游标，按 nextCursorField 翻页，游标为空时结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, list: [{ n: 1 }], next: 'C1' },
			{ errcode: 0, list: [{ n: 2 }], next: '' },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { a: 1, cursor: 'IGNORED' } },
			{ kind: 'cursor', itemsPath: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([{ a: 1 }, { a: 1, cursor: 'C1' }]);
		expect(records).toEqual([{ json: { n: 1 } }, { json: { n: 2 } }]);
	});

	it('响应中没有游标字段时结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext({ errcode: 0, list: [{ n: 1 }] });
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{ kind: 'cursor', itemsPath: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
			pageContext,
		);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
		expect(records).toHaveLength(1);
	});

	it('第一页携带 firstCursor，数值游标按数值回传', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, list: [{ n: 1 }, { n: 2 }], msgid: 20165258 },
			{ errcode: 0, list: [{ n: 3 }], msgid: 20165300 },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { number: 2, msgid: 999 } },
			{
				kind: 'cursor',
				itemsPath: 'list',
				cursorParam: 'msgid',
				nextCursorField: 'msgid',
				pageSizeParam: 'number',
				firstCursor: 1,
			},
			pageContext,
		);
		const bodies = sentParams(httpRequestWithAuthentication) as IDataObject[];
		expect(bodies).toEqual([
			{ number: 2, msgid: 1 },
			{ number: 2, msgid: 20165258 },
		]);
		expect(typeof bodies[0].msgid).toBe('number');
		expect(typeof bodies[1].msgid).toBe('number');
		expect(records).toHaveLength(3);
	});

	it('设置 pageSizeParam 时本页数量不足一页即结束，即使游标不为空', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext({
			errcode: 0,
			list: [{ n: 1 }],
			next: 'C1',
		});
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { size: 2 } },
			{
				kind: 'cursor',
				itemsPath: 'list',
				cursorParam: 'cursor',
				nextCursorField: 'next',
				pageSizeParam: 'size',
			},
			pageContext,
		);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
		expect(records).toHaveLength(1);
	});

	it('按点号路径取记录，字符串记录按 wrapKey 包装，没有 body 时游标放在 qs', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ total: 3, count: 2, data: { openid: ['o1', 'o2'] }, next_openid: 'o2' },
			{ total: 3, count: 1, data: { openid: ['o3'] }, next_openid: 'o3' },
			{ total: 3, count: 0, next_openid: '' },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'GET', url: '/cgi-bin/demo', qs: {} },
			{
				kind: 'cursor',
				itemsPath: 'data.openid',
				cursorParam: 'next_openid',
				nextCursorField: 'next_openid',
				wrapKey: 'openid',
			},
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication, 'qs')).toEqual([
			{},
			{ next_openid: 'o2' },
			{ next_openid: 'o3' },
		]);
		expect(records).toEqual([
			{ json: { openid: 'o1' } },
			{ json: { openid: 'o2' } },
			{ json: { openid: 'o3' } },
		]);
	});

	it('没有 wrapKey 时字符串记录原样输出，对象记录不受 wrapKey 影响', async () => {
		const plain = pagedContext({ errcode: 0, list: ['a'] });
		const plainRecords = await executorA.requestAllPages(
			plain.ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{ kind: 'cursor', itemsPath: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
			pageContext,
		);
		expect(plainRecords).toEqual([{ json: 'a' }]);
		const wrapped = pagedContext({ errcode: 0, list: [{ n: 1 }] });
		const wrappedRecords = await executorA.requestAllPages(
			wrapped.ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{
				kind: 'cursor',
				itemsPath: 'list',
				cursorParam: 'cursor',
				nextCursorField: 'next',
				wrapKey: 'openid',
			},
			pageContext,
		);
		expect(wrappedRecords).toEqual([{ json: { n: 1 } }]);
	});

	it('itemsField 作为 itemsPath 的别名', async () => {
		const { ctx } = pagedContext({ errcode: 0, list: [{ n: 1 }] });
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{ kind: 'cursor', itemsField: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
			pageContext,
		);
		expect(records).toEqual([{ json: { n: 1 } }]);
	});

	it('响应中取不到记录字段时视为空页，正常结束且不报错', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext({
			total: 2,
			count: 0,
			next_openid: 'o2',
		});
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'GET', url: '/cgi-bin/demo', qs: {} },
			{
				kind: 'cursor',
				itemsPath: 'data.openid',
				cursorParam: 'next_openid',
				nextCursorField: 'next_openid',
				wrapKey: 'openid',
			},
			pageContext,
		);
		expect(records).toEqual([]);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
	});

	it('空页的游标与上一页相同时正常结束，不报游标重复', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, list: [{ n: 1 }], next: 'C1' },
			{ errcode: 0, list: [], next: 'C1' },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{ kind: 'cursor', itemsPath: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
			pageContext,
		);
		expect(records).toEqual([{ json: { n: 1 } }]);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(2);
	});

	it('有记录且游标与之前某页相同时抛 NodeOperationError 并停止翻页', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, list: [{ n: 1 }], next: 'C1' },
			{ errcode: 0, list: [{ n: 2 }], next: 'C2' },
			{ errcode: 0, list: [{ n: 3 }], next: 'C1' },
		);
		const error = await executorA
			.requestAllPages(
				ctx,
				{ method: 'POST', url: '/cgi-bin/demo', body: {} },
				{ kind: 'cursor', itemsPath: 'list', cursorParam: 'cursor', nextCursorField: 'next' },
				pageContext,
			)
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('分页游标重复，已停止翻页：C1');
		expect(error.description).toBe('产品甲返回的 next 与之前的页相同，继续翻页会无限循环');
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(3);
	});

	it('返回的游标与 firstCursor 相同且有记录时报游标重复', async () => {
		const { ctx } = pagedContext({ errcode: 0, list: [{ n: 1 }], msgid: 1 });
		const error = await executorA
			.requestAllPages(
				ctx,
				{ method: 'POST', url: '/cgi-bin/demo', body: {} },
				{
					kind: 'cursor',
					itemsPath: 'list',
					cursorParam: 'msgid',
					nextCursorField: 'msgid',
					firstCursor: 1,
				},
				pageContext,
			)
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('分页游标重复，已停止翻页：1');
	});
});

describe('共用执行器：offset 分页', () => {
	it('第一页偏移量为 0，按本页记录数累加偏移量，已取记录数达到总数时结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, total_count: 45, item: idRecords(0, 20) },
			{ errcode: 0, total_count: 45, item: idRecords(20, 20) },
			{ errcode: 0, total_count: 45, item: idRecords(40, 5) },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { offset: 99, count: 20 } },
			{
				kind: 'offset',
				itemsPath: 'item',
				offsetParam: 'offset',
				countParam: 'count',
				totalField: 'total_count',
			},
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([
			{ offset: 0, count: 20 },
			{ offset: 20, count: 20 },
			{ offset: 40, count: 20 },
		]);
		expect(records).toHaveLength(45);
		expect(records[44]).toEqual({ json: { id: 44 } });
	});

	it('接口实际返回的数量少于 count 时，下一页偏移量按本页记录数计算', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, total_count: 5, item: idRecords(0, 3) },
			{ errcode: 0, total_count: 5, item: idRecords(3, 2) },
		);
		await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { offset: 0, count: 20 } },
			{
				kind: 'offset',
				itemsPath: 'item',
				offsetParam: 'offset',
				countParam: 'count',
				totalField: 'total_count',
			},
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([
			{ offset: 0, count: 20 },
			{ offset: 3, count: 20 },
		]);
	});

	it('响应中没有总数时翻到空页结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, comment: idRecords(0, 2) },
			{ errcode: 0, comment: [] },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { count: 2 } },
			{
				kind: 'offset',
				itemsPath: 'comment',
				offsetParam: 'begin',
				countParam: 'count',
				totalField: 'total',
			},
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([
			{ count: 2, begin: 0 },
			{ count: 2, begin: 2 },
		]);
		expect(records).toHaveLength(2);
	});

	it('第一页就是空页时输出 0 条记录', async () => {
		const { ctx } = pagedContext({ errcode: 0, total_count: 0, item: [] });
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { count: 20 } },
			{
				kind: 'offset',
				itemsPath: 'item',
				offsetParam: 'offset',
				countParam: 'count',
				totalField: 'total_count',
			},
			pageContext,
		);
		expect(records).toEqual([]);
	});
});

describe('共用执行器：maxId 分页', () => {
	/** queryBlockTmplMsg 形态的 maxId 分页声明。 */
	const maxIdPagination = {
		kind: 'maxId' as const,
		itemsPath: 'msginfo',
		cursorParam: 'largest_id',
		idField: 'id',
		pageSizeParam: 'limit',
		firstCursor: 0,
	};

	it('第一页游标为 firstCursor，下一页游标为本页最大的 id 且不加 1，本页不足一页时结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, msginfo: [{ id: 3 }, { id: 7 }, { id: 5 }] },
			{ errcode: 0, msginfo: [{ id: 9 }] },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { limit: 3, largest_id: 42 } },
			maxIdPagination,
			pageContext,
		);
		const bodies = sentParams(httpRequestWithAuthentication) as IDataObject[];
		expect(bodies).toEqual([
			{ limit: 3, largest_id: 0 },
			{ limit: 3, largest_id: 7 },
		]);
		expect(typeof bodies[1].largest_id).toBe('number');
		expect(records).toHaveLength(4);
	});

	it('字符串形式的 id 按数值取最大值', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, msginfo: [{ id: '9' }, { id: '10' }] },
			{ errcode: 0, msginfo: [] },
		);
		await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { limit: 2 } },
			maxIdPagination,
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([
			{ limit: 2, largest_id: 0 },
			{ limit: 2, largest_id: 10 },
		]);
	});

	it('本页为空时结束', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext({ errcode: 0, msginfo: [] });
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { limit: 2 } },
			maxIdPagination,
			pageContext,
		);
		expect(records).toEqual([]);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
	});

	it('记录字段是单个对象时视为一条记录', async () => {
		const msginfo = { id: 2, tmpl_msg_id: 'T' };
		const { ctx, httpRequestWithAuthentication } = pagedContext({ errcode: 0, msginfo });
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: { limit: 10 } },
			maxIdPagination,
			pageContext,
		);
		expect(records).toEqual([{ json: msginfo }]);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(1);
	});

	it('本页已满且最大 id 与之前的游标相同时报游标重复', async () => {
		const { ctx } = pagedContext(
			{ errcode: 0, msginfo: [{ id: 1 }, { id: 4 }] },
			{ errcode: 0, msginfo: [{ id: 4 }, { id: 4 }] },
		);
		const error = await executorA
			.requestAllPages(
				ctx,
				{ method: 'POST', url: '/cgi-bin/demo', body: { limit: 2 } },
				maxIdPagination,
				pageContext,
			)
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('分页游标重复，已停止翻页：4');
		expect(error.description).toBe(
			'产品甲返回记录中 id 的最大值与之前的页相同，继续翻页会无限循环',
		);
	});
});

describe('共用执行器：声明了 kind 的分页中途报错', () => {
	it('翻到第 2 页时 errcode 不为 0 抛 NodeApiError，不再继续请求', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, total_count: 4, item: idRecords(0, 2) },
			{ errcode: 45009, errmsg: 'reach max api daily quota limit' },
		);
		const error = await executorA
			.requestAllPages(
				ctx,
				{ method: 'POST', url: '/cgi-bin/demo', body: { count: 2 } },
				{
					kind: 'offset',
					itemsPath: 'item',
					offsetParam: 'offset',
					countParam: 'count',
					totalField: 'total_count',
				},
				pageContext,
			)
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'产品甲接口返回错误：errcode=45009，errmsg=reach max api daily quota limit',
		);
		expect(httpRequestWithAuthentication.mock.calls.filter(isBusinessCall)).toHaveLength(2);
	});
});

describe('共用执行器：没有 kind 的旧写法', () => {
	it('空页但游标不为空且未重复时继续翻页，游标转为字符串', async () => {
		const { ctx, httpRequestWithAuthentication } = pagedContext(
			{ errcode: 0, list: [], next_cursor: 1 },
			{ errcode: 0, list: [{ n: 1 }], next_cursor: '' },
		);
		const records = await executorA.requestAllPages(
			ctx,
			{ method: 'POST', url: '/cgi-bin/demo', body: {} },
			{ itemsField: 'list', cursorParam: 'cursor', nextCursorField: 'next_cursor' },
			pageContext,
		);
		expect(sentParams(httpRequestWithAuthentication)).toEqual([{}, { cursor: '1' }]);
		expect(records).toEqual([{ json: { n: 1 } }]);
	});
});

describe('共用执行器：protocol 扩展', () => {
	const protocol = {
		resolveBaseURL: jest.fn(async () => 'https://resolved.invalid'),
		prepareRequest: jest.fn(async (_ctx: IExecuteFunctions, options: IHttpRequestOptions) => ({
			...options,
			headers: { 'X-Demo': '1' },
			body: { ...(options.body as IDataObject), meta: 'm' },
		})),
		parseBody: jest.fn((text: string) => JSON.parse(text.replace(/"big":(\d+)/g, '"big":"$1"'))),
		readErrcode: jest.fn((data: unknown) => {
			const { ret } = (data ?? {}) as IDataObject;
			return ret === undefined || ret === 0 ? undefined : Number(ret);
		}),
		describeError: jest.fn((data: unknown) => `ret=${(data as IDataObject).ret}`),
	};

	const executorP = createWechatExecutor(
		makeConfig({
			productName: 'Bot',
			baseURL: 'https://p.invalid',
			resourceCredentials: { demo: 'credA', push: 'credStatic' },
			errcodeHints: { [-14]: { hint: '重新登录' } },
			staticAuthCredentials: ['credStatic'],
			protocol,
		}),
	);

	beforeEach(() => jest.clearAllMocks());

	it('基础地址取 resolveBaseURL，请求经 prepareRequest 改写后以原始字节请求', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(Buffer.from('{"ret":0}'));
		const [output] = await executorP.execute(ctx, resources);
		expect(output).toEqual([{ json: { ret: 0 }, pairedItem: { item: 0 } }]);
		expect(protocol.resolveBaseURL).toHaveBeenCalledWith(ctx, 'credStatic');
		expect(protocol.prepareRequest).toHaveBeenCalledWith(
			ctx,
			{
				baseURL: 'https://resolved.invalid',
				json: true,
				method: 'POST',
				url: '/cgi-bin/demo',
				qs: {},
				body: { msg: 'hi' },
			},
			'credStatic',
		);
		const [type, options, extra] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('credStatic');
		expect(options).toEqual({
			baseURL: 'https://resolved.invalid',
			json: true,
			encoding: 'arraybuffer',
			method: 'POST',
			url: '/cgi-bin/demo',
			qs: {},
			headers: { 'X-Demo': '1' },
			body: { msg: 'hi', meta: 'm' },
		});
		expect(extra).toBeUndefined();
	});

	it.each([
		['Buffer', Buffer.from('{"ret":0,"big":7225616052734251018}')],
		['string', '{"ret":0,"big":7225616052734251018}'],
		['ArrayBuffer', new Uint8Array(Buffer.from('{"ret":0,"big":7225616052734251018}')).buffer],
	])('%s 响应经 parseBody 解析，大数保留全部位数', async (_name, body) => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(body);
		const [output] = await executorP.execute(ctx, resources);
		expect(output[0].json).toEqual({ ret: 0, big: '7225616052734251018' });
		expect(protocol.parseBody).toHaveBeenCalledTimes(1);
	});

	it('响应已被解析成对象时原样使用，空响应视为空对象', async () => {
		const first = demoContext('push');
		first.httpRequestWithAuthentication.mockResolvedValue({ ret: 0, ok: true });
		const [objectOutput] = await executorP.execute(first.ctx, resources);
		expect(objectOutput[0].json).toEqual({ ret: 0, ok: true });
		const second = demoContext('push');
		second.httpRequestWithAuthentication.mockResolvedValue(Buffer.from(''));
		const [emptyOutput] = await executorP.execute(second.ctx, resources);
		expect(emptyOutput[0].json).toEqual({});
		expect(protocol.parseBody).not.toHaveBeenCalled();
	});

	it('parseBody 失败时以非 JSON 信息报错，英文产品名后补半角空格', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(Buffer.from('<html></html>'));
		const error = await executorP.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('Bot 接口返回的内容不是 JSON');
		expect(executorP.nonJsonResponseMessage).toBe('Bot 接口返回的内容不是 JSON');
	});

	it('按 readErrcode 判定，错误信息带 describeError 与 errmsg，提示按返回值匹配', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(
			Buffer.from('{"ret":-14,"errcode":0,"errmsg":"expired"}'),
		);
		const error = await executorP.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Bot 接口返回错误：ret=-14，errmsg=expired');
		expect(error.description).toBe('重新登录');
		expect(executorP.getErrcodeHint(-14)).toBe('重新登录');
	});

	it('配置 protocol 时 errcode 不为 0 但 readErrcode 返回 undefined 不报错', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(Buffer.from('{"ret":0,"errcode":50001}'));
		const [output] = await executorP.execute(ctx, resources);
		expect(output[0].json).toEqual({ ret: 0, errcode: 50001 });
	});

	it('未列入 staticAuthCredentials 的凭证不经过 protocol 的请求字段，错误判定仍用 readErrcode', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, ret: -14 }));
		const error = await executorP.execute(ctx, resources).catch((e) => e);
		expect(protocol.resolveBaseURL).not.toHaveBeenCalled();
		expect(protocol.prepareRequest).not.toHaveBeenCalled();
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			baseURL: 'https://a.invalid',
			returnFullResponse: true,
		});
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('Bot 接口返回错误：ret=-14，errmsg=');
	});

	it('调用方的 encoding 与 returnFullResponse 不会覆盖原始字节请求', async () => {
		const executorRaw = createWechatExecutor(
			makeConfig({
				productName: 'Bot3',
				resourceCredentials: { push: 'credStatic' },
				staticAuthCredentials: ['credStatic'],
				protocol: {
					prepareRequest: (_ctx, options) => ({
						...options,
						encoding: 'json',
						returnFullResponse: true,
					}),
				},
			}),
		);
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(Buffer.from('{"ret":0}'));
		await executorRaw.execute(ctx, resources);
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options.encoding).toBe('arraybuffer');
		expect(options).not.toHaveProperty('returnFullResponse');
	});

	it('带偏移量的 TypedArray 响应按其视图范围解析', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		const bytes = Buffer.from('xx{"ret":0,"big":7225616052734251018}yy');
		httpRequestWithAuthentication.mockResolvedValue(
			new Uint8Array(bytes.buffer, bytes.byteOffset + 2, bytes.length - 4),
		);
		const [output] = await executorP.execute(ctx, resources);
		expect(output[0].json).toEqual({ ret: 0, big: '7225616052734251018' });
	});

	it.each([
		['null', 'null'],
		['数组', '[{"ret":0}]'],
		['数字', '123'],
	])('响应解析结果为%s时以非 JSON 信息报错', async (_name, text) => {
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(Buffer.from(text));
		const error = await executorP.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('Bot 接口返回的内容不是 JSON');
	});

	it('protocol 各字段都省略时以 config.baseURL 请求并按 errcode 判定', async () => {
		const executorEmpty = createWechatExecutor(
			makeConfig({
				productName: 'Bot2',
				baseURL: 'https://empty.invalid',
				resourceCredentials: { push: 'credStatic' },
				staticAuthCredentials: ['credStatic'],
				protocol: {},
			}),
		);
		const { ctx, httpRequestWithAuthentication } = demoContext('push');
		httpRequestWithAuthentication.mockResolvedValue(
			Buffer.from('{"errcode":40001,"errmsg":"invalid"}'),
		);
		await expect(executorEmpty.execute(ctx, resources)).rejects.toThrow(
			'Bot2 接口返回错误：errcode=40001，errmsg=invalid',
		);
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			baseURL: 'https://empty.invalid',
			encoding: 'arraybuffer',
		});
	});
});

describe('共用执行器：上传前校验二进制字段', () => {
	const upload = (field: unknown): IHttpRequestOptions => ({
		method: 'POST',
		url: '/cgi-bin/upload',
		body: { mediaBINARY_PROPERTY_NAME: field } as IDataObject,
	});

	const contextWith = (items = [binaryItem('data', Buffer.from('X'), { fileName: 'a.jpg' })]) =>
		createFakeContext({ items }).ctx;

	const thrown = (fn: () => void) => {
		try {
			fn();
		} catch (error) {
			return error as NodeOperationError;
		}
		throw new Error('没有抛出错误');
	};

	it('「二进制字段」显示名常量为 二进制字段', () => {
		expect(BINARY_FIELD_LABEL).toBe('二进制字段');
	});

	it.each([
		['空字符串', ''],
		['undefined', undefined],
		['null', null],
	])('字段名为%s时报「二进制字段」不能为空', (_name, field) => {
		const error = thrown(() => assertUploadBinary(contextWith(), upload(field), 0));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二进制字段」不能为空');
		expect(error.description).toContain('「二进制字段」');
	});

	it('输入 item 中没有该字段时报错，信息含显示名与字段名，说明指引核对输入面板', () => {
		const error = thrown(() => assertUploadBinary(contextWith(), upload('file'), 0));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('输入 item 中没有「二进制字段」指定的二进制数据：file');
		expect(error.description).toBe(
			'请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「二进制字段」',
		);
	});

	it('按下标读取对应 item，字段存在时不报错', () => {
		const ctx = contextWith([
			{ json: {} },
			binaryItem('data', Buffer.from('X'), { fileName: 'a.jpg' }),
		]);
		expect(() => assertUploadBinary(ctx, upload('data'), 1)).not.toThrow();
		expect(() => assertUploadBinary(ctx, upload('data'), 0)).toThrow(/二进制字段/);
	});

	it('字段值是二进制数据对象时交给 n8n 处理，不校验', () => {
		const ctx = contextWith([{ json: {} }]);
		const options = upload({ data: 'WA==', mimeType: 'image/jpeg' });
		expect(() => assertUploadBinary(ctx, options, 0)).not.toThrow();
	});

	it.each([
		['没有二进制键', { media_id: 'M' }],
		['没有 body', undefined],
		['body 不是普通对象', 'raw'],
	])('请求体%s时不校验', (_name, body) => {
		const ctx = contextWith([{ json: {} }]);
		const options = { method: 'POST', url: '/cgi-bin/x', body } as IHttpRequestOptions;
		expect(() => assertUploadBinary(ctx, options, 0)).not.toThrow();
	});

	it('execute 在获取 access_token 之前完成校验，缺失时不发出任何请求', async () => {
		const uploadOperation = {
			option: {
				name: 'upload',
				value: 'upload',
				routing: {
					request: {
						method: 'POST',
						url: '/cgi-bin/upload',
						body: { mediaBINARY_PROPERTY_NAME: '' },
					},
				},
			},
			description: [],
		};
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: { resource: 'demo', operation: 'upload', mediaBINARY_PROPERTY_NAME: 'data' },
			items: [{ json: {} }],
			credentials: { credA: { baseURL: 'https://a.invalid', sessionToken: '', expiresAt: 0 } },
		});
		const error = await executorA
			.execute(ctx, { demo: { description: [], upload: uploadOperation } })
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('输入 item 中没有「二进制字段」指定的二进制数据：data');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('execute 中「二进制字段」求值为空字符串时报不能为空，不发出任何请求', async () => {
		const uploadOperation = {
			option: {
				name: 'upload',
				value: 'upload',
				routing: {
					request: {
						method: 'POST',
						url: '/cgi-bin/upload',
						body: { mediaBINARY_PROPERTY_NAME: '', note: '' },
					},
				},
			},
			description: [],
		};
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: {
				resource: 'demo',
				operation: 'upload',
				mediaBINARY_PROPERTY_NAME: '',
				note: 'x',
			},
			items: [binaryItem('data', Buffer.from('X'), { fileName: 'a.jpg' })],
			credentials: { credA: { baseURL: 'https://a.invalid', sessionToken: '', expiresAt: 0 } },
		});
		const error = await executorA
			.execute(ctx, { demo: { description: [], upload: uploadOperation } })
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二进制字段」不能为空');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('execute 中「二进制字段」求值为 null 时报不能为空，不发出任何请求', async () => {
		const uploadOperation = {
			option: {
				name: 'upload',
				value: 'upload',
				routing: {
					request: {
						method: 'POST',
						url: '/cgi-bin/upload',
						body: { mediaBINARY_PROPERTY_NAME: '', note: '' },
					},
				},
			},
			description: [],
		};
		const { ctx, httpRequestWithAuthentication, httpRequest } = createFakeContext({
			parameters: {
				resource: 'demo',
				operation: 'upload',
				mediaBINARY_PROPERTY_NAME: null,
				note: 'x',
			},
			items: [binaryItem('data', Buffer.from('X'), { fileName: 'a.jpg' })],
			credentials: { credA: { baseURL: 'https://a.invalid', sessionToken: '', expiresAt: 0 } },
		});
		const error = await executorA
			.execute(ctx, { demo: { description: [], upload: uploadOperation } })
			.catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二进制字段」不能为空');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest).not.toHaveBeenCalled();
	});
});

describe('共用执行器：凭证启用代理时的报错', () => {
	const proxyUrl = 'http://203.0.113.10:3128';
	const proxyCred = (extra: IDataObject = {}) => ({
		...freshCred('https://a.invalid'),
		proxyEnabled: true,
		proxyUrl,
		...extra,
	});
	const proxyContext = (cred: IDataObject = proxyCred(), extra: Partial<FakeContextOptions> = {}) =>
		createFakeContext({
			parameters: { resource: 'demo', operation: 'send', msg: 'hi' },
			credentials: { credA: cred },
			...extra,
		});
	const requestContext = { credentialType: 'credA', resource: 'demo', itemIndex: 0 };
	const businessOptions: IHttpRequestOptions = { method: 'POST', url: '/cgi-bin/demo', body: {} };

	it('业务请求抛出网络错误时改抛 NodeApiError：message 不变，description 为代理提示，带 itemIndex', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const original = new Error('connect ECONNREFUSED 203.0.113.10:3128');
		httpRequestWithAuthentication.mockRejectedValue(original);
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).not.toBe(original);
		expect(error.message).toBe('connect ECONNREFUSED 203.0.113.10:3128');
		expect(error.description).toBe(PROXY_HINT);
		expect(error.context.itemIndex).toBe(0);
	});

	it('原错误已是带 description 的 NodeApiError 时保留原说明，代理提示附在其后，并沿用 httpCode', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const original = new NodeApiError(
			ctx.getNode(),
			{ message: 'Bad gateway' },
			{
				message: 'Bad gateway - the service failed to handle your request',
				description: '代理返回 502',
				httpCode: '502',
			},
		);
		httpRequestWithAuthentication.mockRejectedValue(original);
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).not.toBe(original);
		expect(error.message).toBe('Bad gateway - the service failed to handle your request');
		expect(error.description).toBe(`代理返回 502；${PROXY_HINT}`);
		expect(error.httpCode).toBe('502');
		expect(error.context.itemIndex).toBe(0);
	});

	it('createHttpClient 换取 access_token 时抛出网络错误同样附带代理提示', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext(
			proxyCred({ sessionToken: '', expiresAt: 0 }),
		);
		httpRequestWithAuthentication.mockRejectedValue(new Error('socket hang up'));
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			url: '/cgi-bin/get_api_domain_ip',
		});
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('socket hang up');
		expect(error.description).toBe(PROXY_HINT);
	});

	it('token 失效后的重放抛出网络错误时附带代理提示', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 40014, errmsg: 'invalid' }))
			.mockRejectedValueOnce(new Error('socket hang up'));
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(httpRequestWithAuthentication.mock.calls[1][2]).toMatchObject({
			credentialsDecrypted: { data: { sessionToken: '' } },
		});
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('socket hang up');
		expect(error.description).toBe(PROXY_HINT);
	});

	it.each([
		[
			'socks5 协议',
			'socks5://203.0.113.10:1080',
			'「代理地址」只支持 http:// 或 https:// 开头的地址，不支持 socks5:// 代理',
		],
		[
			'带路径',
			'https://relay.example.com/wecom',
			'「代理地址」只能包含协议、主机与端口：请去掉路径、查询参数与片段',
		],
		[
			'为空',
			'',
			'启用代理后「代理地址」必填：请填写代理服务器地址，如 http://203.0.113.10:3128，或关闭「启用代理」',
		],
	])(
		'代理地址%s时抛 NodeOperationError，信息与凭证校验一致，不发出请求',
		async (_name, url, message) => {
			const { ctx, httpRequestWithAuthentication, httpRequest } = proxyContext(
				proxyCred({ proxyUrl: url, sessionToken: '', expiresAt: 0 }),
			);
			const error = await executorA.execute(ctx, resources).catch((e) => e);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(message);
			expect(error.context.itemIndex).toBe(0);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
			expect(httpRequest).not.toHaveBeenCalled();
		},
	);

	it('出错时继续时失败项输出 error 与带代理提示的 description，后续 item 继续执行', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext(proxyCred(), {
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
		});
		httpRequestWithAuthentication
			.mockRejectedValueOnce(new Error('socket hang up'))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, ok: true }));
		const [output] = await executorA.execute(ctx, resources);
		expect(output).toEqual([
			{ json: { error: 'socket hang up', description: PROXY_HINT }, pairedItem: { item: 0 } },
			{ json: { errcode: 0, ok: true }, pairedItem: { item: 1 } },
		]);
	});

	it('未启用代理时请求抛出的错误原样抛出，与改动前一致', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext(proxyCred({ proxyEnabled: false }));
		const original = new Error('socket hang up');
		httpRequestWithAuthentication.mockRejectedValue(original);
		await expect(executorA.request(ctx, businessOptions, requestContext)).rejects.toBe(original);

		const apiError = new NodeApiError(ctx.getNode(), { message: 'x' }, { description: '原说明' });
		httpRequestWithAuthentication.mockRejectedValue(apiError);
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(error).toBe(apiError);
		expect(error.description).toBe('原说明');
	});

	it('未启用代理时网络错误经 execute 抛出，不出现代理提示', async () => {
		const { ctx, httpRequestWithAuthentication } = demoContext();
		httpRequestWithAuthentication.mockRejectedValue(new Error('socket hang up'));
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('socket hang up');
		expect(String(error.description ?? '')).not.toContain(PROXY_HINT);
	});

	it('接口返回 errcode 不为 0 时按接口错误报错，没有代理提示', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 50001, errmsg: 'bad' }),
		);
		const error = await executorA.execute(ctx, resources).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('产品甲接口返回错误：errcode=50001，errmsg=bad');
		expect(error.description).toBe('甲的提示');
	});

	it.each([
		['errcode', new Error('获取 access_token 失败：errcode=40001，errmsg=invalid credential')],
		['已带代理提示', new Error(`获取 access_token 失败：socket hang up；${PROXY_HINT}`)],
	])(
		'以「获取 access_token 失败」开头的错误（%s）原样抛出，不附加提示',
		async (_name, original) => {
			const { ctx, httpRequestWithAuthentication } = proxyContext(
				proxyCred({ sessionToken: '', expiresAt: 0 }),
			);
			httpRequestWithAuthentication.mockRejectedValue(original);
			await expect(executorA.request(ctx, businessOptions, requestContext)).rejects.toBe(original);
		},
	);

	it('原错误带 messages 时新错误保留它们，原错误的在前且去重', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const original = Object.assign(
			new Error('The service refused the connection - perhaps it is offline'),
			{
				messages: [
					'connect ECONNREFUSED 127.0.0.1:3128',
					'The service refused the connection - perhaps it is offline',
					42,
				],
			},
		);
		httpRequestWithAuthentication.mockRejectedValue(original);
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('The service refused the connection - perhaps it is offline');
		expect(error.description).toBe(PROXY_HINT);
		expect(error.messages).toEqual([
			'connect ECONNREFUSED 127.0.0.1:3128',
			'The service refused the connection - perhaps it is offline',
		]);
	});

	it('原错误是带 messages 的 NodeApiError 时新错误同样保留', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const original = new NodeApiError(ctx.getNode(), {
			message: 'connect ECONNREFUSED 127.0.0.1:3128',
		} as JsonObject);
		expect(original.messages).toContain('connect ECONNREFUSED 127.0.0.1:3128');
		httpRequestWithAuthentication.mockRejectedValue(original);
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(error).not.toBe(original);
		expect(error.message).toBe(original.message);
		const kept = [...new Set(original.messages)];
		expect(kept).toEqual(['connect ECONNREFUSED 127.0.0.1:3128']);
		expect(error.messages.slice(0, kept.length)).toEqual(kept);
		expect(new Set(error.messages).size).toBe(error.messages.length);
	});

	it('换取 access_token 阶段经 NodeApiError 包装的、新格式的网络错误原样抛出，不重复附加提示', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext(
			proxyCred({ proxyUrl: 'http://127.0.0.1:3128', sessionToken: '', expiresAt: 0 }),
		);
		const tokenError = toTokenRequestError(
			Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3128'), { code: 'ECONNREFUSED' }),
			{ proxyEnabled: true, proxyUrl: 'http://127.0.0.1:3128' },
		);
		const original = new NodeApiError(ctx.getNode(), tokenError as JsonObject);
		expect(original.message).toBe(
			`获取 access_token 失败：经代理服务器 127.0.0.1:3128 请求失败（连接被拒绝）；${PROXY_HINT}`,
		);
		httpRequestWithAuthentication.mockRejectedValue(original);
		const error = await executorA.request(ctx, businessOptions, requestContext).catch((e) => e);
		expect(error).toBe(original);
		expect(error.description).toBe('connect ECONNREFUSED 127.0.0.1:3128');
		expect(String(error.description)).not.toContain(PROXY_HINT);
	});

	it('说明中已带代理提示的错误原样抛出', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const original = new NodeApiError(
			ctx.getNode(),
			{ message: 'x' },
			{ message: 'socket hang up', description: PROXY_HINT },
		);
		httpRequestWithAuthentication.mockRejectedValue(original);
		await expect(executorA.request(ctx, businessOptions, requestContext)).rejects.toBe(original);
	});

	it('构造请求选项时抛出的错误（二进制字段缺失）不附加提示', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		const upload: IHttpRequestOptions = {
			method: 'POST',
			url: '/cgi-bin/upload',
			body: { mediaBINARY_PROPERTY_NAME: 'missing' },
		};
		const error = await executorA
			.request(ctx, toUploadSource(ctx, upload, 0), requestContext)
			.catch((e) => e);
		expect(error.message).toBe('No binary data property "missing" exists on item!');
		expect(String(error.description ?? '')).not.toContain(PROXY_HINT);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('构造请求选项时抛出的 NodeOperationError 原样抛出', async () => {
		const { ctx } = proxyContext();
		const original = new NodeOperationError(ctx.getNode(), '构造失败', { itemIndex: 0 });
		await expect(
			executorA.request(
				ctx,
				async () => {
					throw original;
				},
				requestContext,
			),
		).rejects.toBe(original);
	});

	it('启用代理且请求成功时输出与未启用代理时一致', async () => {
		const { ctx, httpRequestWithAuthentication } = proxyContext();
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, ok: true }));
		const [output] = await executorA.execute(ctx, resources);
		expect(output).toEqual([{ json: { errcode: 0, ok: true }, pairedItem: { item: 0 } }]);
	});
});
