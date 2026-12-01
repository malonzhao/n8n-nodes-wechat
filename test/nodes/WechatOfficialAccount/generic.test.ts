import { IDataObject, INodeExecutionData, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { CUSTOM_API_CALL_KEY } from '../../../utils/WechatExecutor';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

/** 被测的公众号节点实例。 */
const node = new WechatOfficialAccount();

/** 返回距过期还有 1 小时的公众号凭证。 */
const credential = () => ({
	baseURL: 'https://api.weixin.qq.com',
	appid: 'wx1',
	secret: 's1',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

/** 按名称与值对构造查询参数。 */
const queryParameters = (...pairs: Array<[string, unknown]>) => ({
	parameters: pairs.map(([name, value]) => ({ name, value })),
});

/** 构造 v2 节点的「通用接口 - 调用接口」上下文与执行函数。 */
const run = (
	parameters: IDataObject,
	options: {
		items?: INodeExecutionData[];
		itemParameters?: IDataObject[];
		continueOnFail?: boolean;
	} = {},
) => {
	const fake = createFakeContext({
		typeVersion: 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		parameters: { resource: 'generic', operation: 'request', method: 'GET', ...parameters },
		credentials: { wechatOfficialAccountApi: credential() },
		...options,
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

/** 返回指定版本可见的资源参数的选项值。 */
const resourceValues = (version: number) => {
	const resource = node.description.properties.find(
		(p) =>
			p.name === 'resource' &&
			(p.displayOptions?.show?.['@version'] as number[] | undefined)?.includes(version),
	);
	return (resource?.options as Array<{ value: string }>).map((o) => o.value);
};

/** 返回「通用接口」资源下的指定参数。 */
const genericProperty = (name: string) =>
	node.description.properties.find(
		(p) =>
			p.name === name &&
			(p.displayOptions?.show?.resource as string[] | undefined)?.includes('generic'),
	);

describe('公众号通用接口：配置项', () => {
	it('v2 的资源列表末尾是「通用接口」', () => {
		const values = resourceValues(2);
		expect(values).toContain('generic');
		expect(values[values.length - 1]).toBe('generic');
	});

	it('v1 的资源列表与升级前一致，没有「通用接口」', () => {
		expect(resourceValues(1)).toEqual([
			'response',
			'comment',
			'customerService',
			'material',
			'draft',
			'menu',
			'publish',
			'template',
			'user',
		]);
	});

	it('选择通用接口时出现「调用接口」，表单含请求方法、接口路径与查询参数', () => {
		const operation = genericProperty('operation');
		expect((operation?.options as Array<{ value: string }>).map((o) => o.value)).toEqual([
			'request',
		]);
		expect(operation?.noDataExpression).toBe(true);
		const method = genericProperty('method');
		expect(method).toMatchObject({ type: 'options', default: 'GET', noDataExpression: true });
		expect((method?.options as Array<{ value: string }>).map((o) => o.value)).toEqual([
			'GET',
			'POST',
		]);
		expect(genericProperty('path')).toMatchObject({
			type: 'string',
			required: true,
			placeholder: '/cgi-bin/ticket/getticket',
		});
		expect(genericProperty('queryParameters')).toMatchObject({ type: 'fixedCollection' });
	});

	it('JSON 请求体只在请求方法为 POST 时显示', () => {
		expect(genericProperty('jsonBody')).toMatchObject({ type: 'json', default: '{}' });
		expect(genericProperty('jsonBody')?.displayOptions?.show).toEqual({
			method: ['POST'],
			resource: ['generic'],
			operation: ['request'],
		});
	});
});

describe('公众号通用接口：发起请求', () => {
	it('GET 请求把路径与查询参数发往凭证的接口基础地址，不带请求体', async () => {
		const response = { errcode: 0, errmsg: 'ok', ticket: 'TICKET', expires_in: 7200 };
		const { httpRequestWithAuthentication, ctx, execute } = run({
			path: '/cgi-bin/ticket/getticket',
			queryParameters: queryParameters(['type', 'jsapi']),
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatOfficialAccountApi');
		expect(options).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/ticket/getticket',
			qs: { type: 'jsapi' },
			baseURL: 'https://api.weixin.qq.com',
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
		const response = { ticket: 'T1', expire_seconds: 604800, url: 'http://weixin.qq.com/q/x' };
		const { httpRequestWithAuthentication, execute } = run({
			method: 'POST',
			path: '/cgi-bin/qrcode/create',
			jsonBody:
				'{"expire_seconds":604800,"action_name":"QR_SCENE","action_info":{"scene":{"scene_id":123}}}',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatOfficialAccountApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/qrcode/create',
			qs: {},
			baseURL: 'https://api.weixin.qq.com',
			body: {
				expire_seconds: 604800,
				action_name: 'QR_SCENE',
				action_info: { scene: { scene_id: 123 } },
			},
			json: true,
		});
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('3 个 item 按各自的路径与参数发起 3 次请求，按输入顺序配对', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{},
			{
				items: [{ json: {} }, { json: {} }, { json: {} }],
				itemParameters: [
					{
						path: '/cgi-bin/ticket/getticket',
						queryParameters: queryParameters(['type', 'jsapi']),
					},
					{ path: '/cgi-bin/ticket/getticket?type=wx_card' },
					{ path: '/cgi-bin/user/info', queryParameters: queryParameters(['openid', 'o3']) },
				],
			},
		);
		httpRequestWithAuthentication.mockImplementation(async (_type: string, options: IDataObject) =>
			fullResponse({ errcode: 0, url: options.url as string, qs: options.qs as IDataObject }),
		);
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(3);
		expect(httpRequestWithAuthentication.mock.calls.map((c) => [c[1].url, c[1].qs])).toEqual([
			['/cgi-bin/ticket/getticket', { type: 'jsapi' }],
			['/cgi-bin/ticket/getticket', { type: 'wx_card' }],
			['/cgi-bin/user/info', { openid: 'o3' }],
		]);
		expect(output.map((o) => o.json.url)).toEqual([
			'/cgi-bin/ticket/getticket',
			'/cgi-bin/ticket/getticket',
			'/cgi-bin/user/info',
		]);
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }, { item: 2 }]);
	});
});

describe('公众号通用接口：路径与 access_token 校验', () => {
	it.each([
		'https://example.com/cgi-bin/user/info',
		'//example.com/cgi-bin/user/info',
		'cgi-bin/user/info',
	])('接口路径为 %j 时本地报错，不读凭证、不发请求', async (path) => {
		const { httpRequestWithAuthentication, ctx, execute } = run({ path });
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「接口路径」需以 / 开头，且不能是完整地址');
		expect(error.description).toContain('/cgi-bin/ticket/getticket');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it.each([
		['查询参数中的 access_token', { path: '/cgi-bin/user/info', name: 'access_token' }],
		['路径中的 access_token', { path: '/cgi-bin/user/info?access_token=abc', name: '' }],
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

describe('公众号通用接口：请求体校验', () => {
	it.each([
		['{expire_seconds:60', '「JSON 请求体」不是合法的 JSON 对象'],
		['[1,2]', '「JSON 请求体」需要是 JSON 对象'],
	])('请求体为 %s 时报错：%s，不读凭证、不发请求', async (jsonBody, message) => {
		const { httpRequestWithAuthentication, ctx, execute } = run({
			method: 'POST',
			path: '/cgi-bin/qrcode/create',
			jsonBody,
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(message);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});
});

describe('公众号通用接口：响应处理', () => {
	it('errcode 不为 0 时报错，信息包含 errcode 与 errmsg', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			path: '/cgi-bin/ticket/getticket',
			queryParameters: queryParameters(['type', 'jsapi']),
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40013, errmsg: 'invalid appid' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40013');
		expect(error.message).toContain('invalid appid');
	});

	it('缓存的 access_token 未到期但返回 40001 时刷新后重放一次，重放成功时正常输出', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			path: '/cgi-bin/ticket/getticket?type=jsapi',
			queryParameters: queryParameters(['x', '1']),
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 40001, errmsg: 'invalid credential' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, ticket: 'TICKET' }));
		const [output] = await execute();
		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls).toHaveLength(2);
		expect(calls[1][0]).toBe('wechatOfficialAccountApi');
		expect(calls[1][1].url).toBe(calls[0][1].url);
		expect(calls[1][1].qs).toEqual({ type: 'jsapi', x: '1' });
		expect(calls[1][2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(output).toEqual([{ json: { errcode: 0, ticket: 'TICKET' }, pairedItem: { item: 0 } }]);
	});

	it('请求 /cgi-bin/media/get 返回文件附件时报错并提示改用获取素材操作，不输出二进制', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ path: '/cgi-bin/media/get', queryParameters: queryParameters(['media_id', 'M']) },
			{ continueOnFail: true },
		);
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': 'attachment; filename="a.jpg"',
				'content-type': 'image/jpeg',
			},
			body: Buffer.from('JPEG'),
		});
		const [output] = await execute();
		expect(output).toHaveLength(1);
		expect(output[0].binary).toBeUndefined();
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toBe('通用接口只支持 JSON 响应');
		expect(output[0].json.description).toContain('文件附件');
		expect(output[0].json.description).toContain('「素材管理」中的获取素材操作');
		expect(JSON.stringify(output)).not.toContain(Buffer.from('JPEG').toString('base64'));
	});

	it('返回文件附件且未开启出错时继续时抛错', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/media/get' });
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-disposition': 'attachment; filename="a.jpg"' },
			body: Buffer.from('JPEG'),
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toContain('「素材管理」中的获取素材操作');
	});

	it('返回的内容不是 JSON 时报「通用接口只支持 JSON 响应」，description 带 content-type 与素材提示', async () => {
		const { httpRequestWithAuthentication, execute } = run({ path: '/cgi-bin/demo' });
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: { 'content-type': 'text/html' },
			body: Buffer.from('<html><body>error</body></html>'),
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toContain('微信公众号接口返回的内容不是 JSON');
		expect(error.description).toContain('text/html');
		expect(error.description).toContain('「素材管理」中的获取素材操作');
	});

	it('开启出错时继续时校验失败的 item 输出错误，其余 item 正常', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{},
			{
				items: [{ json: {} }, { json: {} }],
				itemParameters: [{ path: 'cgi-bin/bad' }, { path: '/cgi-bin/ticket/getticket' }],
				continueOnFail: true,
			},
		);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, ticket: 'T' }));
		const [output] = await execute();
		expect(output).toHaveLength(2);
		expect(output[0]).toEqual({
			json: {
				error: '「接口路径」需以 / 开头，且不能是完整地址',
				description: expect.stringContaining('/cgi-bin/ticket/getticket'),
			},
			pairedItem: { item: 0 },
		});
		expect(output[1]).toEqual({ json: { errcode: 0, ticket: 'T' }, pairedItem: { item: 1 } });
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});
});

describe('公众号通用接口：Custom API Call 引导', () => {
	it('资源选中 Custom API Call 时报错文字指向「通用接口」的「调用接口」', async () => {
		const { httpRequestWithAuthentication, execute } = run({ resource: CUSTOM_API_CALL_KEY });
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('通用接口');
		expect(error.message).toContain('调用接口');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});
