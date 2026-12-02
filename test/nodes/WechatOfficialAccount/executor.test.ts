import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	ERRCODE_HINTS,
	executeOfficialAccount,
	getErrcodeHint,
	NON_JSON_RESPONSE_MESSAGE,
	TOKEN_ERRCODE_HINTS,
} from '../../../nodes/WechatOfficialAccount/GenericFunctions';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { CUSTOM_API_CALL_KEY } from '../../../utils/WechatExecutor';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

/** 公众号凭证的固定字段。 */
const OA_CRED = {
	baseURL: 'https://api.weixin.qq.com',
	appid: 'wx1',
	secret: 's1',
	sessionToken: 'T',
};

/** 返回距过期还有 1 小时的公众号凭证。 */
const freshCred = () => ({ ...OA_CRED, expiresAt: Date.now() + 3600 * 1000 });

/** 构造公众号节点的伪造上下文，默认 v2 且凭证未过期。 */
const createOfficialAccountContext = (options: Parameters<typeof createFakeContext>[0] = {}) =>
	createFakeContext({
		typeVersion: 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials: { wechatOfficialAccountApi: freshCred() },
		...options,
	});

/** 以节点入口执行公众号节点。 */
const run = (ctx: ReturnType<typeof createFakeContext>['ctx']) =>
	new WechatOfficialAccount().execute.call(ctx);

/** 3 个 item 分别查询不同 OpenID 的用户基本信息的参数。 */
const userInfoItems = {
	parameters: { resource: 'user', operation: 'getUserInfo', lang: 'zh_CN' },
	itemParameters: [{ openid: 'o1' }, { openid: 'o2' }, { openid: 'o3' }],
	items: [{ json: { n: 1 } }, { json: { n: 2 } }, { json: { n: 3 } }],
};

/** 判断 mock 调用是否为获取用户基本信息的业务请求。 */
const isUserInfoCall = (call: unknown[]) => (call[1] as IDataObject).url === '/cgi-bin/user/info';

describe('公众号 v2 执行器：逐项执行', () => {
	it('3 个 item 按各自的 OpenID 逐项请求，按输入顺序输出并带 pairedItem', async () => {
		const httpRequestWithAuthentication = jest.fn(async (_type: string, options: IDataObject) =>
			fullResponse({ openid: (options.qs as IDataObject).openid }),
		);
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual(
			['o1', 'o2', 'o3'].map((openid) => [
				'wechatOfficialAccountApi',
				{
					baseURL: 'https://api.weixin.qq.com',
					returnFullResponse: true,
					json: true,
					encoding: 'arraybuffer',
					headers: {},
					method: 'GET',
					url: '/cgi-bin/user/info',
					qs: { openid, lang: 'zh_CN' },
				},
			]),
		);
		expect(result).toEqual([
			[
				{ json: { openid: 'o1' }, pairedItem: { item: 0 } },
				{ json: { openid: 'o2' }, pairedItem: { item: 1 } },
				{ json: { openid: 'o3' }, pairedItem: { item: 2 } },
			],
		]);
	});

	it('typeVersion 为 1 时仍走 v1：只发一次请求，errcode 不为 0 也原样输出', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 48001, errmsg: 'api unauthorized' }));
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			typeVersion: 1,
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(result).toEqual([
			[{ json: { errcode: 48001, errmsg: 'api unauthorized' }, binary: {} }],
		]);
	});
});

describe('公众号 v2 执行器：errcode 判定与提示', () => {
	it('errcode 不为 0 时抛 NodeApiError，信息含前缀、errcode 与 errmsg，说明为对应提示', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 48001, errmsg: 'api unauthorized' }));
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=48001，errmsg=api unauthorized');
		expect(error.description).toBe(getErrcodeHint(48001));
		expect(error.description).toContain('接口未授权');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it.each([40164, 48001, 43004, 45015, 45009])('errcode %d 不限资源都有排查提示', (errcode) => {
		expect(getErrcodeHint(errcode)).toBeTruthy();
		expect(getErrcodeHint(errcode, { resource: 'customerService' })).toBe(getErrcodeHint(errcode));
	});

	it('换取 access_token 阶段的 40013、40125 不登记在业务接口的提示中，40164 两处共用同一文案', () => {
		expect(getErrcodeHint(40013)).toBeUndefined();
		expect(getErrcodeHint(40125)).toBeUndefined();
		expect(TOKEN_ERRCODE_HINTS[40164]).toBe(getErrcodeHint(40164));
	});

	it('提示文字：40164 指向 IP 白名单，45015 说明 48 小时时限', () => {
		expect(ERRCODE_HINTS[40164]).toEqual({ hint: expect.stringContaining('出口 IP') });
		expect(getErrcodeHint(40164)).toContain('IP 白名单');
		expect(getErrcodeHint(45015)).toContain(
			'只能在用户最近一次与公众号互动后的 48 小时内发送客服消息',
		);
	});

	it('未登记的 errcode 只给出 errcode 与 errmsg，不带说明', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 40003, errmsg: 'invalid openid' }));
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40003');
		expect(error.message).toContain('invalid openid');
		expect(error.description ?? undefined).toBeUndefined();
	});

	it('access_token 获取成功后业务接口返回 40013 时按接口错误报错，不出现核对「开发者ID(appid)」的提示', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 40013, errmsg: 'invalid appid' }));
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40013，errmsg=invalid appid');
		expect(error.description ?? undefined).toBeUndefined();
		expect(`${error.message}${error.description ?? ''}`).not.toContain('开发者ID(appid)');
	});

	it('开启出错时继续，第 2 个 item 失败时输出 3 个 item，第 2 个为错误信息与提示', async () => {
		const httpRequestWithAuthentication = jest.fn(async (_type: string, options: IDataObject) => {
			const { openid } = options.qs as IDataObject;
			return openid === 'o2'
				? fullResponse({ errcode: 45015, errmsg: 'response out of time limit' })
				: fullResponse({ openid });
		});
		const { ctx } = createOfficialAccountContext({
			...userInfoItems,
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(result).toEqual([
			[
				{ json: { openid: 'o1' }, pairedItem: { item: 0 } },
				{
					json: {
						error: '微信公众号接口返回错误：errcode=45015，errmsg=response out of time limit',
						description: getErrcodeHint(45015),
					},
					pairedItem: { item: 1 },
				},
				{ json: { openid: 'o3' }, pairedItem: { item: 2 } },
			],
		]);
	});
});

describe('公众号 v2 执行器：access_token 失效重放', () => {
	it.each([40001, 40014, 42001])(
		'返回 %d 时经 preAuthentication 刷新并重放一次，重放成功时正常输出',
		async (errcode) => {
			const httpRequestWithAuthentication = jest
				.fn()
				.mockResolvedValueOnce(fullResponse({ errcode, errmsg: 'invalid credential' }))
				.mockResolvedValueOnce(fullResponse({ openid: 'o1' }));
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
				httpRequestWithAuthentication,
			});

			const result = await run(ctx);

			const calls = httpRequestWithAuthentication.mock.calls;
			expect(calls).toHaveLength(2);
			expect(calls.filter(isUserInfoCall)).toHaveLength(2);
			expect(calls[0][2]).toBeUndefined();
			expect(calls[1][0]).toBe('wechatOfficialAccountApi');
			expect(calls[1][1]).toMatchObject({
				baseURL: 'https://api.weixin.qq.com',
				returnFullResponse: true,
				encoding: 'arraybuffer',
				method: 'GET',
				url: '/cgi-bin/user/info',
				qs: { openid: 'o1' },
			});
			expect(calls[1][2].credentialsDecrypted).toMatchObject({
				id: 'wechatOfficialAccountApi-id',
				type: 'wechatOfficialAccountApi',
				data: { sessionToken: '', appid: 'wx1', secret: 's1' },
			});
			expect(result).toEqual([[{ json: { openid: 'o1' }, pairedItem: { item: 0 } }]]);
		},
	);

	it.each([40001, 40014, 42001])(
		'重放后仍返回 %d 时按接口错误报错，业务请求总共只发出 2 次',
		async (errcode) => {
			const httpRequestWithAuthentication = jest
				.fn()
				.mockResolvedValue(fullResponse({ errcode, errmsg: 'invalid credential' }));
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeApiError);
			expect(error.message).toContain(`errcode=${errcode}`);
			expect(httpRequestWithAuthentication.mock.calls.filter(isUserInfoCall)).toHaveLength(2);
			expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		},
	);

	it('首次调用时凭证 expiresAt 为 0、sessionToken 为空，先以空 sessionToken 换取 token 再发业务请求', async () => {
		const credential = { ...OA_CRED, sessionToken: '', expiresAt: 0 };
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValueOnce(fullResponse({ dns: [] }))
			.mockResolvedValueOnce(fullResponse({ openid: 'o1' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: 'zh_CN' },
			credentials: { wechatOfficialAccountApi: credential },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					baseURL: 'https://api.weixin.qq.com',
					returnFullResponse: true,
					json: true,
					encoding: 'arraybuffer',
					method: 'GET',
					url: '/cgi-bin/get_api_domain_ip',
				},
				{
					credentialsDecrypted: {
						id: 'wechatOfficialAccountApi-id',
						name: 'wechatOfficialAccountApi-name',
						type: 'wechatOfficialAccountApi',
						data: { ...credential, sessionToken: '' },
					},
				},
			],
			[
				'wechatOfficialAccountApi',
				{
					baseURL: 'https://api.weixin.qq.com',
					returnFullResponse: true,
					json: true,
					encoding: 'arraybuffer',
					headers: {},
					method: 'GET',
					url: '/cgi-bin/user/info',
					qs: { openid: 'o1', lang: 'zh_CN' },
				},
			],
		]);
		expect(result).toEqual([[{ json: { openid: 'o1' }, pairedItem: { item: 0 } }]]);
	});

	it('距过期不足 5 分钟时先以空 sessionToken 刷新，再发业务请求', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ openid: 'o1' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: 'zh_CN' },
			credentials: {
				wechatOfficialAccountApi: { ...OA_CRED, expiresAt: Date.now() + 4 * 60 * 1000 },
			},
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls.map((call) => (call[1] as IDataObject).url)).toEqual([
			'/cgi-bin/get_api_domain_ip',
			'/cgi-bin/user/info',
		]);
		expect(calls[0][2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(calls[1][2]).toBeUndefined();
		expect(result).toEqual([[{ json: { openid: 'o1' }, pairedItem: { item: 0 } }]]);
	});

	it('距过期 1 小时时不刷新，只发一次业务请求', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ openid: 'o1' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: 'zh_CN' },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls).toHaveLength(1);
		expect(calls[0][1]).toMatchObject({ url: '/cgi-bin/user/info' });
		expect(calls[0][2]).toBeUndefined();
		expect(result).toEqual([[{ json: { openid: 'o1' }, pairedItem: { item: 0 } }]]);
	});

	it('不在重放列表中的 errcode 不重放', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 40003, errmsg: 'invalid openid' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
			httpRequestWithAuthentication,
		});

		await expect(run(ctx)).rejects.toBeInstanceOf(NodeApiError);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});
});

describe('公众号 v2 执行器：剔除空的可选字段', () => {
	it('空串的可选字段不发送', async () => {
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue(fullResponse({}));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls[0][1].qs).toEqual({ openid: 'o1' });
	});

	it('数值为 0 的字段照常发送', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 0, comment: [] }));
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				msg_data_id: '2247483817',
				index: 0,
				begin: 0,
				count: 50,
				type: 0,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/comment/list',
			body: { msg_data_id: 2247483817, index: 0, begin: 0, count: 50, type: 0 },
		});
	});

	it('false 照常发送，空数组与空对象被剔除', async () => {
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue(fullResponse({}));
		const resources = {
			user: {
				description: [],
				demo: {
					option: {
						name: 'demo',
						value: 'demo',
						routing: {
							request: {
								method: 'POST',
								url: '/cgi-bin/demo',
								body: { flag: '', list: '', obj: '', text: '' },
							},
						},
					},
					description: [],
				},
			},
		};
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'user',
				operation: 'demo',
				flag: false,
				list: [],
				obj: {},
				text: 'x',
			},
			httpRequestWithAuthentication,
		});

		await executeOfficialAccount(ctx, resources);

		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			flag: false,
			text: 'x',
		});
	});
});

describe('公众号 v2 执行器：文件响应', () => {
	it.each([
		['filename* 扩展形式', "attachment; filename*=utf-8''%E6%B5%8B%E8%AF%95.jpg"],
		[
			'UTF-8 字节被按 latin1 解码',
			`attachment; filename="${Buffer.from('测试.jpg', 'utf8').toString('latin1')}"`,
		],
	])('获取临时素材返回附件（%s）时输出 binary.data，文件名为正确的中文', async (_label, header) => {
		const file = Buffer.from('fake-jpeg-bytes');
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue({
			statusCode: 200,
			headers: { 'content-disposition': header, 'content-type': 'image/jpeg' },
			body: file,
		});
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'getMedia', media_id: 'm1' },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/media/get',
			qs: { media_id: 'm1' },
		});
		expect((ctx.helpers.prepareBinaryData as jest.Mock).mock.calls).toEqual([
			[file, '测试.jpg', 'image/jpeg'],
		]);
		expect(result).toEqual([
			[
				{
					json: {},
					binary: {
						data: { data: file.toString('base64'), fileName: '测试.jpg', mimeType: 'image/jpeg' },
					},
					pairedItem: { item: 0 },
				},
			],
		]);
	});

	it('响应既不是附件也不是 JSON 时报错说明响应不是 JSON', async () => {
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue({
			statusCode: 200,
			headers: { 'content-type': 'text/html' },
			body: Buffer.from('<html></html>'),
		});
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'getMedia', media_id: 'm1' },
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(NON_JSON_RESPONSE_MESSAGE);
		expect(error.message).toBe('微信公众号接口返回的内容不是 JSON');
	});
});

describe('公众号 v2 执行器：Custom API Call', () => {
	it('资源选中 Custom API Call 时指向「通用接口 - 调用接口」', async () => {
		const { ctx, httpRequestWithAuthentication } = createOfficialAccountContext({
			parameters: { resource: CUSTOM_API_CALL_KEY },
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error).not.toBeInstanceOf(TypeError);
		expect(error.message).toBe(
			'Wechat OfficialAccount 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」',
		);
		expect(error.description).toContain('「通用接口 - 调用接口」');
		expect(error.description).toContain('自动附加 access_token');
		expect(error.description).toContain('重放');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('用户管理的操作选中 Custom API Call 时指向通用接口，并说明 HTTP Request 节点不会自动刷新', async () => {
		const { ctx, httpRequestWithAuthentication } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: CUSTOM_API_CALL_KEY },
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(
			'Wechat OfficialAccount 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」',
		);
		expect(error.description).toContain('HTTP Request 节点只在 HTTP 401 时刷新凭证');
		expect(error.description).toContain('HTTP 200 加 errcode');
		expect(error.description).toContain('不会自动刷新');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('被动回复的操作选中 Custom API Call 时说明不支持', async () => {
		const { ctx, sendResponse } = createOfficialAccountContext({
			parameters: { resource: 'response', operation: CUSTOM_API_CALL_KEY },
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('被动回复不支持 Custom API Call');
		expect(error.description).toBe(
			'被动回复只能应答 Wechat OfficialAccount Trigger 的回调，请选择具体的回复类型',
		);
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('开启出错时继续时，Custom API Call 输出错误信息而不是 TypeError', async () => {
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: CUSTOM_API_CALL_KEY },
			continueOnFail: true,
		});

		const [output] = await run(ctx);

		expect(output).toHaveLength(1);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toContain('Custom API Call');
		expect(output[0].json.description).toContain('不会自动刷新');
	});
});
