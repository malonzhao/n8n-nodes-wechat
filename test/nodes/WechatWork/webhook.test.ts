import FormData from 'form-data';
import { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { WechatWork } from '../../../nodes/WechatWork/WechatWork.node';
import { binaryItem, createFakeContext } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWork();

const run = (parameters: IDataObject, items?: INodeExecutionData[]) => {
	const fake = createFakeContext({
		parameters: { resource: 'webhook', operation: 'sendBotMessage', ...parameters },
		items,
		credentials: { wechatWorkWebhookApi: { key: 'K' } },
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

const OK = { errcode: 0, errmsg: 'ok' };

const sendCalls = (mock: jest.Mock) =>
	mock.mock.calls.filter(([, options]) => options.url === '/cgi-bin/webhook/send');

describe('群机器人：文本与 Markdown', () => {
	it('文本消息：提醒列表按逗号拆分、去空白、去空项', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'text',
			content: '构建完成',
			mentioned_list: ' zhangsan , @all,, ',
			mentioned_mobile_list: '13800001111',
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWorkWebhookApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/webhook/send',
			baseURL: 'https://qyapi.weixin.qq.com',
		});
		expect(options.body).toEqual({
			msgtype: 'text',
			text: {
				content: '构建完成',
				mentioned_list: ['zhangsan', '@all'],
				mentioned_mobile_list: ['13800001111'],
			},
		});
		expect(output).toEqual([{ json: OK, pairedItem: { item: 0 } }]);
	});

	it('文本消息：未填写提醒列表时请求体中没有 mentioned_list 与 mentioned_mobile_list', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'text',
			content: '构建完成',
			mentioned_list: '',
			mentioned_mobile_list: ' , ',
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		const { body } = httpRequestWithAuthentication.mock.calls[0][1];
		expect(body).toEqual({ msgtype: 'text', text: { content: '构建完成' } });
		expect(body.text).not.toHaveProperty('mentioned_list');
		expect(body.text).not.toHaveProperty('mentioned_mobile_list');
	});

	it('Markdown 消息：内容位于 markdown.content', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'markdown',
			content: '# 标题',
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			msgtype: 'markdown',
			markdown: { content: '# 标题' },
		});
	});

	it('MarkdownV2 消息：内容位于 markdown_v2.content', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'markdown_v2',
			content: '**粗体**',
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			msgtype: 'markdown_v2',
			markdown_v2: { content: '**粗体**' },
		});
	});
});

describe('群机器人：图片', () => {
	it('固定图片 Buffer：image.base64 与 image.md5 正确', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ msgtype: 'image', imageBinaryField: 'data' },
			[binaryItem('data', Buffer.from('hello'), { mimeType: 'image/png', fileName: 'a.png' })],
		);
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			msgtype: 'image',
			image: { base64: 'aGVsbG8=', md5: '5d41402abc4b2a76b9719d911017c592' },
		});
	});

	it('3MB 图片在本地报错说明不能超过 2MB，且不发请求', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ msgtype: 'image', imageBinaryField: 'data' },
			[binaryItem('data', Buffer.alloc(3 * 1024 * 1024, 1), { mimeType: 'image/png' })],
		);
		await expect(execute()).rejects.toThrow('图片不能超过 2MB');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('二进制字段不存在时报错并指出字段名，且不发请求', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ msgtype: 'image', imageBinaryField: 'photo' },
			[binaryItem('data', Buffer.from('hello'))],
		);
		await expect(execute()).rejects.toThrow('photo');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('群机器人：图文与模板卡片', () => {
	const article = (n: number) => ({
		title: `标题${n}`,
		url: `https://example.com/${n}`,
		description: '',
	});

	it('2 篇文章依次发送，未填写的可选字段不出现', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'news',
			articles: {
				article: [
					{ ...article(1), picurl: 'https://example.com/1.png' },
					{ ...article(2), description: '描述2' },
				],
			},
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			msgtype: 'news',
			news: {
				articles: [
					{ title: '标题1', url: 'https://example.com/1', picurl: 'https://example.com/1.png' },
					{ title: '标题2', url: 'https://example.com/2', description: '描述2' },
				],
			},
		});
	});

	it('9 篇文章在本地报错说明最多 8 篇，且不发请求', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'news',
			articles: { article: Array.from({ length: 9 }, (_, i) => article(i + 1)) },
		});
		await expect(execute()).rejects.toThrow('1 到 8 篇');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('0 篇文章在本地报错，且不发请求', async () => {
		const { httpRequestWithAuthentication, execute } = run({ msgtype: 'news', articles: {} });
		await expect(execute()).rejects.toThrow('1 到 8 篇');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('合法 JSON 的模板卡片原样作为 template_card 发送', async () => {
		const card = {
			card_type: 'text_notice',
			main_title: { title: '标题', desc: '' },
			card_action: { type: 1, url: 'https://example.com' },
		};
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'template_card',
			template_card: JSON.stringify(card),
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		await execute();
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({
			msgtype: 'template_card',
			template_card: card,
		});
	});

	it.each([
		['非法 JSON', '{card_type:'],
		['JSON 数组', '[1, 2]'],
		['JSON 字符串', '"text_notice"'],
	])('%s 的模板卡片在本地报错，且不发请求', async (_name, value) => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'template_card',
			template_card: value,
		});
		await expect(execute()).rejects.toThrow('模板卡片内容不是合法 JSON');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('群机器人：文件与语音', () => {
	it('只填 media_id 时只调用一次发送接口', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'file',
			mediaSource: 'mediaId',
			media_id: 'M-EXIST',
		});
		httpRequestWithAuthentication.mockResolvedValue(OK);
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication.mock.calls[0][1]).toMatchObject({
			url: '/cgi-bin/webhook/send',
			body: { msgtype: 'file', file: { media_id: 'M-EXIST' } },
		});
		expect(output[0].json).toEqual({ ...OK, media_id: 'M-EXIST' });
	});

	it('指定二进制字段时先以 voice 类型 multipart 上传，再用上传返回的 media_id 发送', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ msgtype: 'voice', mediaSource: 'binary', mediaBinaryField: 'data' },
			[binaryItem('data', Buffer.from('#!AMR\n'), { mimeType: 'audio/amr', fileName: 'v.amr' })],
		);
		httpRequestWithAuthentication
			.mockResolvedValueOnce({ errcode: 0, errmsg: 'ok', type: 'voice', media_id: 'M-UPLOADED' })
			.mockResolvedValueOnce(OK);
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);

		const [uploadType, upload] = httpRequestWithAuthentication.mock.calls[0];
		expect(uploadType).toBe('wechatWorkWebhookApi');
		expect(upload).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/webhook/upload_media',
			qs: { type: 'voice' },
		});
		expect(upload.qs).not.toHaveProperty('key');
		expect(upload.body).toBeInstanceOf(FormData);
		const multipart = (upload.body as FormData).getBuffer().toString();
		expect(multipart).toContain('name="media"; filename="v.amr"');
		expect(multipart).toContain('#!AMR');
		expect(upload.headers['content-type']).toContain('multipart/form-data');

		const [, send] = httpRequestWithAuthentication.mock.calls[1];
		expect(send).toMatchObject({
			url: '/cgi-bin/webhook/send',
			body: { msgtype: 'voice', voice: { media_id: 'M-UPLOADED' } },
		});
		expect(output[0].json).toEqual({ ...OK, media_id: 'M-UPLOADED' });
	});

	it('上传返回 errcode 不为 0 时报错包含其 errcode 与 errmsg，且不调用发送接口', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ msgtype: 'file', mediaSource: 'binary', mediaBinaryField: 'data' },
			[binaryItem('data', Buffer.from('abc'), { fileName: 'a.txt' })],
		);
		httpRequestWithAuthentication.mockResolvedValueOnce({
			errcode: 40004,
			errmsg: 'invalid media type',
		});
		await expect(execute()).rejects.toThrow(/errcode=40004.*invalid media type/);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(sendCalls(httpRequestWithAuthentication)).toHaveLength(0);
	});

	it('指定的二进制字段不存在时报错并指出字段名，且不上传也不发送', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'file',
			mediaSource: 'binary',
			mediaBinaryField: 'attachment',
		});
		await expect(execute()).rejects.toThrow('attachment');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('群机器人：频率超限', () => {
	it('发送接口返回 45009 时报错，错误信息包含 45009 与每分钟 20 条的限制说明', async () => {
		const { httpRequestWithAuthentication, execute } = run({
			msgtype: 'text',
			content: '第 21 条',
		});
		httpRequestWithAuthentication.mockResolvedValue({
			errcode: 45009,
			errmsg: 'api freq out of limit',
		});
		const error = await execute().catch((e) => e);
		expect(error.message).toContain('45009');
		expect(`${error.message}\n${error.description}`).toContain('每分钟最多发送 20 条');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});
});
