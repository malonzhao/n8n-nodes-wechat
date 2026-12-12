import { IHttpRequestHelper, IHttpRequestOptions, JsonObject, NodeApiError } from 'n8n-workflow';
import { WechatWeComApi } from '../../credentials/WechatWeComApi.credentials';
import { PROXY_HINT } from '../../utils/CredentialProxy';
import {
	normalizeMessagePushKey,
	WechatWeComMessagePushApi,
} from '../../credentials/WechatWeComMessagePushApi.credentials';

/** 包装凭证报错时使用的节点。 */
const proxyNode = {
	id: 'node-id',
	name: 'Node',
	type: 'n8n-nodes-wechat.wechatWeCom',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};

const visible = (props: { type: string; name: string }[]) =>
	props.filter((p) => p.type !== 'hidden').map((p) => p.name);

describe('Wechat WeCom API 凭证', () => {
	const cred = new WechatWeComApi();

	it('显示名为 Wechat WeCom API，name 为 wechatWeComApi', () => {
		expect(cred.displayName).toBe('Wechat WeCom API');
		expect(cred.name).toBe('wechatWeComApi');
	});

	it('表单展示 corpid、corpsecret、agentid，corpsecret 为密码框，agentid 可留空', () => {
		expect(visible(cred.properties)).toEqual([
			'corpid',
			'corpsecret',
			'agentid',
			'proxyEnabled',
			'proxyUrl',
			'proxyUsername',
			'proxyPassword',
		]);
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.corpid.required).toBe(true);
		expect(byName.corpsecret.required).toBe(true);
		expect(byName.corpsecret.typeOptions?.password).toBe(true);
		expect(byName.agentid.required).toBeFalsy();
		expect(byName.sessionToken.typeOptions?.expirable).toBe(true);
		expect(cred.documentationUrl).toContain('developer.work.weixin.qq.com');
		expect(JSON.stringify(cred.properties)).not.toMatch(/开发者ID|开发者密码/);
	});

	it('可见字段显示名带接口字段名，说明写在 hint 中并给出查看入口', () => {
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.corpid.displayName).toBe('企业ID(corpid)');
		expect(byName.corpsecret.displayName).toBe('应用Secret(corpsecret)');
		expect(byName.agentid.displayName).toBe('应用ID(agentid)');
		for (const name of ['corpid', 'corpsecret', 'agentid']) {
			expect(byName[name].description).toBeUndefined();
		}
		expect(byName.corpid.hint).toContain('「我的企业 - 企业信息」');
		expect(byName.corpsecret.hint).toContain('「应用管理 - 应用 - 自建」');
		expect(byName.agentid.hint).toContain('发送应用消息时必填');
	});

	it('preAuthentication 调用 gettoken 并返回 token 与过期时间', async () => {
		const httpRequest = jest
			.fn()
			.mockResolvedValue({ errcode: 0, access_token: 'T', expires_in: 7200 });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		const before = Date.now();
		const res = await cred.preAuthentication.call(helper, {
			baseURL: 'https://qyapi.weixin.qq.com',
			corpid: 'ww1',
			corpsecret: 's1',
		});
		expect(httpRequest).toHaveBeenCalledWith(
			expect.objectContaining({
				url: '/cgi-bin/gettoken',
				qs: { corpid: 'ww1', corpsecret: 's1' },
			}),
		);
		expect(res.sessionToken).toBe('T');
		expect(res.expiresAt).toBeGreaterThanOrEqual(before + 7200 * 1000);
	});

	it('gettoken 返回 errcode 不为 0 时报错，信息包含 errcode 与 errmsg', async () => {
		const httpRequest = jest
			.fn()
			.mockResolvedValue({ errcode: 40001, errmsg: 'invalid credential' });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		await expect(
			cred.preAuthentication.call(helper, { corpid: 'ww1', corpsecret: 'bad' }),
		).rejects.toThrow(/40001.*invalid credential/);
	});

	it.each([
		[40013, 'invalid corpid', '企业ID(corpid)', '「我的企业 - 企业信息」'],
		[40001, 'invalid credential', '应用Secret(corpsecret)', '「应用管理 - 应用 - 自建」'],
	])(
		'gettoken 返回 %d（%s）时报错信息附带核对凭证字段的提示',
		async (errcode, errmsg, field, source) => {
			const httpRequest = jest.fn().mockResolvedValue({ errcode, errmsg });
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { corpid: 'ww1', corpsecret: 'bad' })
				.catch((e: Error) => e);
			expect(error).toBeInstanceOf(Error);
			const { message } = error as Error;
			expect(
				message.startsWith(`获取 access_token 失败：errcode=${errcode}，errmsg=${errmsg}；`),
			).toBe(true);
			expect(message).toContain(`凭证的「${field}」`);
			expect(message).toContain(source);
			expect(message).not.toMatch(/[。.]$/);
		},
	);

	it('gettoken 返回没有登记提示的 errcode 时只包含 errcode 与 errmsg', async () => {
		const httpRequest = jest
			.fn()
			.mockResolvedValue({ errcode: 41004, errmsg: 'corpsecret missing' });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		const error = await cred.preAuthentication
			.call(helper, { corpid: 'ww1', corpsecret: '' })
			.catch((e: Error) => e);
		expect((error as Error).message).toBe(
			'获取 access_token 失败：errcode=41004，errmsg=corpsecret missing',
		);
	});

	it('凭证自带声明式 test：以换取的 access_token 调用 get_api_domain_ip', () => {
		expect(cred.test.request).toEqual({
			url: '={{$credentials.baseURL}}/cgi-bin/get_api_domain_ip',
		});
	});

	it('测试接口返回 60020 时判为失败并提示配置可信 IP，其他 errcode 不会误判', () => {
		expect(cred.test.rules).toEqual([
			{
				type: 'responseSuccessBody',
				properties: expect.objectContaining({ key: 'errcode', value: 60020 }),
			},
		]);
		const [rule] = cred.test.rules ?? [];
		expect((rule.properties as { message: string }).message).toBe(
			'凭证测试失败：errcode=60020；请求来源 IP 不在可信 IP 列表中：需在企业微信后台为应用配置可信 IP，未启用代理时加入 n8n 服务器的出口 IP，启用代理时加入代理服务器的出口 IP',
		);
	});

	it('代理字段排在可见字段之后、隐藏字段之前，启用代理默认关闭，另外三个字段受开关控制', () => {
		expect(cred.properties.map((p) => p.name)).toEqual([
			'baseURL',
			'corpid',
			'corpsecret',
			'agentid',
			'proxyEnabled',
			'proxyUrl',
			'proxyUsername',
			'proxyPassword',
			'sessionToken',
			'expiresAt',
		]);
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.proxyEnabled.default).toBe(false);
		expect(byName.proxyEnabled.displayOptions).toBeUndefined();
		expect(byName.proxyEnabled.hint).toContain('应用的「企业可信IP」');
		for (const name of ['proxyUrl', 'proxyUsername', 'proxyPassword']) {
			expect(byName[name].displayOptions).toEqual({ show: { proxyEnabled: [true] } });
		}
		expect(byName.proxyUrl.required).toBe(true);
		expect(byName.proxyPassword.typeOptions?.password).toBe(true);
	});

	describe('authenticate', () => {
		const requestOptions: IHttpRequestOptions = {
			method: 'POST',
			url: '/cgi-bin/message/send',
			qs: { debug: 1 },
			body: { a: 1 },
		};

		it('未启用代理时只写入 qs.access_token，保留原有 qs，不修改传入对象，没有 proxy 键', async () => {
			const snapshot = JSON.parse(JSON.stringify(requestOptions));
			const result = await cred.authenticate(
				{ sessionToken: 'T', proxyUrl: 'http://203.0.113.10:3128' },
				requestOptions,
			);
			expect(result).toEqual({
				method: 'POST',
				url: '/cgi-bin/message/send',
				qs: { debug: 1, access_token: 'T' },
				body: { a: 1 },
			});
			expect(result).not.toHaveProperty('proxy');
			expect(result).not.toBe(requestOptions);
			expect(requestOptions).toEqual(snapshot);
		});

		it('原请求没有 qs 时也写入 access_token', async () => {
			const result = await cred.authenticate({ sessionToken: 'T' }, { url: '/cgi-bin/x' });
			expect(result).toEqual({ url: '/cgi-bin/x', qs: { access_token: 'T' } });
		});

		it('启用代理时附加 proxy', async () => {
			const result = await cred.authenticate(
				{
					sessionToken: 'T',
					proxyEnabled: true,
					proxyUrl: 'http://203.0.113.10:3128',
					proxyUsername: 'u',
					proxyPassword: 'p',
				},
				requestOptions,
			);
			expect(result).toEqual({
				...requestOptions,
				qs: { debug: 1, access_token: 'T' },
				proxy: {
					host: '203.0.113.10',
					port: 3128,
					protocol: 'http',
					auth: { username: 'u', password: 'p' },
				},
			});
		});

		it('代理地址非法时抛错', async () => {
			await expect(
				cred.authenticate(
					{ sessionToken: 'T', proxyEnabled: true, proxyUrl: 'socks5://203.0.113.10:1080' },
					requestOptions,
				),
			).rejects.toThrow('「代理地址」只支持 http:// 或 https:// 开头的地址，不支持 socks5:// 代理');
		});
	});

	describe('preAuthentication 与代理', () => {
		const base = { baseURL: 'https://qyapi.weixin.qq.com', corpid: 'ww1', corpsecret: 's1' };
		const ok = () =>
			jest.fn().mockResolvedValue({ errcode: 0, access_token: 'T', expires_in: 7200 });

		it('未启用代理时请求选项与改动前一致，没有 proxy 键', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			await cred.preAuthentication.call(helper, {
				...base,
				proxyEnabled: false,
				proxyUrl: 'http://203.0.113.10:3128',
			});
			expect(httpRequest.mock.calls[0][0]).toEqual({
				method: 'GET',
				baseURL: 'https://qyapi.weixin.qq.com',
				url: '/cgi-bin/gettoken',
				qs: { corpid: 'ww1', corpsecret: 's1' },
			});
		});

		it('启用代理时 gettoken 请求带 proxy', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			await cred.preAuthentication.call(helper, {
				...base,
				proxyEnabled: true,
				proxyUrl: 'https://proxy.example.com',
			});
			expect(httpRequest.mock.calls[0][0]).toEqual({
				method: 'GET',
				baseURL: 'https://qyapi.weixin.qq.com',
				url: '/cgi-bin/gettoken',
				qs: { corpid: 'ww1', corpsecret: 's1' },
				proxy: { host: 'proxy.example.com', port: 443, protocol: 'https' },
			});
		});

		it('代理地址非法时原样抛出校验错误，不加前缀，也不发出请求', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: '' })
				.catch((e: Error) => e);
			expect((error as Error).message).toBe(
				'启用代理后「代理地址」必填：请填写代理服务器地址，如 http://203.0.113.10:3128，或关闭「启用代理」',
			);
			expect(httpRequest).not.toHaveBeenCalled();
		});

		it('启用代理且请求抛出网络错误时，以「获取 access_token 失败」开头，写明代理地址与中文原因，不含错误码原文', async () => {
			const original = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3128'), {
				code: 'ECONNREFUSED',
			});
			const httpRequest = jest.fn().mockRejectedValue(original);
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'http://127.0.0.1:3128' })
				.catch((e: Error) => e);
			const { message, description } = error as Error & { description?: string };
			expect(message).toBe(
				`获取 access_token 失败：经代理服务器 127.0.0.1:3128 请求失败（连接被拒绝）；${PROXY_HINT}`,
			);
			expect(message).not.toContain('ECONNREFUSED');
			expect(description).toBe('connect ECONNREFUSED 127.0.0.1:3128');
			const wrapped = new NodeApiError(proxyNode, error as unknown as JsonObject);
			expect(wrapped.message).toBe(message);
			expect(wrapped.description).toBe('connect ECONNREFUSED 127.0.0.1:3128');
		});

		it('启用代理且代理返回 407 时保留原始错误信息', async () => {
			const httpRequest = jest
				.fn()
				.mockRejectedValue(new Error('Request failed with status code 407'));
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'http://127.0.0.1:3128' })
				.catch((e: Error) => e);
			expect((error as Error).message).toBe(
				`获取 access_token 失败：Request failed with status code 407；${PROXY_HINT}`,
			);
			const wrapped = new NodeApiError(proxyNode, error as unknown as JsonObject);
			expect(wrapped.message).toBe((error as Error).message);
		});

		it('未启用代理时请求抛出的错误原样抛出', async () => {
			const original = new Error('connect ECONNREFUSED');
			const httpRequest = jest.fn().mockRejectedValue(original);
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication.call(helper, base).catch((e: Error) => e);
			expect(error).toBe(original);
		});

		it('启用代理且 gettoken 返回 errcode 不为 0 时不带代理提示', async () => {
			const httpRequest = jest
				.fn()
				.mockResolvedValue({ errcode: 41004, errmsg: 'corpsecret missing' });
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'http://203.0.113.10:3128' })
				.catch((e: Error) => e);
			expect((error as Error).message).toBe(
				'获取 access_token 失败：errcode=41004，errmsg=corpsecret missing',
			);
		});
	});
});

describe('Wechat WeCom Message Push API 凭证', () => {
	const cred = new WechatWeComMessagePushApi();
	const key = '693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa';

	it('只有 key 一个字段，以密码框显示，说明写明获取入口、36 位格式与智能机器人区别', () => {
		expect(cred.displayName).toBe('Wechat WeCom Message Push API');
		expect(cred.name).toBe('wechatWeComMessagePushApi');
		expect(cred.documentationUrl).toContain('99110');
		expect(cred.properties.map((p) => p.name)).toEqual(['key']);
		const [prop] = cred.properties;
		expect(prop.displayName).toBe('消息推送Key(key)');
		expect(prop.typeOptions?.password).toBe(true);
		expect(prop.required).toBe(true);
		expect(prop.description).toBeUndefined();
		expect(prop.hint).toContain('右上角「···」→「消息推送」');
		expect(prop.hint).toContain('Webhook 地址');
		expect(prop.hint).toContain('「消息推送」');
		expect(prop.hint).toContain('36 位');
		expect(prop.hint).toContain('完整地址');
		expect(prop.hint).toContain('不是智能机器人的 BotID 或 Secret');
		expect(JSON.stringify(cred.properties)).not.toContain('群机器人');
	});

	it.each([
		['纯 key', key, key],
		['完整 Webhook 地址', `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${key}`, key],
		[
			'地址后还有其他参数',
			`https://qyapi.weixin.qq.com/cgi-bin/webhook/send?debug=1&key=${key}&type=text#top`,
			key,
		],
		['首尾空白与换行', `  \n${key}\t\n `, key],
		['参数名以 key 结尾的其他参数', `https://example.com/send?appkey=wrong&key=${key}`, key],
		['带引号的完整地址', `"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${key}"`, key],
		['带引号的纯 key', `'${key}'`, key],
		[
			'整行 curl 命令',
			`curl 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${key}' -H 'Content-Type: application/json'`,
			key,
		],
		[
			'HTML 转义过的地址',
			`https://qyapi.weixin.qq.com/cgi-bin/webhook/send?debug=1&amp;key=${key}`,
			key,
		],
		[
			'key= 后为空的地址',
			'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=',
			'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=',
		],
	])('normalizeMessagePushKey 处理%s', (_, input, expected) => {
		expect(normalizeMessagePushKey(input)).toBe(expected);
	});

	it('normalizeMessagePushKey 对空值返回空字符串', () => {
		expect(normalizeMessagePushKey(undefined)).toBe('');
	});

	it('authenticate 把提取出的 key 写入 qs，保留原有 qs 且不修改传入对象', async () => {
		const requestOptions: IHttpRequestOptions = {
			method: 'POST',
			url: '/cgi-bin/webhook/upload_media',
			qs: { type: 'file' },
		};
		const snapshot = JSON.parse(JSON.stringify(requestOptions));
		const result = await cred.authenticate(
			{ key: ` https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${key}\n` },
			requestOptions,
		);
		expect(result).toEqual({
			method: 'POST',
			url: '/cgi-bin/webhook/upload_media',
			qs: { type: 'file', key },
		});
		expect(result).not.toBe(requestOptions);
		expect(requestOptions).toEqual(snapshot);
	});

	it('authenticate 在原请求没有 qs 时也写入 key', async () => {
		const result = await cred.authenticate({ key }, { url: '/cgi-bin/webhook/send' });
		expect(result.qs).toEqual({ key });
	});

	it('没有 preAuthentication', () => {
		expect((cred as unknown as Record<string, unknown>).preAuthentication).toBeUndefined();
	});

	it('凭证自带声明式 test：以空内容的文本消息调用发送接口', () => {
		expect(cred.test.request).toEqual({
			method: 'POST',
			url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send',
			body: { msgtype: 'text', text: {} },
		});
	});

	it('测试接口返回 93000 时判为失败并提示 key 来源，不覆盖其他 errcode', () => {
		expect(cred.test.rules).toEqual([
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'errcode',
					value: 93000,
					message:
						'凭证测试失败：errcode=93000，key 无效。请在「消息推送Key(key)」中填写内部群聊「消息推送」Webhook 地址中 key= 后面的 36 位字符，不要填写智能机器人的 BotID 或 Secret',
				},
			},
		]);
	});
});
