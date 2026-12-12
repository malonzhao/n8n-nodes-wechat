import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWeCom();

const credential = (overrides: IDataObject = {}): IDataObject => ({
	baseURL: 'https://qyapi.weixin.qq.com',
	corpid: 'ww1',
	corpsecret: 's1',
	agentid: '1000002',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
	...overrides,
});

const OK = { errcode: 0, errmsg: 'ok', msgid: 'MSG-1' };

const send = (parameters: IDataObject, credentialOverrides: IDataObject = {}) => {
	const fake = createFakeContext({
		parameters: {
			resource: 'message',
			operation: 'sendAppMessage',
			touser: 'zhangsan',
			toparty: '',
			totag: '',
			msgtype: 'text',
			content: '你好',
			options: {},
			...parameters,
		},
		credentials: { wechatWeComApi: credential(credentialOverrides) },
	});
	fake.httpRequestWithAuthentication.mockResolvedValue(fullResponse(OK));
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

const sentBody = (mock: jest.Mock) => mock.mock.calls[0][1].body as IDataObject;

describe('应用消息：接收范围', () => {
	it('成员填写 zhangsan 与 lisi 时 touser 为 zhangsan|lisi，部门与标签同样以 | 连接', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			touser: ' zhangsan , lisi,, ',
			toparty: '1，2',
			totag: '3',
		});
		await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/message/send',
			baseURL: 'https://qyapi.weixin.qq.com',
		});
		expect(options.body).toMatchObject({ touser: 'zhangsan|lisi', toparty: '1|2', totag: '3' });
	});

	it('成员填写 @all 时 touser 原样为 @all，未填写的部门与标签不出现在请求中', async () => {
		const { httpRequestWithAuthentication, execute } = send({ touser: '@all' });
		await execute();
		const body = sentBody(httpRequestWithAuthentication);
		expect(body.touser).toBe('@all');
		expect(body).not.toHaveProperty('toparty');
		expect(body).not.toHaveProperty('totag');
	});

	it('只填写部门时也能发送', async () => {
		const { httpRequestWithAuthentication, execute } = send({ touser: '', toparty: '5' });
		await execute();
		const body = sentBody(httpRequestWithAuthentication);
		expect(body.toparty).toBe('5');
		expect(body).not.toHaveProperty('touser');
	});

	it('成员、部门、标签都为空时本地报错且不调用企业微信接口', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			touser: ' , ',
			toparty: '',
			totag: '',
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('至少需要指定一种接收范围');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('应用消息：AgentId', () => {
	it('凭证 AgentId 为 1000002 时请求中的 agentid 为数值 1000002', async () => {
		const { httpRequestWithAuthentication, execute } = send({}, { agentid: ' 1000002 ' });
		await execute();
		expect(sentBody(httpRequestWithAuthentication).agentid).toBe(1000002);
	});

	it.each([
		['空字符串', ''],
		['未定义', undefined],
		['不是数字', 'abc'],
	])('凭证 AgentId 为%s时本地报错提示在凭证中填写，且不调用接口', async (_label, agentid) => {
		const { httpRequestWithAuthentication, execute } = send({}, { agentid });
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('凭证中填写「应用ID(agentid)」');
		expect(error.description).toContain('Wechat WeCom API');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('应用消息：消息类型', () => {
	it.each([
		['text', { content: '你好' }, { content: '你好' }],
		['markdown', { content: '# 标题' }, { content: '# 标题' }],
		['image', { media_id: 'M-IMG' }, { media_id: 'M-IMG' }],
		['voice', { media_id: 'M-VOICE' }, { media_id: 'M-VOICE' }],
		['file', { media_id: 'M-FILE' }, { media_id: 'M-FILE' }],
	])('%s 消息的消息体', async (msgtype, parameters, payload) => {
		const { httpRequestWithAuthentication, execute } = send({ msgtype, ...parameters });
		await execute();
		expect(sentBody(httpRequestWithAuthentication)).toEqual({
			touser: 'zhangsan',
			msgtype,
			agentid: 1000002,
			[msgtype]: payload,
		});
	});

	it('文本卡片：msgtype 为 textcard，textcard 中包含标题、描述、跳转链接与按钮文字', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'textcard',
			title: '审批通知',
			description: '<div class="gray">2026年11月28日</div>',
			url: 'https://example.com/approve',
			btntxt: '查看',
		});
		await execute();
		const body = sentBody(httpRequestWithAuthentication);
		expect(body.msgtype).toBe('textcard');
		expect(body.textcard).toEqual({
			title: '审批通知',
			description: '<div class="gray">2026年11月28日</div>',
			url: 'https://example.com/approve',
			btntxt: '查看',
		});
	});

	it('视频：video 中包含 media_id、title、description', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'video',
			media_id: 'M-VIDEO',
			video_title: '培训视频',
			video_description: '第一课',
		});
		await execute();
		expect(sentBody(httpRequestWithAuthentication).video).toEqual({
			media_id: 'M-VIDEO',
			title: '培训视频',
			description: '第一课',
		});
	});

	it('视频：未填写标题与描述时 video 中只有 media_id', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'video',
			media_id: 'M-VIDEO',
			video_title: '',
			video_description: '',
		});
		await execute();
		expect(sentBody(httpRequestWithAuthentication).video).toEqual({ media_id: 'M-VIDEO' });
	});

	it('图文：news.articles 按顺序包含文章，未填写的可选字段不出现', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'news',
			articles: {
				article: [
					{
						title: '标题一',
						description: '描述一',
						url: 'https://a',
						picurl: 'https://a.png',
					},
					{ title: '标题二', description: '', url: 'https://b', picurl: '' },
				],
			},
		});
		await execute();
		expect(sentBody(httpRequestWithAuthentication).news).toEqual({
			articles: [
				{ title: '标题一', description: '描述一', url: 'https://a', picurl: 'https://a.png' },
				{ title: '标题二', url: 'https://b' },
			],
		});
	});

	it.each([0, 9])('图文：%d 篇文章时本地报错且不调用接口', async (count) => {
		const article = Array.from({ length: count }, (_, i) => ({
			title: `标题${i}`,
			url: `https://${i}`,
		}));
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'news',
			articles: { article },
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('1 到 8 篇');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('模板卡片：合法 JSON 对象原样放入 template_card', async () => {
		const card = { card_type: 'text_notice', main_title: { title: '通知' } };
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'template_card',
			template_card: JSON.stringify(card),
		});
		await execute();
		expect(sentBody(httpRequestWithAuthentication).template_card).toEqual(card);
	});

	it.each([
		['不是合法 JSON', '{card_type:'],
		['是 JSON 数组', '[1,2]'],
		['是 JSON 字符串', '"text"'],
	])('模板卡片：内容%s时本地报错且不调用接口', async (_label, raw) => {
		const { httpRequestWithAuthentication, execute } = send({
			msgtype: 'template_card',
			template_card: raw,
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('「模板卡片内容(template_card)」不是合法 JSON');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('应用消息：发送选项', () => {
	it('开启保密消息时 safe 为 1', async () => {
		const { httpRequestWithAuthentication, execute } = send({ options: { safe: true } });
		await execute();
		expect(sentBody(httpRequestWithAuthentication).safe).toBe(1);
	});

	it('开启 ID 转译时 enable_id_trans 为 1', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			options: { enable_id_trans: true },
		});
		await execute();
		expect(sentBody(httpRequestWithAuthentication).enable_id_trans).toBe(1);
	});

	it('开启重复消息检查并设置间隔 600 秒时，enable_duplicate_check 为 1，duplicate_check_interval 为 600', async () => {
		const { httpRequestWithAuthentication, execute } = send({
			options: { enable_duplicate_check: true, duplicate_check_interval: 600 },
		});
		await execute();
		const body = sentBody(httpRequestWithAuthentication);
		expect(body.enable_duplicate_check).toBe(1);
		expect(body.duplicate_check_interval).toBe(600);
	});

	it('选项中关闭的开关映射为 0', async () => {
		const { httpRequestWithAuthentication, execute } = send({ options: { safe: false } });
		await execute();
		expect(sentBody(httpRequestWithAuthentication).safe).toBe(0);
	});

	it('全部未设置时请求体中没有这些字段', async () => {
		const { httpRequestWithAuthentication, execute } = send({ options: {} });
		await execute();
		const body = sentBody(httpRequestWithAuthentication);
		for (const key of [
			'safe',
			'enable_id_trans',
			'enable_duplicate_check',
			'duplicate_check_interval',
		]) {
			expect(body).not.toHaveProperty(key);
		}
	});
});

describe('应用消息：响应处理', () => {
	it('部分接收人无效时仍视为成功，原样输出 invaliduser 等字段与 msgid', async () => {
		const response = {
			errcode: 0,
			errmsg: 'ok',
			invaliduser: 'nobody',
			invalidparty: '',
			invalidtag: '',
			unlicenseduser: 'lisi',
			msgid: 'MSG-2',
			response_code: 'RC',
		};
		const { httpRequestWithAuthentication, execute } = send({ touser: 'zhangsan,nobody,lisi' });
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('errcode 不为 0 时按接口错误报错', async () => {
		const { httpRequestWithAuthentication, execute } = send({});
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 81013, errmsg: 'user & party & tag all invalid' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('81013');
	});

	it('返回 45009 时按接口错误报错，description 不含消息推送的限频提示', async () => {
		const { httpRequestWithAuthentication, execute } = send({});
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 45009, errmsg: 'api freq out of limit' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('45009');
		expect(error.description ?? '').not.toContain('消息推送');
		expect(error.description ?? '').not.toContain('20 条');
	});

	it('返回 93000 时按接口错误报错，description 不含消息推送 key 的核对提示', async () => {
		const { httpRequestWithAuthentication, execute } = send({});
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 93000, errmsg: 'invalid webhook url' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('93000');
		expect(error.description ?? '').not.toContain('消息推送');
		expect(error.description ?? '').not.toContain('36 位');
	});

	it('返回 48002 时 description 不含客户联系提示', async () => {
		const { httpRequestWithAuthentication, execute } = send({});
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 48002, errmsg: 'api forbidden' }),
		);
		const error = await execute().catch((e) => e);
		expect(error.message).toContain('48002');
		expect(error.description ?? '').not.toContain('客户联系');
	});

	it('返回 60020 时 description 包含可信 IP 提示', async () => {
		const { httpRequestWithAuthentication, execute } = send({});
		httpRequestWithAuthentication.mockReset();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 60020, errmsg: 'not allow to access from your ip' }),
		);
		const error = await execute().catch((e) => e);
		expect(error.message).toContain('60020');
		expect(error.description).toContain('可信 IP');
	});
});

describe('撤回应用消息', () => {
	const recall = (msgid: string | null) => {
		const fake = createFakeContext({
			parameters: { resource: 'message', operation: 'recallAppMessage', msgid },
			credentials: { wechatWeComApi: credential() },
		});
		return { ...fake, execute: () => node.execute.call(fake.ctx) };
	};

	it('按 msgid 撤回，请求体为 { msgid }', async () => {
		const { httpRequestWithAuthentication, execute } = recall('MSG-1');
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, errmsg: 'ok' }));
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComApi');
		expect(options).toMatchObject({ method: 'POST', url: '/cgi-bin/message/recall' });
		expect(options.body).toEqual({ msgid: 'MSG-1' });
		expect(output).toEqual([{ json: { errcode: 0, errmsg: 'ok' }, pairedItem: { item: 0 } }]);
	});

	it('超过撤回时限时按接口错误报错，包含 errcode 与 errmsg', async () => {
		const { httpRequestWithAuthentication, execute } = recall('MSG-OLD');
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 301040, errmsg: 'recall msg time exceed' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('301040');
		expect(error.message).toContain('recall msg time exceed');
	});

	it('消息ID 求值为 null 时照常请求，请求体中 msgid 为 null，接口返回 errcode 时抛 NodeApiError', async () => {
		const { httpRequestWithAuthentication, execute } = recall(null);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 40008, errmsg: 'invalid message type' }),
		);
		const error = await execute().catch((e) => e);
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({ msgid: null });
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('errcode=40008');
		expect(error.message).toContain('errmsg=invalid message type');
	});
});
