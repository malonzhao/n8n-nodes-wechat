import { IDataObject, NodeOperationError } from 'n8n-workflow';
import { WechatOfficialAccountTrigger } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccountTrigger.node';
import { createFakeWebhookContext, FakeWebhookOptions } from '../../helpers/fakeWebhookFunctions';
import {
	AES_KEY,
	officialSign,
	wechatWeComEncrypt,
	wechatWeComSign,
} from '../../helpers/wechatWeComCrypto';
import type { IHookFunctions } from 'n8n-workflow';
import { validateOfficialAccountConfig } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccountTrigger.node';
import * as CallbackParser from '../../../utils/CallbackParser';

const trigger = new WechatOfficialAccountTrigger();
const TOKEN = 'QDG6eK';
const TIMESTAMP = '1409659813';
const NONCE = '1372623149';
const APP_ID = 'wx123';
const SIGNATURE = officialSign(TOKEN, TIMESTAMP, NONCE);

/** 公众号文本消息明文 XML。 */
const TEXT_XML =
	'<xml><ToUserName><![CDATA[gh_abc]]></ToUserName><FromUserName><![CDATA[openid1]]></FromUserName>' +
	'<CreateTime>1348831860</CreateTime><MsgType><![CDATA[text]]></MsgType>' +
	'<Content><![CDATA[你好]]></Content><MsgId>7225616052734251018</MsgId></xml>';

/** 模拟 n8n xml2js 解析 TEXT_XML 后的 body.xml。 */
const PARSED_TEXT = {
	tousername: 'gh_abc',
	fromusername: 'openid1',
	createtime: '1348831860',
	msgtype: 'text',
	content: '你好',
	msgid: '7225616052734251018',
};

/** 以 v1 Trigger 执行 webhook，参数默认 Token 与明文模式。 */
const run = (options: FakeWebhookOptions) => {
	const fake = createFakeWebhookContext({
		...options,
		parameters: { token: TOKEN, encryptType: 'plaintext', aesKey: AES_KEY, ...options.parameters },
	});
	return { ...fake, call: () => trigger.webhook.call(fake.ctx) };
};

/** 构造带三参数签名的 query。 */
const signedQuery = (extra: IDataObject = {}) => ({
	signature: SIGNATURE,
	timestamp: TIMESTAMP,
	nonce: NONCE,
	...extra,
});

/** 构造安全模式的 POST 请求参数。 */
const cipherRequest = (extra: { query?: IDataObject; msgSignature?: string } = {}) => {
	const encrypt = wechatWeComEncrypt(TEXT_XML, APP_ID);
	return {
		method: 'POST' as const,
		query: signedQuery({
			encrypt_type: 'aes',
			msg_signature: extra.msgSignature ?? wechatWeComSign(TOKEN, TIMESTAMP, NONCE, encrypt),
			...extra.query,
		}),
		body: { xml: { tousername: 'gh_abc', encrypt } },
		parameters: { encryptType: 'ciphertext' },
	};
};

afterEach(() => jest.restoreAllMocks());

describe('Wechat OfficialAccount Trigger v1 表征', () => {
	describe('GET 服务器配置验证', () => {
		it('签名正确时以 echostr 应答并不触发工作流', async () => {
			const { call, response } = run({
				method: 'GET',
				query: signedQuery({ echostr: 'echo-123' }),
			});
			await expect(call()).resolves.toEqual({ noWebhookResponse: true });
			expect(response.send).toHaveBeenCalledWith('echo-123');
		});
	});

	describe('POST 消息', () => {
		it('明文模式直接输出 body.xml', async () => {
			const body = { xml: { ...PARSED_TEXT } };
			const { call } = run({ method: 'POST', query: signedQuery(), body });
			await expect(call()).resolves.toEqual({ workflowData: [[{ json: PARSED_TEXT }]] });
		});

		it('兼容模式输出 body.xml 的明文字段并去掉 encrypt', async () => {
			const body = { xml: { ...PARSED_TEXT, encrypt: 'cipher' } };
			const { call } = run({
				method: 'POST',
				query: signedQuery({ encrypt_type: 'aes', msg_signature: 'any' }),
				body,
				parameters: { encryptType: 'compatible' },
			});
			const result = await call();
			expect(result).toEqual({ workflowData: [[{ json: PARSED_TEXT }]] });
			expect(result.workflowData?.[0][0].json).not.toHaveProperty('encrypt');
		});

		it('安全模式解密后输出现状：数字转为 number，超长 MsgId 丢失精度', async () => {
			const { call } = run(cipherRequest());
			const result = await call();
			expect(String(result.workflowData?.[0][0].json.msgid)).not.toBe('7225616052734251018');
			expect(result).toEqual({
				workflowData: [
					[
						{
							json: {
								tousername: 'gh_abc',
								fromusername: 'openid1',
								createtime: 1348831860,
								msgtype: 'text',
								content: '你好',
								msgid: Number('7225616052734251018'),
							},
						},
					],
				],
			});
		});
	});

	describe('签名校验失败时抛 NodeOperationError', () => {
		it('缺少签名参数', async () => {
			const { call } = run({
				method: 'POST',
				query: { timestamp: TIMESTAMP, nonce: NONCE },
				body: { xml: { ...PARSED_TEXT } },
			});
			const promise = call();
			await expect(promise).rejects.toThrow(NodeOperationError);
			await expect(promise).rejects.toThrow('签名参数缺失');
		});

		it('signature 错误', async () => {
			const { call } = run({
				method: 'POST',
				query: signedQuery({ signature: 'wrong' }),
				body: { xml: { ...PARSED_TEXT } },
			});
			const promise = call();
			await expect(promise).rejects.toThrow(NodeOperationError);
			await expect(promise).rejects.toThrow('签名或参数无效');
		});

		it('安全模式 msg_signature 错误', async () => {
			const { call } = run(cipherRequest({ msgSignature: 'wrong' }));
			const promise = call();
			await expect(promise).rejects.toThrow(NodeOperationError);
			await expect(promise).rejects.toThrow('加密签名无效');
		});

		it('安全模式请求缺少 encrypt_type=aes', async () => {
			const { call } = run(cipherRequest({ query: { encrypt_type: undefined } }));
			const promise = call();
			await expect(promise).rejects.toThrow(NodeOperationError);
			await expect(promise).rejects.toThrow(
				'节点的「消息加解密方式」与微信开发者平台「消息与事件推送」中配置的不一致',
			);
		});
	});
});

/** v2 测试使用的凭证。 */
const V2_CREDENTIALS = { wechatOfficialAccountApi: { appid: APP_ID, secret: 'secret' } };

/** 拍照发图事件的明文 XML，PicList 中有两个 item。 */
const PIC_EVENT_XML =
	'<xml><ToUserName><![CDATA[gh_abc]]></ToUserName><FromUserName><![CDATA[openid1]]></FromUserName>' +
	'<CreateTime>1408090816</CreateTime><MsgType><![CDATA[event]]></MsgType>' +
	'<Event><![CDATA[pic_photo_or_album]]></Event><EventKey><![CDATA[6]]></EventKey>' +
	'<SendPicsInfo><Count>2</Count><PicList>' +
	'<item><PicMd5Sum><![CDATA[1b5f7c23b5bf75682a53e7b6d163e185]]></PicMd5Sum></item>' +
	'<item><PicMd5Sum><![CDATA[6a3e8f2c9d1b4e5f7a8b9c0d1e2f3a4b]]></PicMd5Sum></item>' +
	'</PicList></SendPicsInfo></xml>';

/** TEXT_XML 在 v2 中的期望输出。 */
const V2_TEXT_OUTPUT = {
	tousername: 'gh_abc',
	fromusername: 'openid1',
	createtime: 1348831860,
	msgtype: 'text',
	content: '你好',
	msgid: '7225616052734251018',
};

/** 构造指定内容的文本消息明文 XML。 */
const textXml = (content: string) =>
	'<xml><ToUserName><![CDATA[gh_abc]]></ToUserName><FromUserName><![CDATA[openid1]]></FromUserName>' +
	`<CreateTime>1348831860</CreateTime><MsgType><![CDATA[text]]></MsgType>` +
	`<Content><![CDATA[${content}]]></Content><MsgId>7225616052734251018</MsgId></xml>`;

/** 构造加密模式的原始请求体 XML 及其模拟 n8n xml2js 预解析的结果。 */
const encryptedBody = (encrypt: string, plainFields = '', plainParsed: IDataObject = {}) => ({
	rawBody: `<xml><ToUserName><![CDATA[gh_abc]]></ToUserName>${plainFields}<Encrypt><![CDATA[${encrypt}]]></Encrypt></xml>`,
	body: { xml: { tousername: 'gh_abc', ...plainParsed, encrypt } },
});

/** 以 v2 Trigger 执行 webhook，参数默认 Token、明文模式与立即返回。 */
const runV2 = (options: FakeWebhookOptions) => {
	const fake = createFakeWebhookContext({
		credentials: V2_CREDENTIALS,
		...options,
		typeVersion: 2,
		parameters: {
			token: TOKEN,
			encryptType: 'plaintext',
			responseMode: 'immediate',
			...options.parameters,
		},
	});
	return { ...fake, call: () => trigger.webhook.call(fake.ctx) };
};

/** 构造明文模式的 v2 POST 请求参数，body 模拟 n8n 预解析出的 xml 根对象。 */
const plainV2Request = (xml: string = TEXT_XML, query: IDataObject = signedQuery()) => ({
	method: 'POST' as const,
	query,
	rawBody: xml,
	body: { xml: { tousername: 'gh_abc' } },
	headers: { 'content-type': 'text/xml' },
});

/** 构造加密模式的 v2 POST 请求参数，默认安全模式且不带 signature。 */
const cipherV2Request = (
	extra: {
		message?: string;
		appId?: string;
		encrypt?: string;
		msgSignature?: string;
		query?: IDataObject;
		plainFields?: string;
		plainParsed?: IDataObject;
		encryptType?: string;
	} = {},
) => {
	const encrypt =
		extra.encrypt ?? wechatWeComEncrypt(extra.message ?? TEXT_XML, extra.appId ?? APP_ID);
	return {
		method: 'POST' as const,
		query: {
			timestamp: TIMESTAMP,
			nonce: NONCE,
			encrypt_type: 'aes',
			msg_signature: extra.msgSignature ?? wechatWeComSign(TOKEN, TIMESTAMP, NONCE, encrypt),
			...extra.query,
		},
		...encryptedBody(encrypt, extra.plainFields, extra.plainParsed),
		headers: { 'content-type': 'text/xml' },
		parameters: { encryptType: extra.encryptType ?? 'ciphertext', aesKey: AES_KEY },
	};
};

/** 断言请求被以 403 拒绝、记录了原因且没有触发工作流。 */
const expectRejected = async (fake: ReturnType<typeof runV2>, reason: string) => {
	const result = await fake.call();
	expect(result).toEqual({ noWebhookResponse: true });
	expect(result).not.toHaveProperty('workflowData');
	expect(fake.response.status).toHaveBeenCalledWith(403);
	expect(fake.response.end).toHaveBeenCalled();
	expect(fake.response.send).not.toHaveBeenCalled();
	expect(fake.logger.warn).toHaveBeenCalledWith(
		expect.stringContaining('Wechat OfficialAccount Trigger 拒绝回调请求：'),
	);
	expect(fake.logger.warn).toHaveBeenCalledWith(expect.stringContaining(reason));
};

/** 取出 webhook 结果中第一个 item 的 json。 */
const firstJson = (result: { workflowData?: Array<Array<{ json: IDataObject }>> }) =>
	result.workflowData?.[0][0].json;

/** 以 v1 或 v2 节点执行激活校验。 */
const activate = (parameters: IDataObject, typeVersion = 2) => {
	const { ctx } = createFakeWebhookContext({ parameters, typeVersion });
	return trigger.webhookMethods.default.create.call(ctx as unknown as IHookFunctions);
};

describe('Wechat OfficialAccount Trigger v2 描述', () => {
	const { description } = trigger;

	it('版本为 [1, 2]', () => {
		expect(description.version).toEqual([1, 2]);
	});

	it('responseMode 仅在 v2 显示，默认立即返回，提供两个选项', () => {
		const responseMode = description.properties.find((p) => p.name === 'responseMode');
		expect(responseMode?.displayOptions).toEqual({ show: { '@version': [2] } });
		expect(responseMode?.default).toBe('immediate');
		expect(responseMode?.options?.map((o) => ('value' in o ? o.value : undefined))).toEqual([
			'immediate',
			'passive',
		]);
	});

	it('声明两份 aesKey：v1 非必填，v2 必填且只在兼容与安全模式下显示', () => {
		const aesKeys = description.properties.filter((p) => p.name === 'aesKey');
		expect(aesKeys).toHaveLength(2);
		const [v1, v2] = aesKeys;
		expect(v1.displayOptions).toEqual({
			show: { '@version': [1], encryptType: ['compatible', 'ciphertext'] },
		});
		expect(v1.required).toBeUndefined();
		expect(v2.displayOptions).toEqual({
			show: { '@version': [2], encryptType: ['compatible', 'ciphertext'] },
		});
		expect(v2.required).toBe(true);
		expect(v2.typeOptions).toEqual({ password: true });
	});

	it('配置项显示名按管理后台配置项书写，说明写在 hint 中，v1 的密钥也有 hint', () => {
		const byName = (name: string) => description.properties.filter((p) => p.name === name);
		const [token] = byName('token');
		const [encryptType] = byName('encryptType');
		expect(token.displayName).toBe('令牌(Token)');
		expect(token.hint).toContain('3–32 位英文字母或数字');
		expect(encryptType.displayName).toBe('消息加解密方式');
		expect(encryptType.hint).toContain('「消息与事件推送」');
		for (const aesKey of byName('aesKey')) {
			expect(aesKey.displayName).toBe('消息加解密密钥(EncodingAESKey)');
			expect(aesKey.hint).toContain('43 个字符');
			expect(aesKey.description).toBeUndefined();
		}
		expect(token.description).toBeUndefined();
		expect(encryptType.description).toBeUndefined();
	});

	it('webhook path 不变，POST 的 responseMode 以 immediate 判定', () => {
		const [setup, post] = description.webhooks ?? [];
		expect(setup).toMatchObject({
			httpMethod: 'GET',
			path: 'official-account',
			responseMode: 'onReceived',
		});
		expect(post).toMatchObject({
			httpMethod: 'POST',
			path: 'official-account',
			responseMode:
				'={{$parameter["responseMode"] === "immediate" ? "onReceived" : "responseNode"}}',
		});
	});

	it('说明与激活提示描述公众号回调，不再出现 Server-Sent Events', () => {
		expect(description.description).toBe('接收微信公众号推送的消息与事件回调并触发工作流');
		expect(description.description).not.toMatch(/Server-Sent Events|SSE/);
		expect(description.activationMessage).not.toMatch(/Server-Sent Events|SSE/);
		expect(description.activationMessage).toContain(
			'微信开发者平台「我的业务 - 公众号 - 消息与事件推送」',
		);
		expect(description.activationMessage).toContain('XML');
	});

	it('subtitle 在 v2 显示加解密方式与响应方式，v1 只显示加解密方式', () => {
		expect(description.subtitle).toBe(
			'={{($parameter["encryptType"] === "ciphertext" ? "安全模式" : $parameter["encryptType"] === "compatible" ? "兼容模式" : "明文模式") + ($parameter["responseMode"] === undefined ? "" : $parameter["responseMode"] === "passive" ? " · 被动回复" : " · 立即返回")}}',
		);
	});

	it('凭证保持必填', () => {
		expect(description.credentials).toEqual([{ name: 'wechatOfficialAccountApi', required: true }]);
	});
});

describe('Wechat OfficialAccount Trigger 激活校验', () => {
	it('v1 的 create 在 Token 非法时也返回 true', async () => {
		await expect(
			activate({ token: 'a b', encryptType: 'ciphertext', aesKey: 'x' }, 1),
		).resolves.toBe(true);
	});

	it.each([
		['含空格', 'abc 123', '当前包含空格或换行'],
		['过短', 'ab', '当前为 2 个字符'],
		['过长', 'a'.repeat(33), '当前为 33 个字符'],
		['含符号', 'abc#123', '当前包含英文字母与数字以外的字符'],
	])('v2 Token %s时激活失败', async (_label, token, detail) => {
		const promise = activate({ token, encryptType: 'plaintext' });
		await expect(promise).rejects.toThrow(NodeOperationError);
		await expect(promise).rejects.toThrow(
			`Wechat OfficialAccount Trigger 配置无效：「令牌(Token)」只能是 3–32 位英文字母或数字，${detail}`,
		);
		await expect(promise).rejects.toMatchObject({
			description:
				'请从微信开发者平台「消息与事件推送」中重新复制 Token 与 EncodingAESKey，填入「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」',
		});
	});

	it('v2 安全模式 aesKey 为 42 个字符时激活失败', async () => {
		const promise = activate({ token: TOKEN, encryptType: 'ciphertext', aesKey: AES_KEY.slice(1) });
		await expect(promise).rejects.toThrow(NodeOperationError);
		await expect(promise).rejects.toThrow(
			'Wechat OfficialAccount Trigger 配置无效：「消息加解密密钥(EncodingAESKey)」无效：应为 43 个字符，实际为 42 个字符',
		);
	});

	it('v2 安全模式 aesKey 含非法字符时激活失败', async () => {
		const promise = activate({
			token: TOKEN,
			encryptType: 'ciphertext',
			aesKey: `${AES_KEY.slice(1)}-`,
		});
		await expect(promise).rejects.toThrow(
			'「消息加解密密钥(EncodingAESKey)」无效：只能包含字母、数字、+ 与 /',
		);
	});

	it('v2 兼容模式同样校验 aesKey', async () => {
		await expect(activate({ token: TOKEN, encryptType: 'compatible', aesKey: '' })).rejects.toThrow(
			'「消息加解密密钥(EncodingAESKey)」无效：应为 43 个字符，实际为 0 个字符',
		);
	});

	it('v2 明文模式不校验 aesKey，aesKey 为空也能激活', async () => {
		await expect(activate({ token: TOKEN, encryptType: 'plaintext' })).resolves.toBe(true);
		await expect(activate({ token: TOKEN, encryptType: 'plaintext', aesKey: '' })).resolves.toBe(
			true,
		);
	});

	it('v2 安全模式配置合规时激活成功', async () => {
		await expect(
			activate({ token: TOKEN, encryptType: 'ciphertext', aesKey: AES_KEY }),
		).resolves.toBe(true);
	});

	it('checkExists 返回 false，delete 返回 true', async () => {
		const { ctx } = createFakeWebhookContext({ typeVersion: 2 });
		const hook = ctx as unknown as IHookFunctions;
		await expect(trigger.webhookMethods.default.checkExists.call(hook)).resolves.toBe(false);
		await expect(trigger.webhookMethods.default.delete.call(hook)).resolves.toBe(true);
	});

	it('validateOfficialAccountConfig 合规时返回 undefined', () => {
		expect(validateOfficialAccountConfig(TOKEN, 'ciphertext', AES_KEY)).toBeUndefined();
		expect(validateOfficialAccountConfig('a'.repeat(32), 'plaintext', undefined)).toBeUndefined();
		expect(validateOfficialAccountConfig(undefined, 'plaintext', undefined)).toBe(
			'「令牌(Token)」只能是 3–32 位英文字母或数字，当前为空',
		);
	});

	it('validateOfficialAccountConfig 在 Token 不是文本时说明类型不对', () => {
		expect(validateOfficialAccountConfig(123456, 'plaintext', undefined)).toBe(
			'「令牌(Token)」只能是 3–32 位英文字母或数字，当前不是文本',
		);
	});
});

describe('Wechat OfficialAccount Trigger v2 URL 验证', () => {
	it('签名正确时以纯文本返回 echostr，不触发工作流', async () => {
		const fake = runV2({ method: 'GET', query: signedQuery({ echostr: 'echo-123' }) });
		const result = await fake.call();
		expect(result).toEqual({ noWebhookResponse: true });
		expect(fake.response.status).toHaveBeenCalledWith(200);
		expect(fake.response.type).toHaveBeenCalledWith('text/plain');
		expect(fake.response.send).toHaveBeenCalledWith('echo-123');
	});

	it('签名错误时返回 403，不返回 echostr', async () => {
		const fake = runV2({
			method: 'GET',
			query: signedQuery({ signature: 'wrong', echostr: 'echo-123' }),
		});
		await expectRejected(fake, 'URL 验证签名错误，请确认节点的「令牌(Token)」');
	});

	it('缺少签名参数时返回 403', async () => {
		const fake = runV2({ method: 'GET', query: { timestamp: TIMESTAMP, echostr: 'echo-123' } });
		await expectRejected(fake, 'URL 验证请求缺少 signature、timestamp 或 nonce');
	});

	it('缺少 echostr 时返回 403', async () => {
		const fake = runV2({ method: 'GET', query: signedQuery() });
		await expectRejected(fake, 'URL 验证请求缺少 echostr');
	});
});

describe('Wechat OfficialAccount Trigger v2 明文模式', () => {
	it('签名正确时触发工作流，createtime 为数值，msgid 为字符串', async () => {
		const fake = runV2(plainV2Request());
		const result = await fake.call();
		expect(firstJson(result)).toEqual(V2_TEXT_OUTPUT);
		expect(fake.response.status).toHaveBeenCalledWith(200);
		expect(fake.response.send).toHaveBeenCalledWith('');
	});

	it.each([
		['signature', { timestamp: TIMESTAMP, nonce: NONCE }],
		['timestamp', { signature: SIGNATURE, nonce: NONCE }],
		['nonce', { signature: SIGNATURE, timestamp: TIMESTAMP }],
	])('缺少 %s 时返回 403', async (_label, query) => {
		const fake = runV2(plainV2Request(TEXT_XML, query));
		await expectRejected(fake, '消息请求缺少 signature、timestamp 或 nonce');
	});

	it('signature 错误时返回 403', async () => {
		const fake = runV2(plainV2Request(TEXT_XML, signedQuery({ signature: 'wrong' })));
		await expectRejected(fake, '消息签名 signature 错误，请确认节点的「令牌(Token)」');
	});

	it('回调内容不是 XML 时抛 NodeOperationError', async () => {
		const fake = runV2(plainV2Request('<html></html>'));
		const promise = fake.call();
		await expect(promise).rejects.toThrow(NodeOperationError);
		await expect(promise).rejects.toThrow('回调内容解析失败：');
	});
});

describe('Wechat OfficialAccount Trigger v2 加密模式', () => {
	it('安全模式验签解密后触发工作流', async () => {
		const fake = runV2(cipherV2Request());
		const result = await fake.call();
		expect(firstJson(result)).toEqual(V2_TEXT_OUTPUT);
		expect(fake.getCredentials).toHaveBeenCalledWith('wechatOfficialAccountApi');
	});

	it('不依赖 signature：只有 msg_signature 时正常触发，signature 错误也不影响', async () => {
		const withoutSignature = runV2(cipherV2Request());
		expect(firstJson(await withoutSignature.call())).toEqual(V2_TEXT_OUTPUT);
		const wrongSignature = runV2(cipherV2Request({ query: { signature: 'wrong' } }));
		expect(firstJson(await wrongSignature.call())).toEqual(V2_TEXT_OUTPUT);
	});

	it('msg_signature 不是对 Encrypt 计算得到的签名时返回 403', async () => {
		const fake = runV2(
			cipherV2Request({ msgSignature: wechatWeComSign(TOKEN, TIMESTAMP, NONCE, 'other') }),
		);
		await expectRejected(fake, '消息签名 msg_signature 错误，请确认节点的「令牌(Token)」');
	});

	it.each([
		['msg_signature', { msg_signature: undefined }],
		['timestamp', { timestamp: undefined }],
		['nonce', { nonce: undefined }],
	])('缺少 %s 时返回 403', async (_label, query) => {
		const fake = runV2(cipherV2Request({ query }));
		await expectRejected(fake, '消息请求缺少 msg_signature、timestamp 或 nonce');
	});

	it('请求体缺少 Encrypt 时返回 403', async () => {
		const fake = runV2({
			...cipherV2Request(),
			rawBody: '<xml><ToUserName><![CDATA[gh_abc]]></ToUserName></xml>',
			body: { xml: { tousername: 'gh_abc' } },
		});
		await expectRejected(fake, '请求体缺少 Encrypt');
	});

	it.each([
		['预解析结果为空对象', {}],
		['预解析结果为字符串', '<xml><Encrypt>abc</xml>'],
		['根节点不是对象', { xml: 'abc' }],
	])('%s时，按请求体不是 XML 返回 403', async (_label, body) => {
		const fake = runV2({ ...cipherV2Request(), body });
		await expectRejected(fake, '请求体不是以 <xml> 为根节点的 XML');
	});

	it.each([
		['Encrypt 为空字符串', { xml: { encrypt: '' } }],
		['Encrypt 为对象', { xml: { encrypt: { _: 'abc' } } }],
	])('%s、取不到 Encrypt 时返回 403', async (_label, body) => {
		const fake = runV2({ ...cipherV2Request(), body });
		await expectRejected(fake, '请求体缺少 Encrypt');
	});

	it('body.xml.encrypt 为数组（根节点下有多个 Encrypt）时返回 403', async () => {
		const request = cipherV2Request();
		const encrypt = request.body.xml.encrypt;
		const fake = runV2({
			...request,
			body: { xml: { tousername: 'gh_abc', encrypt: [encrypt, encrypt] } },
		});
		await expectRejected(fake, '请求体缺少 Encrypt');
	});

	it('Encrypt 只从预解析结果读取，不从原始请求体读取', async () => {
		const request = cipherV2Request();
		const fake = runV2({ ...request, body: { xml: { tousername: 'gh_abc' } } });
		await expectRejected(fake, '请求体缺少 Encrypt');
	});

	it('兼容模式下请求体明文字段含未拆分的 ]]> 与 < 时，仍以 Encrypt 解密的内容为准', async () => {
		const fake = runV2(
			cipherV2Request({
				encryptType: 'compatible',
				message: textXml('密文内容'),
				plainFields: '<Content><![CDATA[a ]]> b < c & d]]></Content>',
			}),
		);
		expect(firstJson(await fake.call())).toEqual({ ...V2_TEXT_OUTPUT, content: '密文内容' });
	});

	it('兼容模式下粉丝文本含 <Encrypt>abc</Encrypt> 字样时仍以根节点 Encrypt 解密并正常输出', async () => {
		const fake = runV2(
			cipherV2Request({
				encryptType: 'compatible',
				message: textXml('密文内容'),
				plainFields: '<Content><![CDATA[<Encrypt>abc</Encrypt>]]></Content>',
				plainParsed: { content: '<Encrypt>abc</Encrypt>' },
			}),
		);
		expect(firstJson(await fake.call())).toEqual({ ...V2_TEXT_OUTPUT, content: '密文内容' });
	});

	it('验签前不自行解析请求体：原始请求体含大量未闭合的 CDATA 开头时仍以预解析的 Encrypt 处理', async () => {
		const rawBody = `<xml>${'<a><![CDATA[x'.repeat(20000)}</xml>`;
		const parse = jest.spyOn(CallbackParser, 'parseCallbackXml');
		const fake = runV2({ ...cipherV2Request(), rawBody });
		expect(firstJson(await fake.call())).toEqual(V2_TEXT_OUTPUT);
		expect(parse).toHaveBeenCalledTimes(1);
		expect(parse).not.toHaveBeenCalledWith(rawBody);
	});

	it('AppID 不一致时返回 403，日志写明两个 AppID', async () => {
		const fake = runV2(cipherV2Request({ appId: 'wx456' }));
		await expectRejected(
			fake,
			'消息中的 AppID wx456 与凭证「开发者ID(appid)」中的 wx123 不一致，请为 Trigger 选择当前公众号的凭证',
		);
	});

	it('兼容模式以 Encrypt 解密的内容为准，忽略请求体中的明文字段', async () => {
		const fake = runV2(
			cipherV2Request({
				encryptType: 'compatible',
				message: textXml('密文内容'),
				plainFields:
					'<FromUserName><![CDATA[fake]]></FromUserName><Content><![CDATA[明文内容]]></Content>',
				plainParsed: { fromusername: 'fake', content: '明文内容' },
			}),
		);
		const json = firstJson(await fake.call());
		expect(json).toEqual({ ...V2_TEXT_OUTPUT, content: '密文内容' });
		expect(json).not.toHaveProperty('encrypt');
	});

	it('解密失败时抛 NodeOperationError 并提示核对 EncodingAESKey', async () => {
		const fake = runV2(cipherV2Request({ encrypt: 'abcd' }));
		const promise = fake.call();
		await expect(promise).rejects.toThrow(NodeOperationError);
		await expect(promise).rejects.toThrow('回调解密失败：');
		await expect(promise).rejects.toMatchObject({
			description:
				'请确认节点的「消息加解密密钥(EncodingAESKey)」与微信开发者平台「消息与事件推送」中的 EncodingAESKey 一致',
		});
		expect(fake.response.send).not.toHaveBeenCalled();
	});

	it('解密后的内容不是 XML 时抛 NodeOperationError', async () => {
		const fake = runV2(cipherV2Request({ message: 'not xml' }));
		await expect(fake.call()).rejects.toThrow('回调内容解析失败：');
	});
});

describe('Wechat OfficialAccount Trigger v2 请求前置检查', () => {
	it('配置为明文模式但请求带 encrypt_type=aes 时返回 403', async () => {
		const fake = runV2(plainV2Request(TEXT_XML, signedQuery({ encrypt_type: 'aes' })));
		await expectRejected(
			fake,
			'微信开发者平台「消息与事件推送」已开启兼容模式或安全模式，请把节点的「消息加解密方式」改为对应模式',
		);
	});

	it('配置为安全模式但请求不带 encrypt_type 时返回 403', async () => {
		const fake = runV2({
			...plainV2Request(),
			parameters: { encryptType: 'ciphertext', aesKey: AES_KEY },
		});
		await expectRejected(
			fake,
			'微信开发者平台「消息与事件推送」中是明文模式，请把节点的「消息加解密方式」改为明文模式',
		);
	});

	it('配置为兼容模式但请求不带 encrypt_type 时返回 403', async () => {
		const fake = runV2({
			...plainV2Request(),
			parameters: { encryptType: 'compatible', aesKey: AES_KEY },
		});
		await expectRejected(
			fake,
			'微信开发者平台「消息与事件推送」中是明文模式，请把节点的「消息加解密方式」改为明文模式',
		);
	});

	it('content-type 为 JSON 时返回 403，提示改为 XML', async () => {
		const fake = runV2({
			...plainV2Request('{"ToUserName":"gh_abc"}'),
			headers: { 'content-type': 'application/json; charset=utf-8' },
		});
		await expectRejected(
			fake,
			'请求体是 JSON 格式，请在微信开发者平台「消息与事件推送」中把数据格式改为 XML',
		);
		expect(fake.logger.warn).toHaveBeenCalledWith(expect.stringContaining('数据格式改为 XML'));
	});

	it('请求体以 { 开头时返回 403，提示改为 XML', async () => {
		const fake = runV2(plainV2Request('  \n{"ToUserName":"gh_abc"}'));
		await expectRejected(fake, '数据格式改为 XML');
	});

	it('rawBody 缺失时返回 403', async () => {
		const fake = runV2({ ...plainV2Request(), rawBody: undefined });
		await expectRejected(fake, '无法读取原始请求体，请确认 n8n 前的反向代理或中间件没有改写');
	});

	it('rawBody 为空时返回 403', async () => {
		const fake = runV2({ ...plainV2Request(), rawBody: Buffer.alloc(0) });
		await expectRejected(fake, '无法读取原始请求体');
	});

	it('n8n 未把请求体预解析为 XML 时，即使签名有效也直接 403，不解析请求体', async () => {
		const flood = `<xml>${'<a><![CDATA[x]]></b>'.repeat(20000)}</xml>`;
		const fake = runV2({
			...plainV2Request(flood),
			body: flood,
			headers: { 'content-type': 'text/plain' },
		});
		const parse = jest.spyOn(CallbackParser, 'parseCallbackXml');
		await expectRejected(fake, '请求体不是以 <xml> 为根节点的 XML');
		expect(parse).not.toHaveBeenCalled();
	});
});

describe('Wechat OfficialAccount Trigger v2 回调内容解析', () => {
	it('多行文本保留换行与空行', async () => {
		const fake = runV2(plainV2Request(textXml('第一行\n\n第二行')));
		expect(firstJson(await fake.call())?.content).toBe('第一行\n\n第二行');
	});

	it('拍照发图事件的多个 item 转为数组并保留内部字段', async () => {
		const fake = runV2(plainV2Request(PIC_EVENT_XML));
		expect(firstJson(await fake.call())).toEqual({
			tousername: 'gh_abc',
			fromusername: 'openid1',
			createtime: 1408090816,
			msgtype: 'event',
			event: 'pic_photo_or_album',
			eventkey: '6',
			sendpicsinfo: {
				count: 2,
				piclist: {
					item: [
						{ picmd5sum: '1b5f7c23b5bf75682a53e7b6d163e185' },
						{ picmd5sum: '6a3e8f2c9d1b4e5f7a8b9c0d1e2f3a4b' },
					],
				},
			},
		});
	});

	it('超长 MsgId 保留为字符串', async () => {
		const fake = runV2(cipherV2Request());
		expect(firstJson(await fake.call())?.msgid).toBe('7225616052734251018');
	});

	it('同一消息在明文模式与安全模式下输出完全相同', async () => {
		for (const xml of [TEXT_XML, PIC_EVENT_XML, textXml('第一行\n\n第二行')]) {
			const plain = await runV2(plainV2Request(xml)).call();
			const cipher = await runV2(cipherV2Request({ message: xml })).call();
			expect(cipher.workflowData).toEqual(plain.workflowData);
		}
	});
});

describe('Wechat OfficialAccount Trigger v2 响应方式', () => {
	it('立即返回时先以 200 空串应答，再返回 noWebhookResponse 与 workflowData', async () => {
		const fake = runV2(plainV2Request());
		const result = await fake.call();
		expect(fake.response.status).toHaveBeenCalledWith(200);
		expect(fake.response.send).toHaveBeenCalledWith('');
		expect(result).toEqual({
			noWebhookResponse: true,
			workflowData: [[{ json: V2_TEXT_OUTPUT }]],
		});
	});

	it('被动回复时不自行应答，只返回 workflowData', async () => {
		const fake = runV2({ ...plainV2Request(), parameters: { responseMode: 'passive' } });
		const result = await fake.call();
		expect(fake.response.status).not.toHaveBeenCalled();
		expect(fake.response.send).not.toHaveBeenCalled();
		expect(result).toEqual({ workflowData: [[{ json: V2_TEXT_OUTPUT }]] });
	});

	it('安全模式被动回复同样只返回 workflowData', async () => {
		const request = cipherV2Request();
		const fake = runV2({
			...request,
			parameters: { ...request.parameters, responseMode: 'passive' },
		});
		const result = await fake.call();
		expect(fake.response.send).not.toHaveBeenCalled();
		expect(result).toEqual({ workflowData: [[{ json: V2_TEXT_OUTPUT }]] });
	});
});

describe('Wechat OfficialAccount Trigger v2 粉丝文本含未拆分的 ]]>', () => {
	const content = 'a ]]> b < c & d\n第二行 ]]>';

	it('明文模式下输出的 content 完整', async () => {
		const result = await runV2(plainV2Request(textXml(content))).call();
		expect(firstJson(result)).toEqual({ ...V2_TEXT_OUTPUT, content });
	});

	it('安全模式下输出的 content 完整', async () => {
		const result = await runV2(cipherV2Request({ message: textXml(content) })).call();
		expect(firstJson(result)).toEqual({ ...V2_TEXT_OUTPUT, content });
	});
});
