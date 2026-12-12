import HttpRequest from '../../utils/HttpRequest';
import { createFakeContext } from '../helpers/fakeExecuteFunctions';

describe('HTTP 请求封装：创建请求实例（HttpRequest.create）', () => {
	it('两次 create() 返回不同实例，各自保留 baseOptions 与 credentialsType', async () => {
		const oa = HttpRequest.create(
			{ baseURL: 'https://api.weixin.qq.com' },
			'wechatOfficialAccountApi',
		);
		const work = HttpRequest.create({ baseURL: 'https://qyapi.weixin.qq.com' }, 'wechatWeComApi');
		expect(oa).not.toBe(work);

		const { ctx, httpRequestWithAuthentication } = createFakeContext();
		httpRequestWithAuthentication.mockResolvedValue({});
		await oa.request(ctx, { url: '/a' });
		await work.request(ctx, { url: '/b' });
		await oa.request(ctx, { url: '/c' });

		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls[0][0]).toBe('wechatOfficialAccountApi');
		expect(calls[0][1]).toMatchObject({ baseURL: 'https://api.weixin.qq.com', url: '/a' });
		expect(calls[1][0]).toBe('wechatWeComApi');
		expect(calls[1][1]).toMatchObject({ baseURL: 'https://qyapi.weixin.qq.com', url: '/b' });
		expect(calls[2][0]).toBe('wechatOfficialAccountApi');
		expect(calls[2][1]).toMatchObject({ baseURL: 'https://api.weixin.qq.com', url: '/c' });
	});

	it('未传 credentialsType 的实例走无鉴权的 httpRequest', async () => {
		const plain = HttpRequest.create({ baseURL: 'https://example.com' });
		HttpRequest.create({ baseURL: 'https://qyapi.weixin.qq.com' }, 'wechatWeComApi');
		const { ctx, httpRequest, httpRequestWithAuthentication } = createFakeContext();
		httpRequest.mockResolvedValue({});
		await plain.request(ctx, { url: '/x' });
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest.mock.calls[0][0]).toMatchObject({
			baseURL: 'https://example.com',
			url: '/x',
		});
	});
});
