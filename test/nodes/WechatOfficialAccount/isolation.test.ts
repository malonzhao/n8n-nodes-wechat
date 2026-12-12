import { IDataObject, NodeApiError } from 'n8n-workflow';
import { getErrcodeHint as getOfficialAccountHint } from '../../../nodes/WechatOfficialAccount/GenericFunctions';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { getErrcodeHint as getWechatWeComHint } from '../../../nodes/WechatWeCom/GenericFunctions';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

/** 延迟一个宏任务后返回值，使两个节点的请求交错完成。 */
const later = <T>(value: T, ms: number) =>
	new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

/** 构造公众号 v2 获取用户基本信息的伪造上下文，接口返回指定 errcode。 */
const officialAccountContext = (errcode: number) => {
	const httpRequestWithAuthentication = jest.fn(async () =>
		later(fullResponse({ errcode, errmsg: 'oa error' }), 5),
	);
	const fake = createFakeContext({
		typeVersion: 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: '' },
		credentials: {
			wechatOfficialAccountApi: {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 's1',
				sessionToken: 'OA_TOKEN',
				expiresAt: Date.now() + 3600 * 1000,
			},
		},
		httpRequestWithAuthentication,
	});
	return { ...fake, execute: () => new WechatOfficialAccount().execute.call(fake.ctx) };
};

/** 构造企业微信消息推送的伪造上下文，接口返回指定 errcode。 */
const messagePushContext = (errcode: number) => {
	const httpRequestWithAuthentication = jest.fn(async () =>
		later({ errcode, errmsg: 'work error' }, 1),
	);
	const fake = createFakeContext({
		parameters: {
			resource: 'messagePush',
			operation: 'sendMessage',
			msgtype: 'text',
			content: '构建完成',
			mentioned_list: '',
			mentioned_mobile_list: '',
		},
		credentials: { wechatWeComMessagePushApi: { key: 'K' } },
		httpRequestWithAuthentication,
	});
	return { ...fake, execute: () => new WechatWeCom().execute.call(fake.ctx) };
};

/** 构造企业微信客户联系的伪造上下文，接口返回指定 errcode。 */
const customerContext = (errcode: number) => {
	const httpRequestWithAuthentication = jest.fn(async () =>
		later(fullResponse({ errcode, errmsg: 'work error' }), 1),
	);
	const fake = createFakeContext({
		parameters: { resource: 'customer', operation: 'getFollowUserList' },
		credentials: {
			wechatWeComApi: {
				baseURL: 'https://qyapi.weixin.qq.com',
				corpid: 'ww1',
				corpsecret: 's1',
				sessionToken: 'WORK_TOKEN',
				expiresAt: Date.now() + 3600 * 1000,
			},
		},
		httpRequestWithAuthentication,
	});
	return { ...fake, execute: () => new WechatWeCom().execute.call(fake.ctx) };
};

/** 并发执行两个节点，返回各自抛出的错误。 */
const runConcurrently = async (...runs: Array<() => Promise<unknown>>) =>
	Promise.all(
		runs.map((execute) =>
			execute().then(
				() => undefined,
				(error) => error,
			),
		),
	);

describe('跨节点隔离：公众号 v2 与企业微信并发', () => {
	it('同为 45009 时，两边的凭证、地址、报错前缀与提示各自独立', async () => {
		const oa = officialAccountContext(45009);
		const work = messagePushContext(45009);

		const [oaError, workError] = await runConcurrently(oa.execute, work.execute);

		expect(oa.httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [oaType, oaOptions] = oa.httpRequestWithAuthentication.mock.calls[0] as unknown as [
			string,
			IDataObject,
		];
		expect(oaType).toBe('wechatOfficialAccountApi');
		expect(oaOptions).toMatchObject({
			baseURL: 'https://api.weixin.qq.com',
			url: '/cgi-bin/user/info',
		});
		expect(oaError).toBeInstanceOf(NodeApiError);
		expect(oaError.message).toBe('微信公众号接口返回错误：errcode=45009，errmsg=oa error');
		expect(oaError.description).toBe(getOfficialAccountHint(45009));
		expect(oaError.description).not.toContain('消息推送');

		expect(work.httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [workType, workOptions] = work.httpRequestWithAuthentication.mock.calls[0] as unknown as [
			string,
			IDataObject,
		];
		expect(workType).toBe('wechatWeComMessagePushApi');
		expect(workOptions).toMatchObject({
			baseURL: 'https://qyapi.weixin.qq.com',
			url: '/cgi-bin/webhook/send',
		});
		expect(workError).toBeInstanceOf(NodeApiError);
		expect(workError.message).toBe('企业微信接口返回错误：errcode=45009，errmsg=work error');
		expect(workError.description).toBe(
			getWechatWeComHint(45009, { credentialType: 'wechatWeComMessagePushApi' }),
		);
		expect(workError.description).toContain('每个消息推送');
		expect(workError.description).not.toBe(oaError.description);
	});

	it('48001 只在公众号有提示，60020 只在企业微信有提示，并发时互不串用', async () => {
		const oa48001 = officialAccountContext(48001);
		const work48001 = customerContext(48001);
		const oa60020 = officialAccountContext(60020);
		const work60020 = customerContext(60020);

		const [oaError48001, workError48001, oaError60020, workError60020] = await runConcurrently(
			oa48001.execute,
			work48001.execute,
			oa60020.execute,
			work60020.execute,
		);

		for (const oa of [oa48001, oa60020]) {
			expect(oa.httpRequestWithAuthentication.mock.calls[0][0]).toBe('wechatOfficialAccountApi');
			expect(oa.httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
				baseURL: 'https://api.weixin.qq.com',
			});
		}
		for (const work of [work48001, work60020]) {
			expect(work.httpRequestWithAuthentication.mock.calls[0][0]).toBe('wechatWeComApi');
			expect(work.httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
				baseURL: 'https://qyapi.weixin.qq.com',
			});
		}

		expect(oaError48001.message).toMatch(/^微信公众号接口返回错误：errcode=48001/);
		expect(oaError48001.description).toBe(getOfficialAccountHint(48001));
		expect(workError48001.message).toMatch(/^企业微信接口返回错误：errcode=48001/);
		expect(workError48001.description ?? undefined).toBeUndefined();

		expect(oaError60020.message).toMatch(/^微信公众号接口返回错误：errcode=60020/);
		expect(oaError60020.description ?? undefined).toBeUndefined();
		expect(workError60020.message).toMatch(/^企业微信接口返回错误：errcode=60020/);
		expect(workError60020.description).toContain('可信 IP');
	});
});
