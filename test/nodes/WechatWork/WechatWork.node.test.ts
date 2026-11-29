import { ICredentialTestFunctions, ICredentialsDecrypted, INodeProperties } from 'n8n-workflow';
import { WechatWork } from '../../../nodes/WechatWork/WechatWork.node';
import { testWechatWorkApiCredential } from '../../../nodes/WechatWork/GenericFunctions';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWork();
const description = node.description;
const resourceProp = description.properties.find((p) => p.name === 'resource') as INodeProperties;

const credentialsFor = (resource: string) =>
	(description.credentials ?? [])
		.filter((c) => (c.displayOptions?.show?.resource as string[]).includes(resource))
		.map((c) => c.name);

describe('Wechat Work 节点描述', () => {
	it('资源下拉包含 webhook、message、media、customer 与 response', () => {
		expect((resourceProp.options as { value: string; name: string }[]).map((o) => o.value)).toEqual(
			['webhook', 'message', 'media', 'customer', 'response'],
		);
		const names = Object.fromEntries(
			(resourceProp.options as { value: string; name: string }[]).map((o) => [o.value, o.name]),
		);
		expect(names.message).toBe('应用消息');
		expect(names.media).toBe('素材管理');
	});

	it('按资源切换凭证：webhook 用群机器人凭证，message/media/customer 用 API 凭证，response 不需要凭证', () => {
		expect(credentialsFor('webhook')).toEqual(['wechatWorkWebhookApi']);
		expect(credentialsFor('message')).toEqual(['wechatWorkApi']);
		expect(credentialsFor('media')).toEqual(['wechatWorkApi']);
		expect(credentialsFor('customer')).toEqual(['wechatWorkApi']);
		expect(credentialsFor('response')).toEqual([]);
	});

	it.each((resourceProp.options as { value: string }[]).map((o) => o.value))(
		'%s 资源的操作默认值在该资源的操作选项中',
		(resource) => {
			const operations = description.properties.filter(
				(p) =>
					p.name === 'operation' &&
					(p.displayOptions?.show?.resource as string[])?.includes(resource),
			);
			expect(operations).toHaveLength(1);
			const values = (operations[0].options as { value: string }[]).map((o) => o.value);
			expect(values).toContain(operations[0].default);
		},
	);

	it('群机器人操作已迁到 webhook 资源', () => {
		const operation = description.properties.find(
			(p) =>
				p.name === 'operation' &&
				(p.displayOptions?.show?.resource as string[])?.includes('webhook'),
		);
		expect((operation?.options as { value: string }[]).map((o) => o.value)).toEqual([
			'sendBotMessage',
		]);
	});

	it.each([
		['message', ['sendAppMessage', 'recallAppMessage']],
		['media', ['uploadTempMedia', 'uploadImage', 'getTempMedia']],
	])('%s 资源的操作下拉为 %j', (resource, values) => {
		const operation = description.properties.find(
			(p) =>
				p.name === 'operation' &&
				(p.displayOptions?.show?.resource as string[])?.includes(resource),
		);
		expect((operation?.options as { value: string }[]).map((o) => o.value)).toEqual(values);
	});
});

describe('Wechat Work 节点执行', () => {
	it('execute 分发到执行器：customer.getGroupChatList 不带群主筛选时请求体没有 owner_filter', async () => {
		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: {
				resource: 'customer',
				operation: 'getGroupChatList',
				status_filter: 0,
				owner_userid_list: '',
				returnAll: false,
				cursor: '',
				limit: 50,
			},
			credentials: {
				wechatWorkApi: {
					baseURL: 'https://qyapi.weixin.qq.com',
					corpid: 'ww1',
					corpsecret: 's1',
					sessionToken: 'T',
					expiresAt: Date.now() + 3600 * 1000,
				},
			},
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, group_chat_list: [] }),
		);
		const [output] = await node.execute.call(ctx);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWorkApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/externalcontact/groupchat/list',
			baseURL: 'https://qyapi.weixin.qq.com',
			body: { status_filter: 0, limit: 50 },
		});
		expect(output).toEqual([
			{ json: { errcode: 0, group_chat_list: [] }, pairedItem: { item: 0 } },
		]);
	});
});

describe('群机器人 key 只来自凭证', () => {
	it('群机器人操作没有 key 节点参数，请求参数中也没有来自节点参数的 key', async () => {
		const webhookProps = description.properties.filter((p) =>
			(p.displayOptions?.show?.resource as string[])?.includes('webhook'),
		);
		expect(webhookProps.map((p) => p.name)).not.toContain('key');

		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: {
				resource: 'webhook',
				operation: 'sendBotMessage',
				key: 'LEAKED-KEY',
				msgtype: 'text',
				content: 'hi',
			},
			credentials: { wechatWorkWebhookApi: { key: 'K' } },
		});
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 0, errmsg: 'ok' });
		await node.execute.call(ctx);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWorkWebhookApi');
		expect(options.qs ?? {}).not.toHaveProperty('key');
		expect(JSON.stringify(options)).not.toContain('LEAKED-KEY');
		expect(options.body).toEqual({ msgtype: 'text', text: { content: 'hi' } });
	});
});

describe('Wechat Work API 凭证测试', () => {
	const credential = {
		id: '1',
		name: 'c',
		type: 'wechatWorkApi',
		data: { baseURL: 'https://qyapi.weixin.qq.com', corpid: 'ww1', corpsecret: 's1' },
	} as ICredentialsDecrypted;
	const build = (request: jest.Mock) =>
		({ helpers: { request } }) as unknown as ICredentialTestFunctions;

	it('节点为 wechatWorkApi 声明了 testedBy，并注册对应函数', () => {
		const api = description.credentials?.find((c) => c.name === 'wechatWorkApi');
		expect(api?.testedBy).toBe('wechatWorkApiTest');
		expect(node.methods.credentialTest.wechatWorkApiTest).toBe(testWechatWorkApiCredential);
	});

	it('gettoken 与只读接口都返回 errcode 0 时提示通过', async () => {
		const request = jest
			.fn()
			.mockResolvedValueOnce({ errcode: 0, access_token: 'T' })
			.mockResolvedValueOnce({ errcode: 0, ip_list: [] });
		const res = await testWechatWorkApiCredential.call(build(request), credential);
		expect(res.status).toBe('OK');
		expect(request.mock.calls[0][0]).toMatchObject({
			uri: 'https://qyapi.weixin.qq.com/cgi-bin/gettoken',
			qs: { corpid: 'ww1', corpsecret: 's1' },
		});
		expect(request.mock.calls[1][0]).toMatchObject({
			uri: 'https://qyapi.weixin.qq.com/cgi-bin/get_api_domain_ip',
			qs: { access_token: 'T' },
		});
	});

	it('只读接口返回 60020 时提示失败，并展示 errcode 与 errmsg', async () => {
		const request = jest
			.fn()
			.mockResolvedValueOnce({ errcode: 0, access_token: 'T' })
			.mockResolvedValueOnce({ errcode: 60020, errmsg: 'not allow to access from your ip' });
		const res = await testWechatWorkApiCredential.call(build(request), credential);
		expect(res.status).toBe('Error');
		expect(res.message).toContain('60020');
		expect(res.message).toContain('not allow to access from your ip');
	});

	it('gettoken 失败时提示失败，且不再调用只读接口', async () => {
		const request = jest
			.fn()
			.mockResolvedValueOnce({ errcode: 40001, errmsg: 'invalid credential' });
		const res = await testWechatWorkApiCredential.call(build(request), credential);
		expect(res.status).toBe('Error');
		expect(res.message).toContain('40001');
		expect(res.message).toContain('invalid credential');
		expect(request).toHaveBeenCalledTimes(1);
	});
});
