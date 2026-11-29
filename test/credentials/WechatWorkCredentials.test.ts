import { IHttpRequestHelper } from 'n8n-workflow';
import { WechatWorkApi } from '../../credentials/WechatWorkApi.credentials';
import { WechatWorkWebhookApi } from '../../credentials/WechatWorkWebhookApi.credentials';

const visible = (props: { type: string; name: string }[]) =>
	props.filter((p) => p.type !== 'hidden').map((p) => p.name);

describe('Wechat Work API 凭证', () => {
	const cred = new WechatWorkApi();

	it('表单展示 corpid、corpsecret、agentid，corpsecret 为密码框，agentid 可留空', () => {
		expect(visible(cred.properties)).toEqual(['corpid', 'corpsecret', 'agentid']);
		const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));
		expect(byName.corpid.required).toBe(true);
		expect(byName.corpsecret.required).toBe(true);
		expect(byName.corpsecret.typeOptions?.password).toBe(true);
		expect(byName.agentid.required).toBeFalsy();
		expect(byName.sessionToken.typeOptions?.expirable).toBe(true);
		expect(cred.documentationUrl).toContain('developer.work.weixin.qq.com');
		expect(JSON.stringify(cred.properties)).not.toMatch(/开发者ID|开发者密码/);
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
		expect((rule.properties as { message: string }).message).toMatch(/60020.*可信 IP/);
	});

	it('以 qs.access_token 注入 sessionToken', () => {
		expect(cred.authenticate.properties.qs).toEqual({
			access_token: '={{$credentials.sessionToken}}',
		});
	});
});

describe('Wechat Work Webhook API 凭证', () => {
	const cred = new WechatWorkWebhookApi();

	it('只有 key 一个字段，以密码框显示', () => {
		expect(cred.displayName).toBe('Wechat Work Webhook API');
		expect(cred.name).toBe('wechatWorkWebhookApi');
		expect(cred.properties.map((p) => p.name)).toEqual(['key']);
		expect(cred.properties[0].typeOptions?.password).toBe(true);
		expect(cred.properties[0].required).toBe(true);
	});

	it('generic 鉴权把 key 注入 qs，且没有 preAuthentication', () => {
		expect(cred.authenticate).toEqual({
			type: 'generic',
			properties: { qs: { key: '={{$credentials.key}}' } },
		});
		expect((cred as unknown as Record<string, unknown>).preAuthentication).toBeUndefined();
	});
});
