import { IDataObject, INodeExecutionData, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWeCom();

const credential = () => ({
	baseURL: 'https://qyapi.weixin.qq.com',
	corpid: 'ww1',
	corpsecret: 's1',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

const queryParameters = (...pairs: Array<[string, unknown]>) => ({
	parameters: pairs.map(([name, value]) => ({ name, value })),
});

const run = (
	parameters: IDataObject,
	options: {
		items?: INodeExecutionData[];
		itemParameters?: IDataObject[];
		continueOnFail?: boolean;
	} = {},
) => {
	const fake = createFakeContext({
		parameters: { resource: 'generic', operation: 'request', method: 'GET', ...parameters },
		credentials: { wechatWeComApi: credential() },
		...options,
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

describe('通用接口：发起请求', () => {
	it('GET 请求把路径与查询参数发往凭证的接口基础地址，不带请求体', async () => {
		const response = { errcode: 0, errmsg: 'ok', agentid: 1000002, name: '应用' };
		const { httpRequestWithAuthentication, ctx, execute } = run({
			path: '/cgi-bin/agent/get',
			queryParameters: queryParameters(['agentid', '1000002']),
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComApi');
		expect(options).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/agent/get',
			qs: { agentid: '1000002' },
			baseURL: 'https://qyapi.weixin.qq.com',
		});
		expect(options).not.toHaveProperty('body');
		expect(ctx.getNodeParameter).not.toHaveBeenCalledWith('jsonBody', expect.anything());
		expect(ctx.getNodeParameter).not.toHaveBeenCalledWith(
			'jsonBody',
			expect.anything(),
			expect.anything(),
		);
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('POST 请求以 JSON 发送解析后的请求体', async () => {
		const response = { errcode: 0, errmsg: 'ok', group_chat_list: [] };
		const { httpRequestWithAuthentication, execute } = run({
			method: 'POST',
			path: '/cgi-bin/externalcontact/groupchat/list',
			jsonBody: '{"status_filter":0,"limit":10}',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/externalcontact/groupchat/list',
			qs: {},
			body: { status_filter: 0, limit: 10 },
			json: true,
		});
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('请求体参数为对象时直接使用，不剔除空值', async () => {
		const body = { status_filter: 0, owner_filter: { userid_list: [] }, cursor: '' };
		const { httpRequestWithAuthentication, execute } = run({
			method: 'POST',
			path: '/cgi-bin/externalcontact/groupchat/list',
			jsonBody: body,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual(body);
	});

	it('接口 JSON 自带 json 字段时输出整个响应', async () => {
		const response = { errcode: 0, json: { a: 1 } };
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/demo' });
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('3 个 item 按各自的路径与参数发起 3 次请求，按输入顺序配对', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{},
			{
				items: [{ json: {} }, { json: {} }, { json: {} }],
				itemParameters: [
					{ path: '/cgi-bin/user/get', queryParameters: queryParameters(['userid', 'u0']) },
					{ path: '/cgi-bin/user/get?userid=u1' },
					{ path: '/cgi-bin/department/list', queryParameters: queryParameters(['id', '2']) },
				],
			},
		);
		httpRequestWithAuthentication.mockImplementation(async (_type: string, options: IDataObject) =>
			fullResponse({ errcode: 0, url: options.url as string, qs: options.qs as IDataObject }),
		);
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(3);
		expect(httpRequestWithAuthentication.mock.calls.map((c) => [c[1].url, c[1].qs])).toEqual([
			['/cgi-bin/user/get', { userid: 'u0' }],
			['/cgi-bin/user/get', { userid: 'u1' }],
			['/cgi-bin/department/list', { id: '2' }],
		]);
		expect(output.map((o) => o.json.url)).toEqual([
			'/cgi-bin/user/get',
			'/cgi-bin/user/get',
			'/cgi-bin/department/list',
		]);
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }, { item: 2 }]);
	});
});

describe('通用接口：请求方法', () => {
	it('请求方法不允许使用表达式', () => {
		const method = node.description.properties.find(
			(p) =>
				p.name === 'method' &&
				(p.displayOptions?.show?.resource as string[] | undefined)?.includes('generic'),
		);
		expect(method?.noDataExpression).toBe(true);
	});

	it('小写的 post 按 POST 发送请求体', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			method: 'post',
			path: '/cgi-bin/x',
			jsonBody: '{"a":1}',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			method: 'POST',
			body: { a: 1 },
		});
	});

	it('GET 与 POST 以外的请求方法本地报错，不读凭证、不发请求', async () => {
		const { httpRequestWithAuthentication, ctx, execute } = run({
			method: 'DELETE',
			path: '/cgi-bin/x',
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('请求方法只支持 GET 或 POST：DELETE');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});
});

describe('通用接口：路径与查询参数', () => {
	it.each([
		'https://example.com/cgi-bin/user/get',
		'//example.com/x',
		'/\\example.com/x',
		'/\t/example.com/x',
		'/\n/example.com/x',
		'/\r\\example.com/x',
		'cgi-bin/user/get',
		'  ',
	])('接口路径为 %j 时本地报错，不读凭证、不发请求', async (path) => {
		const { httpRequestWithAuthentication, ctx, execute } = run({ path });
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「接口路径」需以 / 开头，且不能是完整地址');
		expect(error.description).toContain('/cgi-bin/user/get');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it('路径首尾空白被去掉', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '  /cgi-bin/user/get  ' });
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].url).toBe('/cgi-bin/user/get');
	});

	it('路径查询串与查询参数合并：同名以查询参数为准，空名称跳过，空值保留，url 不含查询串', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			path: '/cgi-bin/user/get?userid=a&x=1',
			queryParameters: queryParameters(['userid', 'b'], [' ', 'z'], ['', 'z'], ['empty', '']),
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options.url).toBe('/cgi-bin/user/get');
		expect(options.qs).toEqual({ userid: 'b', x: '1', empty: '' });
	});

	it('路径查询串中同名参数取最后一个，查询参数的值原样保留', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			path: '/cgi-bin/user/get?a=1&a=2',
			queryParameters: queryParameters(['n', 10]),
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].qs).toEqual({ a: '2', n: 10 });
	});

	it.each([
		['查询参数中的 access_token', { path: '/cgi-bin/user/get', name: 'access_token' }],
		['查询参数中的 Access_Token', { path: '/cgi-bin/user/get', name: 'Access_Token' }],
		['路径中的 ACCESS_TOKEN', { path: '/cgi-bin/user/get?ACCESS_TOKEN=x', name: '' }],
	])('%s 本地报错，不读凭证、不发请求', async (_label, { path, name }) => {
		const { httpRequestWithAuthentication, ctx, execute } = run({
			path,
			queryParameters: queryParameters([name, 'x']),
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('不需要填写 access_token');
		expect(error.description).toContain('自动附加');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});
});

describe('通用接口：请求体校验', () => {
	it.each([
		['{status_filter:0', '「JSON 请求体」不是合法的 JSON 对象'],
		['[1,2]', '「JSON 请求体」需要是 JSON 对象'],
		['"text"', '「JSON 请求体」需要是 JSON 对象'],
	])('请求体为 %s 时报错：%s，不读凭证、不发请求', async (jsonBody, message) => {
		const { httpRequestWithAuthentication, ctx, execute } = run({
			method: 'POST',
			path: '/cgi-bin/externalcontact/groupchat/list',
			jsonBody,
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(message);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it('请求体不是合法 JSON 时 description 带解析错误信息', async () => {
		const { execute } = run({
			method: 'POST',
			path: '/cgi-bin/demo',
			jsonBody: '{status_filter:0',
		});
		const error = await execute().catch((e) => e);
		expect(error.description).toBeTruthy();
	});
});

describe('通用接口：响应处理', () => {
	it('接口返回文件附件时报错并提示改用获取临时素材，不输出二进制', async () => {
		const { httpRequestWithAuthentication, ctx, execute } = run(
			{ path: '/cgi-bin/media/get', queryParameters: queryParameters(['media_id', 'M']) },
			{ continueOnFail: true },
		);
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': 'attachment; filename="a.png"',
				'content-type': 'image/png',
			},
			body: Buffer.from('PNG'),
		});
		const [output] = await execute();
		expect(output).toHaveLength(1);
		expect(output[0].binary).toBeUndefined();
		expect(output[0].json.error).toBe('通用接口只支持 JSON 响应');
		expect(output[0].json.description).toContain('文件附件');
		expect(output[0].json.description).toContain('素材管理 - 获取临时素材');
		expect(JSON.stringify(output)).not.toContain(Buffer.from('PNG').toString('base64'));
		expect(ctx.helpers.prepareBinaryData).toHaveBeenCalledTimes(1);
	});

	it('接口返回文件附件且未开启出错时继续时抛错', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/media/get' });
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-disposition': 'attachment; filename="a.png"' },
			body: Buffer.from('PNG'),
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toContain('素材管理 - 获取临时素材');
	});

	it('接口返回 HTML 时报「通用接口只支持 JSON 响应」，description 带 content-type 与素材提示', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/demo' });
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-type': 'text/html' },
			body: Buffer.from('<html><body>error</body></html>'),
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toContain('text/html');
		expect(error.description).toContain('素材管理 - 获取临时素材');
	});

	it('errcode 不为 0 时报错，信息包含 errcode 与 errmsg', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/user/get' });
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40003, errmsg: 'invalid userid' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40003');
		expect(error.message).toContain('invalid userid');
	});

	it.each([42001, 40014])('返回 %d 时刷新 access_token 后重放一次', async (errcode) => {
		const { httpRequestWithAuthentication, execute } = run({
			path: '/cgi-bin/user/get?userid=a',
			queryParameters: queryParameters(['x', '1']),
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode, errmsg: 'token invalid' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, userid: 'a' }));
		const [output] = await execute();
		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls).toHaveLength(2);
		expect(calls[1][0]).toBe('wechatWeComApi');
		expect(calls[1][1].url).toBe(calls[0][1].url);
		expect(calls[1][1].qs).toEqual(calls[0][1].qs);
		expect(calls[1][1].qs).toEqual({ userid: 'a', x: '1' });
		expect(calls[1][2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(output).toEqual([{ json: { errcode: 0, userid: 'a' }, pairedItem: { item: 0 } }]);
	});

	it('返回 48002 时提示确认 Secret 权限，不给客户联系资源的提示', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/user/get' });
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 48002, errmsg: 'api forbidden' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('48002');
		expect(error.description).toContain('有权调用该接口');
		expect(error.description).not.toContain('在企业微信后台把该自建应用配置为客户联系的可调用应用');
	});

	it('开启出错时继续时错误作为 item 输出，其余 item 正常', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{},
			{
				items: [{ json: {} }, { json: {} }],
				itemParameters: [{ path: 'cgi-bin/bad' }, { path: '/cgi-bin/user/get' }],
				continueOnFail: true,
			},
		);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, userid: 'a' }));
		const [output] = await execute();
		expect(output).toHaveLength(2);
		expect(output[0]).toEqual({
			json: {
				error: '「接口路径」需以 / 开头，且不能是完整地址',
				description: expect.stringContaining('/cgi-bin/user/get'),
			},
			pairedItem: { item: 0 },
		});
		expect(output[1]).toEqual({ json: { errcode: 0, userid: 'a' }, pairedItem: { item: 1 } });
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});
});
