import { IHttpRequestHelper, IHttpRequestOptions } from 'n8n-workflow';
import { WeComApi } from '../../credentials/WeComApi.credentials';
import {
	normalizeMessagePushKey,
	WeComMessagePushApi,
} from '../../credentials/WeComMessagePushApi.credentials';

const visible = (props: { type: string; name: string }[]) =>
	props.filter((p) => p.type !== 'hidden').map((p) => p.name);

describe('WeCom API 凭证', () => {
	const cred = new WeComApi();

	it('显示名为 WeCom API，name 为 weComApi', () => {
		expect(cred.displayName).toBe('WeCom API');
		expect(cred.name).toBe('weComApi');
	});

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
			'凭证测试失败：errcode=60020；请求来源 IP 不在可信 IP 列表中：需在企业微信后台为应用配置可信 IP，把 n8n 服务器的出口 IP 加入其中',
		);
	});

	it('以 qs.access_token 注入 sessionToken', () => {
		expect(cred.authenticate.properties.qs).toEqual({
			access_token: '={{$credentials.sessionToken}}',
		});
	});
});

describe('WeCom Message Push API 凭证', () => {
	const cred = new WeComMessagePushApi();
	const key = '693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa';

	it('只有 key 一个字段，以密码框显示，说明写明获取入口、36 位格式与智能机器人区别', () => {
		expect(cred.displayName).toBe('WeCom Message Push API');
		expect(cred.name).toBe('weComMessagePushApi');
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
