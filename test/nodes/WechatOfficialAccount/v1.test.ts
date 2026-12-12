import { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';
import { AES_KEY, wechatWeComDecrypt, wechatWeComSign } from '../../helpers/wechatWeComCrypto';

/** 公众号 v1 请求合并 HttpRequest 基础配置后的固定字段。 */
const BASE_OPTIONS = {
	baseURL: 'https://api.weixin.qq.com',
	returnFullResponse: true,
	json: true,
	encoding: 'arraybuffer',
	headers: {},
};

/** 构造公众号 v1 的伪造上下文，凭证 token 未过期。 */
const createOfficialAccountContext = (options: Parameters<typeof createFakeContext>[0] = {}) =>
	createFakeContext({
		typeVersion: 1,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials: {
			wechatOfficialAccountApi: {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 's1',
				sessionToken: 'T',
				expiresAt: Date.now() + 3600 * 1000,
			},
		},
		...options,
	});

/** 以 v1 入口执行公众号节点。 */
const run = (ctx: ReturnType<typeof createFakeContext>['ctx']) =>
	new WechatOfficialAccount().execute.call(ctx);

describe('公众号 v1 表征：执行入口', () => {
	it('多个 item 只按第 0 个 item 发一次请求，输出 1 个 item 且没有 pairedItem', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ openid: 'o1', nickname: '张三' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', lang: 'zh_CN' },
			itemParameters: [{ openid: 'o1' }, { openid: 'o2' }, { openid: 'o3' }],
			items: [{ json: { n: 1 } }, { json: { n: 2 } }, { json: { n: 3 } }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication).toHaveBeenCalledWith('wechatOfficialAccountApi', {
			...BASE_OPTIONS,
			method: 'GET',
			url: '/cgi-bin/user/info',
			qs: { openid: 'o1', lang: 'zh_CN' },
			body: {},
		});
		expect(result).toEqual([[{ json: { openid: 'o1', nickname: '张三' }, binary: {} }]]);
		expect(result[0][0]).not.toHaveProperty('pairedItem');
	});

	it('接口返回 errcode 不为 0 时不报错，原样输出该 JSON', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 40003, errmsg: 'invalid openid' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'bad', lang: '' },
			httpRequestWithAuthentication,
		});

		await expect(run(ctx)).resolves.toEqual([
			[{ json: { errcode: 40003, errmsg: 'invalid openid' }, binary: {} }],
		]);
	});
});

describe('公众号 v1 表征：routing 键名映射', () => {
	it('GET 操作参数进 qs，空串不剔除，并带空的 body', async () => {
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue(fullResponse({ ok: 1 }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...BASE_OPTIONS,
					method: 'GET',
					url: '/cgi-bin/user/info',
					qs: { openid: 'o1', lang: '' },
					body: {},
				},
			],
		]);
	});

	it('POST 操作参数进 body，qs 为空对象', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ tag: { id: 134, name: '广东' } }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'createTag', tag: { name: '广东' } },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...BASE_OPTIONS,
					method: 'POST',
					url: '/cgi-bin/tags/create',
					qs: {},
					body: { tag: { name: '广东' } },
				},
			],
		]);
		expect(result).toEqual([[{ json: { tag: { id: 134, name: '广东' } }, binary: {} }]]);
	});

	it('同名 fixedCollection 被压平为数组，空串字段不剔除', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ user_info_list: [] }));
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'user',
				operation: 'batchGetUserInfo',
				user_list: {
					user_list: [
						{ openid: 'o1', lang: 'zh_CN' },
						{ openid: 'o2', lang: '' },
					],
				},
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...BASE_OPTIONS,
					method: 'POST',
					url: '/cgi-bin/user/info/batchget',
					qs: {},
					body: {
						user_list: [
							{ openid: 'o1', lang: 'zh_CN' },
							{ openid: 'o2', lang: '' },
						],
					},
				},
			],
		]);
	});
});

describe('公众号 v1 表征：附件响应', () => {
	it('content-disposition 为 attachment 时输出为 binary.data，json 为空对象', async () => {
		const file = Buffer.from('fake-jpeg-bytes');
		const httpRequestWithAuthentication = jest.fn().mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': 'attachment; filename="a.jpg"',
				'content-type': 'image/jpeg',
			},
			body: file,
		});
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'getMedia', media_id: 'm1' },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...BASE_OPTIONS,
					method: 'GET',
					url: '/cgi-bin/media/get',
					qs: { media_id: 'm1' },
					body: {},
				},
			],
		]);
		expect((ctx.helpers.prepareBinaryData as jest.Mock).mock.calls).toEqual([
			[file, 'a.jpg', 'image/jpeg'],
		]);
		expect(result).toEqual([
			[
				{
					json: {},
					binary: {
						data: {
							data: file.toString('base64'),
							fileName: 'a.jpg',
							mimeType: 'image/jpeg',
						},
					},
				},
			],
		]);
	});
});

describe('公众号 v1 表征：发送模板消息', () => {
	it('data 为 JSON 文本时解析后放进 body，输出经两层 returnJsonArray 包装', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 0, errmsg: 'ok', msgid: 200228332 }));
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'template',
				operation: 'sendTemplateMessage',
				touser: 'o1',
				template_id: 'tpl1',
				url: '',
				miniprogram: { appid: '', pagepath: '' },
				data: '{"keyword1":{"value":"巧克力"}}',
				client_msg_id: '',
			},
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...BASE_OPTIONS,
					method: 'POST',
					url: '/cgi-bin/message/template/send',
					qs: {},
					body: {
						touser: 'o1',
						template_id: 'tpl1',
						url: '',
						miniprogram: { appid: '', pagepath: '' },
						data: { keyword1: { value: '巧克力' } },
						client_msg_id: '',
					},
				},
			],
		]);
		expect(result).toEqual([
			[{ json: [{ json: { errcode: 0, errmsg: 'ok', msgid: 200228332 } }] }],
		] as unknown as INodeExecutionData[][]);
	});
});

describe('公众号 v1 表征：被动回复', () => {
	/** 回复文本消息的节点参数。 */
	const respondTextParameters: IDataObject = {
		resource: 'response',
		operation: 'respondText',
		ToUserName: 'oUser1',
		FromUserName: 'gh_abc',
		CreateTime: 1700000000,
		MsgType: 'text',
		Content: '你好 & <欢迎>',
	};

	/** 节点输出中被两层 returnJsonArray 包装的回复参数。 */
	const expectedOutput = [
		[
			{
				json: [
					{
						json: {
							ToUserName: 'oUser1',
							FromUserName: 'gh_abc',
							CreateTime: 1700000000,
							MsgType: 'text',
							Content: '你好 & <欢迎>',
							success: true,
						},
					},
				],
			},
		],
	] as unknown as INodeExecutionData[][];

	/** 明文 XML 应答，& 被还原而 < > 仍保持转义。 */
	const plainXml =
		'<xml><ToUserName><![CDATA[oUser1]]></ToUserName><FromUserName><![CDATA[gh_abc]]></FromUserName>' +
		'<CreateTime>1700000000</CreateTime><MsgType><![CDATA[text]]></MsgType>' +
		'<Content><![CDATA[你好 & &lt;欢迎&gt;]]></Content></xml>';

	afterEach(() => jest.restoreAllMocks());

	it('明文模式直接以 XML 应答，并输出回复参数', async () => {
		const { ctx, sendResponse, getParentNodes } = createOfficialAccountContext({
			parameters: respondTextParameters,
			parentNodes: [
				{
					name: 'Wechat OfficialAccount Trigger',
					type: 'n8n-nodes-wechat.wechatOfficialAccountTrigger',
					typeVersion: 1,
					parameters: { encryptType: 'plaintext', token: 'tk', aesKey: AES_KEY },
				} as never,
			],
		});

		const result = await run(ctx);

		expect(getParentNodes).toHaveBeenCalledWith('Wechat OfficialAccount', {
			includeNodeParameters: true,
		});
		expect(sendResponse.mock.calls).toEqual([
			[{ headers: { 'Content-Type': 'application/xml' }, statusCode: 200, body: plainXml }],
		]);
		expect(result).toEqual(expectedOutput);
	});

	it('安全模式以加密 XML 应答，独立解密得到明文 XML 与 appid，签名可校验', async () => {
		jest.spyOn(Date, 'now').mockReturnValue(1700000000123);
		jest.spyOn(Math, 'random').mockReturnValue(0.123456789);
		const { ctx, sendResponse } = createOfficialAccountContext({
			parameters: respondTextParameters,
			parentNodes: [
				{
					name: 'Wechat OfficialAccount Trigger',
					type: 'n8n-nodes-wechat.wechatOfficialAccountTrigger',
					typeVersion: 1,
					parameters: { encryptType: 'ciphertext', token: 'tk', aesKey: AES_KEY },
				} as never,
			],
		});

		const result = await run(ctx);

		expect(sendResponse).toHaveBeenCalledTimes(1);
		const response = sendResponse.mock.calls[0][0] as IDataObject;
		expect(response).toEqual({
			headers: { 'Content-Type': 'application/xml' },
			statusCode: 200,
			body: expect.any(String),
		});
		const match =
			/^<xml><Encrypt><!\[CDATA\[([A-Za-z0-9+/=]+)\]\]><\/Encrypt><MsgSignature><!\[CDATA\[([0-9a-f]{40})\]\]><\/MsgSignature><TimeStamp>1700000000<\/TimeStamp><Nonce><!\[CDATA\[12345678\]\]><\/Nonce><\/xml>$/.exec(
				response.body as string,
			);
		expect(match).not.toBeNull();
		const [, encrypt, signature] = match as RegExpExecArray;
		expect(signature).toBe(wechatWeComSign('tk', '1700000000', '12345678', encrypt));
		expect(wechatWeComDecrypt(encrypt)).toEqual({ message: plainXml, receiveId: 'wx1' });
		expect(result).toEqual(expectedOutput);
	});
});

describe('公众号 v1：参数值为 null', () => {
	it('回复文本消息的文本内容求值为 null 时照常应答，XML 中 Content 为空元素', async () => {
		const { ctx, sendResponse } = createOfficialAccountContext({
			parameters: {
				resource: 'response',
				operation: 'respondText',
				ToUserName: 'oUser1',
				FromUserName: 'gh_abc',
				CreateTime: 1700000000,
				MsgType: 'text',
				Content: null,
			},
			parentNodes: [
				{
					name: 'Wechat OfficialAccount Trigger',
					type: 'n8n-nodes-wechat.wechatOfficialAccountTrigger',
					typeVersion: 1,
					parameters: { encryptType: 'plaintext', token: 'tk', aesKey: AES_KEY },
				} as never,
			],
		});

		const result = await run(ctx);

		expect(sendResponse.mock.calls).toEqual([
			[
				{
					headers: { 'Content-Type': 'application/xml' },
					statusCode: 200,
					body:
						'<xml><ToUserName><![CDATA[oUser1]]></ToUserName><FromUserName><![CDATA[gh_abc]]></FromUserName>' +
						'<CreateTime>1700000000</CreateTime><MsgType><![CDATA[text]]></MsgType><Content/></xml>',
				},
			],
		]);
		expect((result[0][0].json as unknown as INodeExecutionData[])[0].json).toMatchObject({
			Content: null,
			success: true,
		});
	});

	it('发送模板消息的可选参数求值为 null 时照常请求，null 原样放进 body', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ errcode: 0, errmsg: 'ok', msgid: 200228333 }));
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'template',
				operation: 'sendTemplateMessage',
				touser: 'o1',
				template_id: 'tpl1',
				url: null,
				miniprogram: { appid: null, pagepath: '' },
				data: '{"keyword1":{"value":"巧克力"}}',
				client_msg_id: null,
			},
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			touser: 'o1',
			template_id: 'tpl1',
			url: null,
			miniprogram: { appid: null, pagepath: '' },
			data: { keyword1: { value: '巧克力' } },
			client_msg_id: null,
		});
		expect(result).toEqual([
			[{ json: [{ json: { errcode: 0, errmsg: 'ok', msgid: 200228333 } }] }],
		] as unknown as INodeExecutionData[][]);
	});
});
