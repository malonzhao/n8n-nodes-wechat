import { IHttpRequestHelper, IHttpRequestOptions } from 'n8n-workflow';
import { WechatOfficialAccountApi } from '../../credentials/WechatOfficialAccountApi.credentials';

const visible = (props: { type: string; name: string }[]) =>
	props.filter((p) => p.type !== 'hidden').map((p) => p.name);

describe('Wechat OfficialAccount API 凭证', () => {
	const cred = new WechatOfficialAccountApi();

	it('表单展示 appid、secret，均必填，secret 为密码框，sessionToken 可过期', () => {
		expect(visible(cred.properties)).toEqual(['appid', 'secret']);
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
			`获取 access_token 失败：errcode=40164，errmsg=${errmsg}；调用来源 IP 不在白名单中：请在公众号后台的 IP 白名单中加入 n8n 服务器的出口 IP，保存后重试`,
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
			'凭证测试失败：errcode=40164；调用来源 IP 不在白名单中：请在公众号后台的 IP 白名单中加入 n8n 服务器的出口 IP，保存后重试',
		);
	});

	it('以 qs.access_token 注入 sessionToken', () => {
		expect(cred.authenticate.properties.qs).toEqual({
			access_token: '={{$credentials.sessionToken}}',
		});
	});
});
