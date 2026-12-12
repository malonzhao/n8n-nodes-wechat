import { INodeProperties } from 'n8n-workflow';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWeCom();
const description = node.description;
const resourceProp = description.properties.find((p) => p.name === 'resource') as INodeProperties;

const credentialsFor = (resource: string) =>
	(description.credentials ?? [])
		.filter((c) => (c.displayOptions?.show?.resource as string[]).includes(resource))
		.map((c) => c.name);

describe('Wechat WeCom 节点描述', () => {
	it('显示名与默认名称为 Wechat WeCom，节点 name 为 wechatWeCom，凭证 name 为 wechatWeComMessagePushApi 与 wechatWeComApi', () => {
		expect(description.displayName).toBe('Wechat WeCom');
		expect(description.defaults.name).toBe('Wechat WeCom');
		expect(description.name).toBe('wechatWeCom');
		expect((description.credentials ?? []).map((c) => c.name)).toEqual([
			'wechatWeComMessagePushApi',
			'wechatWeComApi',
		]);
	});

	it('资源下拉包含 messagePush、message、media、customer、generic 与 response', () => {
		expect(resourceProp.default).toBe('messagePush');
		expect((resourceProp.options as { value: string; name: string }[]).map((o) => o.value)).toEqual(
			['messagePush', 'message', 'media', 'customer', 'generic', 'response'],
		);
		const names = Object.fromEntries(
			(resourceProp.options as { value: string; name: string }[]).map((o) => [o.value, o.name]),
		);
		expect(names.messagePush).toBe('消息推送（原群机器人）');
		expect(names.message).toBe('应用消息');
		expect(names.media).toBe('素材管理');
		expect(names.generic).toBe('通用接口');
	});

	it('按资源切换凭证：messagePush 用消息推送凭证，message/media/customer 用 API 凭证，response 不需要凭证', () => {
		expect(credentialsFor('messagePush')).toEqual(['wechatWeComMessagePushApi']);
		expect(credentialsFor('message')).toEqual(['wechatWeComApi']);
		expect(credentialsFor('media')).toEqual(['wechatWeComApi']);
		expect(credentialsFor('customer')).toEqual(['wechatWeComApi']);
		expect(credentialsFor('generic')).toEqual(['wechatWeComApi']);
		expect(credentialsFor('response')).toEqual([]);
	});

	it('通用接口的请求方法、接口路径与查询参数只在 generic.request 下显示，JSON 请求体只在 POST 时显示', () => {
		const find = (name: string) =>
			description.properties.find(
				(p) =>
					p.name === name && (p.displayOptions?.show?.resource as string[])?.includes('generic'),
			) as INodeProperties;
		for (const name of ['method', 'path', 'queryParameters', 'jsonBody']) {
			expect(find(name).displayOptions?.show).toMatchObject({
				resource: ['generic'],
				operation: ['request'],
			});
		}
		expect(find('method').default).toBe('GET');
		expect((find('method').options as { value: string }[]).map((o) => o.value)).toEqual([
			'GET',
			'POST',
		]);
		expect(find('path').required).toBe(true);
		expect(find('method').displayOptions?.show?.method).toBeUndefined();
		expect(find('path').displayOptions?.show?.method).toBeUndefined();
		expect(find('queryParameters').displayOptions?.show?.method).toBeUndefined();
		expect(find('jsonBody').displayOptions?.show).toEqual({
			resource: ['generic'],
			operation: ['request'],
			method: ['POST'],
		});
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

	it('消息推送资源只有「推送群消息」一个操作', () => {
		const operation = description.properties.find(
			(p) =>
				p.name === 'operation' &&
				(p.displayOptions?.show?.resource as string[])?.includes('messagePush'),
		);
		expect(operation?.default).toBe('sendMessage');
		expect(operation?.options).toEqual([
			{
				name: '推送群消息',
				value: 'sendMessage',
				action: '推送群消息',
				description: '通过内部群聊中的「消息推送」向该群发送消息，每个消息推送每分钟最多发送 20 条',
			},
		]);
	});

	it.each([
		['message', ['sendAppMessage', 'recallAppMessage']],
		['media', ['uploadTempMedia', 'uploadImage', 'getTempMedia']],
		['generic', ['request']],
	])('%s 资源的操作下拉为 %j', (resource, values) => {
		const operation = description.properties.find(
			(p) =>
				p.name === 'operation' &&
				(p.displayOptions?.show?.resource as string[])?.includes(resource),
		);
		expect((operation?.options as { value: string }[]).map((o) => o.value)).toEqual(values);
	});
});

describe('Wechat WeCom 节点执行', () => {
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
				wechatWeComApi: {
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
		expect(type).toBe('wechatWeComApi');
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

describe('消息推送 key 只来自凭证', () => {
	it('消息推送操作没有 key 节点参数，请求参数中也没有来自节点参数的 key', async () => {
		const messagePushProps = description.properties.filter((p) =>
			(p.displayOptions?.show?.resource as string[])?.includes('messagePush'),
		);
		expect(messagePushProps.map((p) => p.name)).not.toContain('key');

		const { ctx, httpRequestWithAuthentication } = createFakeContext({
			parameters: {
				resource: 'messagePush',
				operation: 'sendMessage',
				key: 'LEAKED-KEY',
				msgtype: 'text',
				content: 'hi',
			},
			credentials: { wechatWeComMessagePushApi: { key: 'K' } },
		});
		httpRequestWithAuthentication.mockResolvedValue({ errcode: 0, errmsg: 'ok' });
		await node.execute.call(ctx);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComMessagePushApi');
		expect(options.qs ?? {}).not.toHaveProperty('key');
		expect(JSON.stringify(options)).not.toContain('LEAKED-KEY');
		expect(options.body).toEqual({ msgtype: 'text', text: { content: 'hi' } });
	});
});

describe('Wechat WeCom API 凭证测试的挂载位置', () => {
	it('节点不再为 wechatWeComApi 声明 testedBy，也不注册 credentialTest，测试由凭证自身的 test 完成', () => {
		const api = description.credentials?.find((c) => c.name === 'wechatWeComApi');
		expect(api).toBeDefined();
		expect(api?.testedBy).toBeUndefined();
		expect((node as unknown as { methods?: unknown }).methods).toBeUndefined();
	});
});
