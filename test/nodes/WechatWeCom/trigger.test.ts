import { IDataObject, IHookFunctions, INodeProperties, NodeOperationError } from 'n8n-workflow';
import {
	validateCallbackConfig,
	WechatWeComTrigger,
} from '../../../nodes/WechatWeCom/WechatWeComTrigger.node';
import { createFakeWebhookContext, FakeWebhookOptions } from '../../helpers/fakeWebhookFunctions';
import { AES_KEY, wechatWeComEncrypt, wechatWeComSign } from '../../helpers/wechatWeComCrypto';

const trigger = new WechatWeComTrigger();
const TOKEN = 'QDG6eK';
const TIMESTAMP = '1409659813';
const NONCE = '1372623149';
const CORP_ID = 'ww123';
const TEXT_XML =
	'<xml><ToUserName><![CDATA[ww123]]></ToUserName><FromUserName><![CDATA[zhangsan]]></FromUserName>' +
	'<CreateTime>1348831860</CreateTime><MsgType><![CDATA[text]]></MsgType>' +
	'<Content><![CDATA[你好]]></Content><MsgId>7225616052734251018</MsgId><AgentID>1000002</AgentID></xml>';

const baseParameters = { token: TOKEN, aesKey: AES_KEY };

const run = (options: FakeWebhookOptions) => {
	const fake = createFakeWebhookContext({
		...options,
		parameters: { ...baseParameters, ...options.parameters },
	});
	return { ...fake, call: () => trigger.webhook.call(fake.ctx) };
};

const getRequest = (
	echostr: string,
	signature = wechatWeComSign(TOKEN, TIMESTAMP, NONCE, echostr),
) => ({
	method: 'GET' as const,
	query: { msg_signature: signature, timestamp: TIMESTAMP, nonce: NONCE, echostr },
});

const postRequest = (
	encrypt: string,
	extra: { signature?: string; query?: IDataObject; parameters?: IDataObject } = {},
) => ({
	method: 'POST' as const,
	query: {
		msg_signature: extra.signature ?? wechatWeComSign(TOKEN, TIMESTAMP, NONCE, encrypt),
		timestamp: TIMESTAMP,
		nonce: NONCE,
		...extra.query,
	},
	body: { xml: { tousername: CORP_ID, encrypt, agentid: '1000002' } },
	parameters: extra.parameters,
});

const expectRejected = (
	result: unknown,
	response: ReturnType<typeof createFakeWebhookContext>['response'],
) => {
	expect(result).toEqual({ noWebhookResponse: true });
	expect(result).not.toHaveProperty('workflowData');
	expect(response.status).toHaveBeenCalledWith(403);
	expect(response.end).toHaveBeenCalled();
	expect(response.send).not.toHaveBeenCalled();
};

describe('Wechat WeCom Trigger 描述', () => {
	const { description } = trigger;
	const prop = (name: string) =>
		description.properties.find((p) => p.name === name) as INodeProperties;

	it('显示名与默认名称为 Wechat WeCom Trigger，节点 name 为 wechatWeComTrigger', () => {
		expect(description.displayName).toBe('Wechat WeCom Trigger');
		expect(description.defaults.name).toBe('Wechat WeCom Trigger');
		expect(description.name).toBe('wechatWeComTrigger');
	});

	it('Token 与 EncodingAESKey 必填且为密码框，响应方式默认立即返回，凭证可选', () => {
		expect(prop('token')).toMatchObject({ required: true, typeOptions: { password: true } });
		expect(prop('aesKey')).toMatchObject({ required: true, typeOptions: { password: true } });
		expect(prop('responseMode')).toMatchObject({ displayName: '响应方式', default: 'immediate' });
		expect(
			(prop('responseMode').options as { name: string; value: string }[]).map((o) => [
				o.name,
				o.value,
			]),
		).toEqual([
			['立即返回', 'immediate'],
			['被动回复', 'passive'],
		]);
		expect(description.credentials).toEqual([{ name: 'wechatWeComApi', required: false }]);
	});

	it('配置项显示名按管理后台配置项书写，说明写在 hint 中', () => {
		expect(prop('token').displayName).toBe('令牌(Token)');
		expect(prop('token').hint).toContain('最长 32 位');
		expect(prop('aesKey').displayName).toBe('消息加解密密钥(EncodingAESKey)');
		expect(prop('aesKey').hint).toContain('43 个字符');
		for (const name of ['token', 'aesKey', 'responseMode']) {
			expect(prop(name).description).toBeUndefined();
		}
	});

	it('说明文字描述企业微信回调，webhook path 为 wechat-wecom', () => {
		expect(description.description).toBe(
			'接收企业微信自建应用推送的消息与事件回调并触发工作流，不支持智能机器人 API 模式的回调',
		);
		expect(description.activationMessage).toContain('企业微信');
		expect(description.description).not.toMatch(/Server-Sent Events/);
		expect(description.webhooks?.map((w) => [w.httpMethod, w.path, w.responseMode])).toEqual([
			['GET', 'wechat-wecom', 'onReceived'],
			[
				'POST',
				'wechat-wecom',
				'={{$parameter["responseMode"] === "passive" ? "responseNode" : "onReceived"}}',
			],
		]);
	});
});

describe('Wechat WeCom Trigger URL 验证（GET）', () => {
	it('GET 验证通过：返回解密后的 echostr 明文，纯文本且不触发工作流', async () => {
		const echostr = wechatWeComEncrypt('1616140317555161061', CORP_ID);
		const { call, response } = run(getRequest(echostr));
		const result = await call();
		expect(result).toEqual({ noWebhookResponse: true });
		expect(response.status).toHaveBeenCalledWith(200);
		expect(response.type).toHaveBeenCalledWith('text/plain');
		expect(response.send).toHaveBeenCalledTimes(1);
		expect(response.send.mock.calls[0][0]).toBe('1616140317555161061');
	});

	it('GET 签名错误：403 拒绝，不返回明文', async () => {
		const echostr = wechatWeComEncrypt('1616140317555161061', CORP_ID);
		const { call, response } = run(getRequest(echostr, 'bad-signature'));
		expectRejected(await call(), response);
	});

	it('GET 缺少 echostr：403 拒绝', async () => {
		const { call, response } = run(getRequest(''));
		expectRejected(await call(), response);
	});
});

describe('Wechat WeCom Trigger 消息回调（POST）', () => {
	it('POST 正常：验签解密后输出小写字段，MsgId 保留字符串', async () => {
		const { call } = run(postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID)));
		const result = await call();
		expect(result.workflowData).toEqual([
			[
				{
					json: {
						tousername: 'ww123',
						fromusername: 'zhangsan',
						createtime: 1348831860,
						msgtype: 'text',
						content: '你好',
						msgid: '7225616052734251018',
						agentid: 1000002,
					},
				},
			],
		]);
	});

	it('POST 伪造签名：签名不是对 Encrypt 计算的结果时 403 拒绝，不触发工作流', async () => {
		const encrypt = wechatWeComEncrypt(TEXT_XML, CORP_ID);
		const forged = wechatWeComSign(TOKEN, TIMESTAMP, NONCE, '');
		const { call, response } = run(postRequest(encrypt, { signature: forged }));
		expectRejected(await call(), response);
	});

	it('先验签后解密：伪造签名且 EncodingAESKey 无效时返回 403，不抛密钥错误', async () => {
		const encrypt = wechatWeComEncrypt(TEXT_XML, CORP_ID);
		const { call, response } = run(
			postRequest(encrypt, { signature: 'forged-signature', parameters: { aesKey: 'short' } }),
		);
		const result = await call();
		expectRejected(result, response);
	});

	it.each(['msg_signature', 'timestamp', 'nonce'])(
		'缺少参数 %s：403 拒绝，不触发工作流',
		async (missing) => {
			const request = postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID));
			delete (request.query as IDataObject)[missing];
			const { call, response } = run(request);
			expectRejected(await call(), response);
		},
	);

	it('缺少参数：请求体没有 Encrypt 时 403 拒绝', async () => {
		const { call, response } = run({
			method: 'POST',
			query: { msg_signature: 'x', timestamp: TIMESTAMP, nonce: NONCE },
			body: { xml: { tousername: CORP_ID } },
		});
		expectRejected(await call(), response);
	});

	it('EncodingAESKey 不是 43 个字符：报错说明密钥无效，不触发工作流', async () => {
		const request = postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID), {
			parameters: { aesKey: AES_KEY.slice(0, 40) },
		});
		const { call, response } = run(request);
		await expect(call()).rejects.toThrow(NodeOperationError);
		await expect(call()).rejects.toThrow(/「消息加解密密钥\(EncodingAESKey\)」无效/);
		expect(response.send).not.toHaveBeenCalled();
	});

	it('解密失败：EncodingAESKey 与密文不匹配时报错', async () => {
		const other = Buffer.alloc(32, 1).toString('base64').replace(/=$/, '');
		const request = postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID), {
			parameters: { aesKey: other },
		});
		const { call } = run(request);
		await expect(call()).rejects.toThrow(/回调解密失败/);
	});
});

describe('Wechat WeCom Trigger 接收方校验', () => {
	const withCredential = (corpid: string) => ({ wechatWeComApi: { corpid, corpsecret: 's' } });

	it('receiveid 一致：选择了凭证且 corpid 相同时正常触发', async () => {
		const fake = createFakeWebhookContext({
			...postRequest(wechatWeComEncrypt(TEXT_XML, 'ww123')),
			parameters: baseParameters,
			credentials: withCredential('ww123'),
		});
		const result = await trigger.webhook.call(fake.ctx);
		expect(fake.getCredentials).toHaveBeenCalledWith('wechatWeComApi');
		expect(result.workflowData?.[0]).toHaveLength(1);
	});

	it('receiveid 不一致：选择了 corpid 为 ww123 的凭证、明文 receiveid 为 ww456 时 403 拒绝', async () => {
		const fake = createFakeWebhookContext({
			...postRequest(wechatWeComEncrypt(TEXT_XML, 'ww456')),
			parameters: baseParameters,
			credentials: withCredential('ww123'),
		});
		expectRejected(await trigger.webhook.call(fake.ctx), fake.response);
	});

	it('receiveid 不一致：GET 验证同样拒绝', async () => {
		const fake = createFakeWebhookContext({
			...getRequest(wechatWeComEncrypt('echo', 'ww456')),
			parameters: baseParameters,
			credentials: withCredential('ww123'),
		});
		expectRejected(await trigger.webhook.call(fake.ctx), fake.response);
	});

	it('未配置凭证：跳过校验，不调用 getCredentials', async () => {
		const fake = createFakeWebhookContext({
			...postRequest(wechatWeComEncrypt(TEXT_XML, 'ww456')),
			parameters: baseParameters,
		});
		const result = await trigger.webhook.call(fake.ctx);
		expect(fake.getCredentials).not.toHaveBeenCalled();
		expect(result.workflowData?.[0]).toHaveLength(1);
	});
});

describe('Wechat WeCom Trigger 响应方式', () => {
	it("立即返回：调用 send('') 并返回 noWebhookResponse 与 workflowData", async () => {
		const { call, response } = run(postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID)));
		const result = await call();
		expect(response.status).toHaveBeenCalledWith(200);
		expect(response.send).toHaveBeenCalledWith('');
		expect(result.noWebhookResponse).toBe(true);
		expect(result.workflowData?.[0][0].json.content).toBe('你好');
	});

	it('被动回复：不调用 send，只返回 workflowData', async () => {
		const request = postRequest(wechatWeComEncrypt(TEXT_XML, CORP_ID), {
			parameters: { responseMode: 'passive' },
		});
		const { call, response } = run(request);
		const result = await call();
		expect(response.send).not.toHaveBeenCalled();
		expect(response.end).not.toHaveBeenCalled();
		expect(response.status).not.toHaveBeenCalled();
		expect(Object.keys(result)).toEqual(['workflowData']);
		expect(result.workflowData?.[0][0].json.msgtype).toBe('text');
	});
});

describe('Wechat WeCom Trigger 激活时校验配置', () => {
	const hookContext = (parameters: IDataObject) =>
		({
			getNode: () => ({ name: 'Wechat WeCom Trigger', type: 'wechatWeComTrigger' }),
			getNodeParameter: (name: string) => parameters[name],
		}) as unknown as IHookFunctions;
	const methods = new WechatWeComTrigger().webhookMethods.default;

	it('只为 POST 的 default webhook 挂载校验，checkExists 恒为 false 以确保每次激活都执行 create', async () => {
		expect(Object.keys(new WechatWeComTrigger().webhookMethods)).toEqual(['default']);
		await expect(methods.checkExists.call(hookContext({}))).resolves.toBe(false);
		await expect(methods.delete.call(hookContext({}))).resolves.toBe(true);
	});

	it('Token 与 EncodingAESKey 合规时激活成功', async () => {
		await expect(
			methods.create.call(hookContext({ token: 'QDG6eK', aesKey: AES_KEY })),
		).resolves.toBe(true);
	});

	it.each([
		[
			'EncodingAESKey 只有 42 个字符',
			{ token: 'QDG6eK', aesKey: AES_KEY.slice(0, 42) },
			/应为 43 个字符，实际为 42 个字符/,
		],
		[
			'EncodingAESKey 含非法字符',
			{ token: 'QDG6eK', aesKey: `${AES_KEY.slice(0, 42)}-` },
			/只能包含字母、数字/,
		],
		['Token 为空', { token: '', aesKey: AES_KEY }, /「令牌\(Token\)」不能为空/],
		[
			'Token 带首尾空格',
			{ token: ' QDG6eK ', aesKey: AES_KEY },
			/「令牌\(Token\)」不能包含空格或换行/,
		],
	])('%s 时激活失败并说明原因', async (_, parameters, reason) => {
		const error = await methods.create.call(hookContext(parameters)).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toMatch(/^Wechat WeCom Trigger 配置无效：/);
		expect(error.message).toMatch(reason);
		expect(error.description).toContain('重新复制 Token 与 EncodingAESKey');
	});

	it('validateCallbackConfig 全部合规时返回 undefined', () => {
		expect(validateCallbackConfig('QDG6eK', AES_KEY)).toBeUndefined();
	});
});
