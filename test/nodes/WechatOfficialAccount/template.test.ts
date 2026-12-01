import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

/** 只填写必填字段、其余保持默认值的发送模板消息参数。 */
const baseParameters: IDataObject = {
	resource: 'template',
	operation: 'sendTemplateMessage',
	touser: 'o1',
	template_id: 'tpl1',
	url: '',
	miniprogram: { appid: '', pagepath: '' },
	data: '{}',
	client_msg_id: '',
};

/** 构造 v2 发送模板消息的伪造上下文与执行函数。 */
const run = (options: Parameters<typeof createFakeContext>[0] = {}) => {
	const fake = createFakeContext({
		typeVersion: 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials: {
			wechatOfficialAccountApi: {
				baseURL: 'https://api.weixin.qq.com',
				appid: 'wx1',
				secret: 's1',
				sessionToken: 'T',
				expiresAt: Date.now() + 3600 * 1000,
			},
		},
		...options,
		parameters: { ...baseParameters, ...options.parameters },
	});
	fake.httpRequestWithAuthentication.mockResolvedValue(
		fullResponse({ errcode: 0, errmsg: 'ok', msgid: 200228332 }),
	);
	return { ...fake, execute: () => new WechatOfficialAccount().execute.call(fake.ctx) };
};

describe('公众号 v2 发送模板消息：模板内容', () => {
	it('JSON 文本解析后放进 body.data，未填写的 url、miniprogram、client_msg_id 被剔除', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			parameters: { data: '{"thing1":{"value":"巧克力"}}' },
		});

		const result = await execute();

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatOfficialAccountApi');
		expect(options).toMatchObject({
			baseURL: 'https://api.weixin.qq.com',
			method: 'POST',
			url: '/cgi-bin/message/template/send',
			qs: {},
		});
		expect(options.body).toEqual({
			touser: 'o1',
			template_id: 'tpl1',
			data: { thing1: { value: '巧克力' } },
		});
		expect(result).toEqual([
			[{ json: { errcode: 0, errmsg: 'ok', msgid: 200228332 }, pairedItem: { item: 0 } }],
		]);
	});

	it('表达式直接返回对象时原样作为 data 发送，其中的空值不被剔除', async () => {
		const data = { thing1: { value: '张三' }, thing2: { value: '' } };
		const { httpRequestWithAuthentication, execute } = run({ parameters: { data } });

		await execute();

		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			touser: 'o1',
			template_id: 'tpl1',
			data,
		});
	});

	it('填写了 url、miniprogram、client_msg_id 时照常发送', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			parameters: {
				url: 'https://example.com',
				miniprogram: { appid: 'wxapp', pagepath: '' },
				data: '{"thing1":{"value":"x"}}',
				client_msg_id: 'c1',
			},
		});

		await execute();

		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			touser: 'o1',
			template_id: 'tpl1',
			url: 'https://example.com',
			miniprogram: { appid: 'wxapp' },
			data: { thing1: { value: 'x' } },
			client_msg_id: 'c1',
		});
	});

	it('内容不是合法 JSON 时在本地报错，说明「模板内容(data)」不是合法的 JSON 对象，且未发请求', async () => {
		const { httpRequestWithAuthentication, execute } = run({ parameters: { data: '{thing1:' } });

		const error = await execute().catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「模板内容(data)」不是合法的 JSON 对象');
		expect(error.description).toContain('解析错误');
		expect(error.description).toContain('格式示例');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it.each([
		['JSON 数组文本', '[1]'],
		['JSON 字符串文本', '"abc"'],
		['JSON 数字文本', '1'],
		['表达式返回数组', [1]],
		['表达式返回 null', null],
	])('结果不是对象（%s）时在本地报错，且未发请求', async (_label, data) => {
		const { httpRequestWithAuthentication, execute } = run({ parameters: { data } });

		const error = await execute().catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「模板内容(data)」需要是 JSON 对象');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('errcode 不为 0 时报 NodeApiError', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			parameters: { data: '{"thing1":{"value":"x"}}' },
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40037, errmsg: 'invalid template_id' }),
		);

		const error = await execute().catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40037，errmsg=invalid template_id');
	});

	it('多个 item 逐项解析模板内容并发送，输出带 pairedItem', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			itemParameters: [
				{ touser: 'o1', data: '{"thing1":{"value":"a"}}' },
				{ touser: 'o2', data: { thing1: { value: 'b' } } },
			],
			items: [{ json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication.mockImplementation(async (_type: string, options: IDataObject) =>
			fullResponse({ errcode: 0, touser: (options.body as IDataObject).touser }),
		);

		const [output] = await execute();

		expect(httpRequestWithAuthentication.mock.calls.map((c) => c[1].body)).toEqual([
			{ touser: 'o1', template_id: 'tpl1', data: { thing1: { value: 'a' } } },
			{ touser: 'o2', template_id: 'tpl1', data: { thing1: { value: 'b' } } },
		]);
		expect(output).toEqual([
			{ json: { errcode: 0, touser: 'o1' }, pairedItem: { item: 0 } },
			{ json: { errcode: 0, touser: 'o2' }, pairedItem: { item: 1 } },
		]);
	});
});
