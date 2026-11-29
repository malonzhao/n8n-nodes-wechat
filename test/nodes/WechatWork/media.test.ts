import FormData from 'form-data';
import { IDataObject, INodeExecutionData, NodeApiError } from 'n8n-workflow';
import { WechatWork } from '../../../nodes/WechatWork/WechatWork.node';
import { parseDispositionFileName } from '../../../nodes/WechatWork/GenericFunctions';
import { binaryItem, createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWork();

const credential = () => ({
	baseURL: 'https://qyapi.weixin.qq.com',
	corpid: 'ww1',
	corpsecret: 's1',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

const run = (
	parameters: IDataObject,
	items?: INodeExecutionData[],
	itemParameters?: IDataObject[],
) => {
	const fake = createFakeContext({
		parameters: { resource: 'media', ...parameters },
		itemParameters,
		items,
		credentials: { wechatWorkApi: credential() },
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

const multipartOf = (options: IDataObject) => (options.body as FormData).getBuffer().toString();

describe('素材管理：上传临时素材', () => {
	it('以 multipart 上传，字段名为 media，type 放在 qs 中，输出 type、media_id 与 created_at', async () => {
		const response = { errcode: 0, errmsg: '', type: 'file', media_id: 'M-1', created_at: '1' };
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadTempMedia', type: 'file', mediaBINARY_PROPERTY_NAME: 'data' },
			[
				binaryItem('data', Buffer.from('PDF'), {
					fileName: 'report.pdf',
					mimeType: 'application/pdf',
				}),
			],
		);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWorkApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/media/upload',
			qs: { type: 'file' },
			returnFullResponse: true,
		});
		expect(options.body).toBeInstanceOf(FormData);
		expect(options.headers['content-type']).toContain('multipart/form-data');
		const multipart = multipartOf(options);
		expect(multipart).toContain('name="media"; filename="report.pdf"');
		expect(multipart).toContain('Content-Type: application/pdf');
		expect(multipart).toContain('PDF');
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('二进制文件名没有扩展名时按 MIME 补全扩展名', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadTempMedia', type: 'image', mediaBINARY_PROPERTY_NAME: 'data' },
			[binaryItem('data', Buffer.from('PNG'), { fileName: 'photo', mimeType: 'image/png' })],
		);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, type: 'image', media_id: 'M-2', created_at: '1' }),
		);
		await execute();
		expect(multipartOf(httpRequestWithAuthentication.mock.calls[0][1])).toContain(
			'name="media"; filename="photo.png"',
		);
	});

	it('多个输入 item 时各自上传自己的二进制字段', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadTempMedia', type: 'file' },
			[
				binaryItem('a', Buffer.from('A'), { fileName: 'a.txt', mimeType: 'text/plain' }),
				binaryItem('b', Buffer.from('B'), { fileName: 'b.txt', mimeType: 'text/plain' }),
			],
			[{ mediaBINARY_PROPERTY_NAME: 'a' }, { mediaBINARY_PROPERTY_NAME: 'b' }],
		);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, type: 'file', media_id: 'M', created_at: '1' }),
		);
		const [output] = await execute();
		const [first, second] = httpRequestWithAuthentication.mock.calls.map((c) => multipartOf(c[1]));
		expect(first).toContain('filename="a.txt"');
		expect(second).toContain('filename="b.txt"');
		expect(output.map((o) => o.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
	});

	it('首次返回 42001 后强制刷新并重放，重放使用新构造的 FormData 且仍包含 media 字段', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadTempMedia', type: 'file', mediaBINARY_PROPERTY_NAME: 'data' },
			[
				binaryItem('data', Buffer.from('PDF'), {
					fileName: 'report.pdf',
					mimeType: 'application/pdf',
				}),
			],
		);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 42001, errmsg: 'access_token expired' }))
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, type: 'file', media_id: 'M-3', created_at: '1' }),
			);
		const [output] = await execute();
		const calls = httpRequestWithAuthentication.mock.calls;
		expect(calls).toHaveLength(2);
		const [first, second] = calls.map((c) => c[1]);
		expect(second.body).toBeInstanceOf(FormData);
		expect(second.body).not.toBe(first.body);
		expect(second.url).toBe('/cgi-bin/media/upload');
		expect(second.qs).toEqual({ type: 'file' });
		expect(second.headers['content-type']).toContain((second.body as FormData).getBoundary());
		expect(multipartOf(second)).toContain('name="media"; filename="report.pdf"');
		expect(calls[1][2].credentialsDecrypted.data.sessionToken).toBe('');
		expect(output[0].json.media_id).toBe('M-3');
	});

	it('输入 item 中不存在指定的二进制字段时报错，不调用接口', async () => {
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadTempMedia', type: 'file', mediaBINARY_PROPERTY_NAME: 'missing' },
			[binaryItem('data', Buffer.from('PDF'), { fileName: 'report.pdf' })],
		);
		await expect(execute()).rejects.toThrow(/missing/);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('素材管理：上传图片', () => {
	it('以 multipart 字段 media 上传到 uploadimg，输出图片 url', async () => {
		const response = { errcode: 0, errmsg: 'ok', url: 'https://wework.qpic.cn/x.jpg' };
		const { httpRequestWithAuthentication, execute } = run(
			{ operation: 'uploadImage', mediaBINARY_PROPERTY_NAME: 'data' },
			[binaryItem('data', Buffer.from('JPG'), { fileName: 'x.jpg', mimeType: 'image/jpeg' })],
		);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options).toMatchObject({ method: 'POST', url: '/cgi-bin/media/uploadimg' });
		expect(options.body).toBeInstanceOf(FormData);
		expect(multipartOf(options)).toContain('name="media"; filename="x.jpg"');
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});
});

describe('素材管理：获取临时素材', () => {
	const get = () => run({ operation: 'getTempMedia', media_id: 'M-IMG' });

	it('附件响应输出二进制字段 data，文件名与 MIME 来自响应头', async () => {
		const { httpRequestWithAuthentication, execute } = get();
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': 'attachment; filename="photo.jpg"',
				'content-type': 'image/jpeg; charset=binary',
			},
			body: Buffer.from('JPEG-BYTES'),
		});
		const [output] = await execute();
		const options = httpRequestWithAuthentication.mock.calls[0][1];
		expect(options).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/media/get',
			qs: { media_id: 'M-IMG' },
		});
		expect(output).toHaveLength(1);
		expect(output[0].json).toEqual({});
		expect(Object.keys(output[0].binary ?? {})).toEqual(['data']);
		expect(output[0].binary?.data).toMatchObject({
			fileName: 'photo.jpg',
			mimeType: 'image/jpeg',
			data: Buffer.from('JPEG-BYTES').toString('base64'),
		});
		expect(output[0].pairedItem).toEqual({ item: 0 });
	});

	it('响应头中的中文文件名是 UTF-8 字节被按 latin1 解码时，还原为正确的中文文件名', async () => {
		const { httpRequestWithAuthentication, execute } = get();
		const latin1Name = Buffer.from('测试文件.txt', 'utf8').toString('latin1');
		httpRequestWithAuthentication.mockResolvedValue({
			statusCode: 200,
			headers: {
				'content-disposition': `attachment; filename="${latin1Name}"`,
				'content-type': 'text/plain',
			},
			body: Buffer.from('hello'),
		});
		const [output] = await execute();
		expect(output[0].binary?.data).toMatchObject({ fileName: '测试文件.txt' });
	});

	it.each([
		['filename* 扩展形式', "attachment; filename*=UTF-8''%E6%B5%8B%E8%AF%95.txt", '测试.txt'],
		[
			'同时带 filename 与 filename*',
			'attachment; filename="a.txt"; filename*=utf-8\'\'%E6%8A%A5%E5%91%8A.pdf',
			'报告.pdf',
		],
		['不带引号的 ASCII 文件名', 'attachment; filename=report.pdf', 'report.pdf'],
		['已正确解码的中文文件名', 'attachment; filename="报告.pdf"', '报告.pdf'],
		[
			'真实的 latin1 文件名',
			`attachment; filename="caf${String.fromCharCode(0xe9)}.txt"`,
			`caf${String.fromCharCode(0xe9)}.txt`,
		],
		[
			'filename* 编码非法时回落到 filename',
			'attachment; filename="b.txt"; filename*=UTF-8\'\'%E6%ZZ',
			'b.txt',
		],
	])('文件名解析：%s', (_, header, expected) => {
		expect(parseDispositionFileName(header)).toBe(expected);
	});

	it('media_id 已过期返回 errcode JSON 时按接口错误报错，不输出二进制文件', async () => {
		const { ctx, httpRequestWithAuthentication, execute } = get();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse(
				{ errcode: 40007, errmsg: 'invalid media_id' },
				{ 'content-type': 'application/json; charset=UTF-8' },
			),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40007');
		expect(error.message).toContain('invalid media_id');
		expect(ctx.helpers.prepareBinaryData).not.toHaveBeenCalled();
	});

	it('返回 48002 时按接口错误报错，description 不含客户联系提示', async () => {
		const { httpRequestWithAuthentication, execute } = get();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 48002, errmsg: 'api forbidden' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('48002');
		expect(error.description ?? '').not.toContain('客户联系');
	});

	it('返回 60020 时 description 包含可信 IP 提示', async () => {
		const { httpRequestWithAuthentication, execute } = get();
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 60020, errmsg: 'not allow to access from your ip' }),
		);
		const error = await execute().catch((e) => e);
		expect(error.description).toContain('可信 IP');
	});
});
