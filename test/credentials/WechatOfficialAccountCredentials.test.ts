import { IHttpRequestHelper, IHttpRequestOptions, JsonObject, NodeApiError } from 'n8n-workflow';
import { WechatOfficialAccountApi } from '../../credentials/WechatOfficialAccountApi.credentials';
import { PROXY_HINT } from '../../utils/CredentialProxy';

/** 包装凭证报错时使用的节点。 */
const proxyNode = {
	id: 'node-id',
	name: 'Node',
	type: 'n8n-nodes-wechat.wechatOfficialAccount',
	typeVersion: 1,
	position: [0, 0] as [number, number],
	parameters: {},
};

const visible = (props: { type: string; name: string }[]) =>
	props.filter((p) => p.type !== 'hidden').map((p) => p.name);

describe('Wechat OfficialAccount API 凭证', () => {
	const cred = new WechatOfficialAccountApi();

	it('表单展示 appid、secret，均必填，secret 为密码框，sessionToken 可过期', () => {
		expect(visible(cred.properties)).toEqual([
			'appid',
			'secret',
			'proxyEnabled',
			'proxyUrl',
			'proxyUsername',
			'proxyPassword',
		]);
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.appid.required).toBe(true);
		expect(byName.secret.required).toBe(true);
		expect(byName.secret.typeOptions?.password).toBe(true);
		expect(byName.sessionToken.type).toBe('hidden');
		expect(byName.sessionToken.typeOptions?.expirable).toBe(true);
	});

	it('可见字段显示名带接口字段名，说明写在 hint 中并给出获取入口', () => {
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.appid.displayName).toBe('开发者ID(appid)');
		expect(byName.secret.displayName).toBe('开发者密码(secret)');
		for (const name of ['appid', 'secret']) {
			expect(byName[name].description).toBeUndefined();
			expect(byName[name].hint).toContain('微信开发者平台「我的业务」');
		}
		expect(byName.secret.hint).toContain('开发密钥');
	});

	it('preAuthentication 以 JSON 调用 stable_token，不带 force_refresh，qs 中没有 secret', async () => {
		const httpRequest = jest.fn().mockResolvedValue({ access_token: 'T', expires_in: 7200 });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		await cred.preAuthentication.call(helper, {
			baseURL: 'https://api.weixin.qq.com',
			appid: 'wx1',
			secret: 's1',
		});
		expect(httpRequest).toHaveBeenCalledTimes(1);
		const [options] = httpRequest.mock.calls[0] as [IHttpRequestOptions];
		expect(options).toMatchObject({
			method: 'POST',
			baseURL: 'https://api.weixin.qq.com',
			url: '/cgi-bin/stable_token',
			json: true,
		});
		expect(options.body).toEqual({ grant_type: 'client_credential', appid: 'wx1', secret: 's1' });
		expect(options.body).not.toHaveProperty('force_refresh');
		expect(options.qs ?? {}).not.toHaveProperty('secret');
	});

	it('preAuthentication 成功时返回 sessionToken 与 expiresAt', async () => {
		const httpRequest = jest.fn().mockResolvedValue({ access_token: 'T', expires_in: 7200 });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		const before = Date.now();
		const res = await cred.preAuthentication.call(helper, {
			baseURL: 'https://api.weixin.qq.com',
			appid: 'wx1',
			secret: 's1',
		});
		const after = Date.now();
		expect(res.sessionToken).toBe('T');
		expect(res.expiresAt).toBeGreaterThanOrEqual(before + 7200 * 1000);
		expect(res.expiresAt).toBeLessThanOrEqual(after + 7200 * 1000);
	});

	it('stable_token 返回 errcode 不为 0 时报错，信息包含 errcode 与 errmsg', async () => {
		const httpRequest = jest
			.fn()
			.mockResolvedValue({ errcode: 40125, errmsg: 'invalid appsecret' });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		await expect(
			cred.preAuthentication.call(helper, {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 'bad',
			}),
		).rejects.toThrow('获取 access_token 失败：errcode=40125，errmsg=invalid appsecret');
	});

	it('stable_token 返回 40164 时报错信息附带 IP 白名单提示，文案与业务接口的提示统一', async () => {
		const errmsg = 'invalid ip 1.2.3.4 ipv6 ::ffff:1.2.3.4, not in whitelist';
		const httpRequest = jest.fn().mockResolvedValue({ errcode: 40164, errmsg });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		const error = await cred.preAuthentication
			.call(helper, {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 's1',
			})
			.catch((e: Error) => e);
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toBe(
			`获取 access_token 失败：errcode=40164，errmsg=${errmsg}；调用来源 IP 不在白名单中：请在公众号后台的 IP 白名单中加入出口 IP，未启用代理时为 n8n 服务器的出口 IP，启用代理时为代理服务器的出口 IP，保存后重试`,
		);
	});

	it.each([
		[40013, 'invalid appid', '开发者ID(appid)', '「基础信息」'],
		[40125, 'invalid appsecret', '开发者密码(secret)', '「基础信息 - 开发密钥」'],
	])(
		'stable_token 返回 %d（%s）时报错信息附带核对凭证字段的提示',
		async (errcode, errmsg, field, source) => {
			const httpRequest = jest.fn().mockResolvedValue({ errcode, errmsg });
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, {
					baseURL: 'https://api.weixin.qq.com',
					appid: 'wx1',
					secret: 'bad',
				})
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

	it('stable_token 返回没有登记提示的 errcode 时只包含 errcode 与 errmsg', async () => {
		const httpRequest = jest.fn().mockResolvedValue({ errcode: -1, errmsg: 'system error' });
		const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
		const error = await cred.preAuthentication
			.call(helper, {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 's1',
			})
			.catch((e: Error) => e);
		expect((error as Error).message).toBe(
			'获取 access_token 失败：errcode=-1，errmsg=system error',
		);
	});

	it('凭证自带声明式 test：以换取的 access_token 调用 get_api_domain_ip', () => {
		expect(cred.test.request).toEqual({
			url: '={{$credentials.baseURL}}/cgi-bin/get_api_domain_ip',
		});
	});

	it('测试接口返回 40164 时判为失败并提示把出口 IP 加入 IP 白名单', () => {
		expect(cred.test.rules).toEqual([
			{
				type: 'responseSuccessBody',
				properties: expect.objectContaining({ key: 'errcode', value: 40164 }),
			},
		]);
		const [rule] = cred.test.rules ?? [];
		expect((rule.properties as { message: string }).message).toBe(
			'凭证测试失败：errcode=40164；调用来源 IP 不在白名单中：请在公众号后台的 IP 白名单中加入出口 IP，未启用代理时为 n8n 服务器的出口 IP，启用代理时为代理服务器的出口 IP，保存后重试',
		);
	});

	it('代理字段排在可见字段之后、隐藏字段之前，启用代理默认关闭，另外三个字段受开关控制', () => {
		expect(cred.properties.map((p) => p.name)).toEqual([
			'baseURL',
			'appid',
			'secret',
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
		expect(byName.proxyEnabled.hint).toContain('公众号的 IP 白名单');
		for (const name of ['proxyUrl', 'proxyUsername', 'proxyPassword']) {
			expect(byName[name].displayOptions).toEqual({ show: { proxyEnabled: [true] } });
		}
		expect(byName.proxyUrl.required).toBe(true);
		expect(byName.proxyPassword.typeOptions?.password).toBe(true);
	});

	describe('authenticate', () => {
		const requestOptions: IHttpRequestOptions = {
			method: 'POST',
			url: '/cgi-bin/menu/create',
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
				url: '/cgi-bin/menu/create',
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
				{ sessionToken: 'T', proxyEnabled: true, proxyUrl: 'https://proxy.example.com:8443' },
				requestOptions,
			);
			expect(result).toEqual({
				...requestOptions,
				qs: { debug: 1, access_token: 'T' },
				proxy: { host: 'proxy.example.com', port: 8443, protocol: 'https' },
			});
		});

		it('代理地址非法时抛错', async () => {
			await expect(
				cred.authenticate(
					{
						sessionToken: 'T',
						proxyEnabled: true,
						proxyUrl: 'http://user:pass@203.0.113.10:3128',
					},
					requestOptions,
				),
			).rejects.toThrow(
				'「代理地址」中不能包含用户名或密码：请分别填写到「代理用户名」与「代理密码」',
			);
		});
	});

	describe('preAuthentication 与代理', () => {
		const base = { baseURL: 'https://api.weixin.qq.com', appid: 'wx1', secret: 's1' };
		const ok = () => jest.fn().mockResolvedValue({ access_token: 'T', expires_in: 7200 });
		const expected = {
			method: 'POST',
			baseURL: 'https://api.weixin.qq.com',
			url: '/cgi-bin/stable_token',
			body: { grant_type: 'client_credential', appid: 'wx1', secret: 's1' },
			json: true,
		};

		it('未启用代理时请求选项与改动前一致，没有 proxy 键', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			await cred.preAuthentication.call(helper, {
				...base,
				proxyEnabled: false,
				proxyUrl: 'http://203.0.113.10:3128',
			});
			expect(httpRequest.mock.calls[0][0]).toEqual(expected);
		});

		it('启用代理时 stable_token 请求带 proxy，仍不带 force_refresh，qs 中没有 secret', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			await cred.preAuthentication.call(helper, {
				...base,
				proxyEnabled: true,
				proxyUrl: 'http://203.0.113.10:3128',
				proxyUsername: 'u',
				proxyPassword: 'p',
			});
			const [options] = httpRequest.mock.calls[0] as [IHttpRequestOptions];
			expect(options).toEqual({
				...expected,
				proxy: {
					host: '203.0.113.10',
					port: 3128,
					protocol: 'http',
					auth: { username: 'u', password: 'p' },
				},
			});
			expect(options.body).not.toHaveProperty('force_refresh');
			expect(options.qs ?? {}).not.toHaveProperty('secret');
		});

		it('代理地址非法时原样抛出校验错误，不加前缀，也不发出请求', async () => {
			const httpRequest = ok();
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'socks5://203.0.113.10:1080' })
				.catch((e: Error) => e);
			expect((error as Error).message).toBe(
				'「代理地址」只支持 http:// 或 https:// 开头的地址，不支持 socks5:// 代理',
			);
			expect(httpRequest).not.toHaveBeenCalled();
		});

		it('启用代理且请求抛出网络错误时，以「获取 access_token 失败」开头，写明代理地址与中文原因，不含错误码原文', async () => {
			const original = Object.assign(new Error('connect ETIMEDOUT 127.0.0.1:3128'), {
				code: 'ETIMEDOUT',
			});
			const httpRequest = jest.fn().mockRejectedValue(original);
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'http://127.0.0.1:3128' })
				.catch((e: Error) => e);
			const { message, description } = error as Error & { description?: string };
			expect(message).toBe(
				`获取 access_token 失败：经代理服务器 127.0.0.1:3128 请求失败（连接超时）；${PROXY_HINT}`,
			);
			expect(message).not.toContain('ETIMEDOUT');
			expect(description).toBe('connect ETIMEDOUT 127.0.0.1:3128');
			const wrapped = new NodeApiError(proxyNode, error as unknown as JsonObject);
			expect(wrapped.message).toBe(message);
			expect(wrapped.description).toBe('connect ETIMEDOUT 127.0.0.1:3128');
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
			const original = new Error('socket hang up');
			const httpRequest = jest.fn().mockRejectedValue(original);
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication.call(helper, base).catch((e: Error) => e);
			expect(error).toBe(original);
		});

		it('启用代理且 stable_token 返回 errcode 不为 0 时不带代理提示', async () => {
			const httpRequest = jest
				.fn()
				.mockResolvedValue({ errcode: 40125, errmsg: 'invalid appsecret' });
			const helper = { helpers: { httpRequest } } as unknown as IHttpRequestHelper;
			const error = await cred.preAuthentication
				.call(helper, { ...base, proxyEnabled: true, proxyUrl: 'http://203.0.113.10:3128' })
				.catch((e: Error) => e);
			expect((error as Error).message).toMatch(
				/^获取 access_token 失败：errcode=40125，errmsg=invalid appsecret；/,
			);
			expect((error as Error).message).not.toContain(PROXY_HINT);
			expect((error as Error).message).not.toContain('代理');
		});
	});
});
