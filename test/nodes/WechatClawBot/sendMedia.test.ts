import crypto from 'crypto';
import {
	IDataObject,
	IHttpRequestOptions,
	INodeExecutionData,
	NodeApiError,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';
import { WechatClawBot } from '../../../nodes/WechatClawBot/WechatClawBot.node';
import { CREDENTIAL_TYPE } from '../../../nodes/WechatClawBot/GenericFunctions';
import { BINARY_FIELD_LABEL } from '../../../nodes/WechatClawBot/actions/message/sendMedia.operation';
import {
	aesEcbDecrypt,
	CdnScript,
	createCdnHttpMock,
	samplePlain,
	SAMPLE_CDN_BASE_URL,
} from '../../helpers/clawbotMedia';
import {
	binaryItem,
	createFakeContext,
	FakeContextOptions,
} from '../../helpers/fakeExecuteFunctions';

const node = new WechatClawBot();

const TRIGGER_NAME = 'Wechat ClawBot Trigger';
const TRIGGER_EXPRESSION = `{{ $("${TRIGGER_NAME}").first().json }}`;
const UPLOAD_FULL_URL =
	'https://novac2c.cdn.weixin.qq.com/c2c/upload?encrypted_query_param=up&filekey=k';
const DOWNLOAD_PARAM = 'download-param-1';

/** 上游的 Wechat ClawBot Trigger。 */
const clawBotTrigger: NodeTypeAndVersion = {
	name: TRIGGER_NAME,
	type: 'n8n-nodes-wechat.wechatClawBotTrigger',
	typeVersion: 1,
	disabled: false,
};

/** CDN 上传成功的响应。 */
const uploadOk = (param: string = DOWNLOAD_PARAM): CdnScript => ({
	statusCode: 200,
	headers: { 'content-length': '0', 'x-encrypted-param': param },
	body: Buffer.alloc(0),
});

/** iLink 接口在各地址上的响应文本。 */
interface IlinkReplies {
	upload?: IDataObject | IDataObject[];
	send?: IDataObject | IDataObject[];
}

/** 「发送媒体消息」的测试上下文参数。 */
interface MediaContextOptions extends FakeContextOptions {
	replies?: IlinkReplies;
	cdn?: CdnScript[];
}

/** 按调用次数依次取出响应，用完后重复最后一个。 */
const takeReply = (replies: IDataObject | IDataObject[], index: number): IDataObject => {
	const list = Array.isArray(replies) ? replies : [replies];
	return list[Math.min(index, list.length - 1)];
};

/** 以「消息」资源的「发送媒体消息」构造执行上下文，iLink 接口与 CDN 都按编排响应。 */
const mediaContext = ({ replies = {}, cdn = [uploadOk()], ...options }: MediaContextOptions) => {
	const { httpRequest } = createCdnHttpMock(cdn);
	const counters = { upload: 0, send: 0 };
	const httpRequestWithAuthentication = jest.fn(
		async (_type: string, request: IHttpRequestOptions) => {
			if (request.url === '/ilink/bot/getuploadurl') {
				const reply = takeReply(
					replies.upload ?? { upload_full_url: UPLOAD_FULL_URL },
					counters.upload++,
				);
				return Buffer.from(JSON.stringify(reply));
			}
			const reply = takeReply(
				replies.send ?? { message_id: '7225616052734251018' },
				counters.send++,
			);
			return Buffer.from(JSON.stringify(reply));
		},
	);
	const fake = createFakeContext({
		nodeName: 'Wechat ClawBot',
		nodeType: 'n8n-nodes-wechat.wechatClawBot',
		credentials: {
			wechatClawBotApi: {
				bot_token: 'TOKEN',
				baseurl: 'https://ilinkai.weixin.qq.com',
				ilink_user_id: 'owner@im.wechat',
				channel_version: '',
				bot_agent: '',
			},
		},
		httpRequestWithAuthentication,
		httpRequest,
		...options,
		parameters: {
			resource: 'message',
			operation: 'sendMedia',
			binaryPropertyName: 'data',
			options: {},
			...options.parameters,
		},
	});
	Object.assign(fake.ctx, { getWorkflowStaticData: jest.fn(() => ({})) });
	return { ...fake, httpRequest, httpRequestWithAuthentication };
};

/** 返回发往指定地址的全部 iLink 请求选项。 */
const ilinkRequests = (mock: jest.Mock, url: string): IHttpRequestOptions[] =>
	mock.mock.calls
		.map((call) => call[1] as IHttpRequestOptions)
		.filter((request) => request.url === url);

/** 返回第 n 次 getuploadurl 的请求体。 */
const uploadBodyAt = (mock: jest.Mock, index = 0) =>
	ilinkRequests(mock, '/ilink/bot/getuploadurl')[index].body as IDataObject;

/** 返回第 n 次 sendmessage 请求体中的 msg。 */
const msgAt = (mock: jest.Mock, index = 0) =>
	(ilinkRequests(mock, '/ilink/bot/sendmessage')[index].body as IDataObject).msg as IDataObject;

/** 返回第 n 次 sendmessage 中唯一的内容项。 */
const itemAt = (mock: jest.Mock, index = 0) => {
	const list = msgAt(mock, index).item_list as IDataObject[];
	expect(list).toHaveLength(1);
	return list[0];
};

/** 返回第 n 次 CDN 请求的选项。 */
const cdnRequestAt = (mock: jest.Mock, index = 0) =>
	mock.mock.calls[index][0] as IHttpRequestOptions;

/** 执行节点并返回抛出的错误。 */
const runError = async (ctx: ReturnType<typeof mediaContext>['ctx']) => {
	try {
		await node.execute.call(ctx);
	} catch (error) {
		return error as Error & { description?: string; httpCode?: string | null };
	}
	throw new Error('预期执行失败');
};

/** 计算明文的 MD5 十六进制。 */
const md5 = (buffer: Buffer) => crypto.createHash('md5').update(buffer).digest('hex');

describe('ClawBot 发送媒体消息：申请上传地址与上传', () => {
	it('申请上传地址的请求体带明文大小、MD5、密文大小、no_need_thumb 与十六进制 aeskey', async () => {
		const plain = samplePlain(1000);
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', plain, { fileName: '报价单.pdf', mimeType: 'application/pdf' })],
		});
		await node.execute.call(ctx);
		const [type, request] = httpRequestWithAuthentication.mock.calls[0] as [
			string,
			IHttpRequestOptions,
		];
		expect(type).toBe(CREDENTIAL_TYPE);
		expect(request).toMatchObject({ method: 'POST', url: '/ilink/bot/getuploadurl' });
		const body = uploadBodyAt(httpRequestWithAuthentication);
		expect(body).toMatchObject({
			media_type: 3,
			to_user_id: 'owner@im.wechat',
			rawsize: 1000,
			rawfilemd5: md5(plain),
			filesize: 1008,
			no_need_thumb: true,
		});
		expect(body.filekey).toMatch(/^[0-9a-f]{32}$/);
		expect(body.aeskey).toMatch(/^[0-9a-f]{32}$/);
		expect(body.base_info).toEqual(
			expect.objectContaining({ channel_version: expect.any(String) }),
		);
	});

	it('上传的密文可以用请求中的 aeskey 独立解密回原文', async () => {
		const plain = samplePlain(1000, 7);
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', plain, { fileName: 'a.bin' })],
		});
		await node.execute.call(ctx);
		expect(httpRequest).toHaveBeenCalledTimes(1);
		const upload = cdnRequestAt(httpRequest);
		expect(upload).toMatchObject({
			method: 'POST',
			url: UPLOAD_FULL_URL,
			headers: { 'Content-Type': 'application/octet-stream' },
		});
		const cipher = upload.body as Buffer;
		expect(cipher).toHaveLength(1008);
		const key = Buffer.from(uploadBodyAt(httpRequestWithAuthentication).aeskey as string, 'hex');
		expect(aesEcbDecrypt(cipher, key).equals(plain)).toBe(true);
	});

	it('只返回 upload_param 时按默认 CDN 地址、URL 编码后的参数与 filekey 构造上传地址', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			replies: { upload: { ret: 0, upload_param: 'a+b/c=' } },
		});
		await node.execute.call(ctx);
		const filekey = uploadBodyAt(httpRequestWithAuthentication).filekey as string;
		expect(cdnRequestAt(httpRequest).url).toBe(
			`${SAMPLE_CDN_BASE_URL}/upload?encrypted_query_param=a%2Bb%2Fc%3D&filekey=${filekey}`,
		);
	});

	it('CDN 请求不带 Authorization 与 iLink 请求头，也不经过凭证鉴权', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { mimeType: 'image/png' })],
		});
		await node.execute.call(ctx);
		const headers = Object.keys(cdnRequestAt(httpRequest).headers ?? {}).map((name) =>
			name.toLowerCase(),
		);
		expect(headers).toEqual(['content-type']);
		expect(httpRequestWithAuthentication.mock.calls.map((call) => call[1].url)).toEqual([
			'/ilink/bot/getuploadurl',
			'/ilink/bot/sendmessage',
		]);
	});

	it('media 的下载参数取 CDN 响应头 x-encrypted-param，aes_key 为十六进制密钥字符串的 base64', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { mimeType: 'image/png' })],
			cdn: [uploadOk('param-from-cdn')],
		});
		await node.execute.call(ctx);
		const aeskey = uploadBodyAt(httpRequestWithAuthentication).aeskey as string;
		const media = (itemAt(httpRequestWithAuthentication).image_item as IDataObject).media;
		expect(media).toEqual({
			encrypt_query_param: 'param-from-cdn',
			aes_key: Buffer.from(aeskey, 'ascii').toString('base64'),
			encrypt_type: 1,
		});
	});
});

describe('ClawBot 发送媒体消息：消息体与媒体类型', () => {
	it('自动判断时 image/* 按图片发送，type 为 2，mid_size 为密文大小', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(1000), { fileName: 'a.png', mimeType: 'image/png' })],
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).media_type).toBe(1);
		const item = itemAt(httpRequestWithAuthentication);
		expect(item.type).toBe(2);
		expect(item.image_item).toEqual({ media: expect.any(Object), mid_size: 1008 });
		expect(msgAt(httpRequestWithAuthentication)).toMatchObject({
			from_user_id: '',
			to_user_id: 'owner@im.wechat',
			message_type: 2,
			message_state: 2,
		});
	});

	it('自动判断时 video/* 按视频发送，type 为 5，video_size 为密文大小', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(20), { fileName: 'a.mp4', mimeType: 'video/mp4' })],
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).media_type).toBe(2);
		const item = itemAt(httpRequestWithAuthentication);
		expect(item.type).toBe(5);
		expect(item.video_item).toEqual({ media: expect.any(Object), video_size: 32 });
	});

	it('自动判断时其他 MIME 类型按文件发送，文件名取二进制数据自带的文件名，len 为明文字节数的字符串', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [
				binaryItem('data', samplePlain(1000), {
					fileName: '报价单.pdf',
					mimeType: 'application/pdf',
				}),
			],
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).media_type).toBe(3);
		const item = itemAt(httpRequestWithAuthentication);
		expect(item.type).toBe(4);
		expect(item.file_item).toEqual({
			media: expect.any(Object),
			file_name: '报价单.pdf',
			len: '1000',
		});
	});

	it('「媒体类型」选择文件时图片按文件发送，文件名为图片的文件名', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [
				binaryItem('data', samplePlain(50), { fileName: 'photo.png', mimeType: 'image/png' }),
			],
			parameters: { options: { mediaType: 'file' } },
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).media_type).toBe(3);
		const item = itemAt(httpRequestWithAuthentication);
		expect(item.type).toBe(4);
		expect(item.file_item).toMatchObject({ file_name: 'photo.png', len: '50' });
	});

	it.each([
		['image', 1, 2, 'image_item'],
		['video', 2, 5, 'video_item'],
	])(
		'「媒体类型」选择 %s 时不看 MIME 类型，media_type 为 %d、内容项 type 为 %d',
		async (mediaType, uploadType, itemType, field) => {
			const { ctx, httpRequestWithAuthentication } = mediaContext({
				items: [binaryItem('data', samplePlain(10), { fileName: 'x.bin' })],
				parameters: { options: { mediaType } },
			});
			await node.execute.call(ctx);
			expect(uploadBodyAt(httpRequestWithAuthentication).media_type).toBe(uploadType);
			const item = itemAt(httpRequestWithAuthentication);
			expect(item.type).toBe(itemType);
			expect(item[field]).toBeDefined();
		},
	);

	it('填写「文件名(file_name)」时使用该文件名', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { fileName: 'report.xlsx' })],
			parameters: { options: { file_name: ' 月报.xlsx ' } },
		});
		await node.execute.call(ctx);
		expect((itemAt(httpRequestWithAuthentication).file_item as IDataObject).file_name).toBe(
			'月报.xlsx',
		);
	});

	it('选项与二进制数据都没有文件名时文件名为 file', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
		});
		await node.execute.call(ctx);
		expect((itemAt(httpRequestWithAuthentication).file_item as IDataObject).file_name).toBe('file');
	});

	it('使用自定义的「二进制字段」', async () => {
		const plain = samplePlain(30);
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('attachment', plain, { mimeType: 'image/jpeg' })],
			parameters: { binaryPropertyName: 'attachment' },
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication)).toMatchObject({
			rawsize: 30,
			rawfilemd5: md5(plain),
		});
	});

	it('「媒体类型」的取值无效时报 NodeOperationError，且不发请求', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			parameters: { options: { mediaType: 'voice' } },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「媒体类型」的取值无效："voice"');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest).not.toHaveBeenCalled();
	});
});

describe('ClawBot 发送媒体消息：接收方、上下文令牌与运行ID', () => {
	it('接收方与上下文令牌留空时取上游 Trigger 消息的 from_user_id 与 context_token', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { mimeType: 'image/png' })],
			parentNodes: [clawBotTrigger],
			expressionValues: {
				[TRIGGER_EXPRESSION]: { from_user_id: 'user_a@im.wechat', context_token: 'UP' },
			},
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).to_user_id).toBe('user_a@im.wechat');
		expect(msgAt(httpRequestWithAuthentication)).toMatchObject({
			to_user_id: 'user_a@im.wechat',
			context_token: 'UP',
		});
	});

	it('填写接收方与上下文令牌时直接使用，不读取上游 Trigger', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { mimeType: 'image/png' })],
			parentNodes: [clawBotTrigger],
			expressionValues: {
				[TRIGGER_EXPRESSION]: { from_user_id: 'user_a@im.wechat', context_token: 'UP' },
			},
			parameters: { options: { to_user_id: 'user_b@im.wechat', context_token: 'MANUAL' } },
		});
		await node.execute.call(ctx);
		expect(uploadBodyAt(httpRequestWithAuthentication).to_user_id).toBe('user_b@im.wechat');
		expect(msgAt(httpRequestWithAuthentication)).toMatchObject({
			to_user_id: 'user_b@im.wechat',
			context_token: 'MANUAL',
		});
		expect(evaluateExpression).not.toHaveBeenCalled();
	});

	it('填写「运行ID(run_id)」时消息带 run_id', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			parameters: { options: { run_id: ' run-1 ' } },
		});
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication).run_id).toBe('run-1');
	});

	it('「运行ID(run_id)」与上下文令牌都没有时消息不带这两个字段', async () => {
		const { ctx, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
		});
		await node.execute.call(ctx);
		const msg = msgAt(httpRequestWithAuthentication);
		expect(msg).not.toHaveProperty('run_id');
		expect(msg).not.toHaveProperty('context_token');
	});
});

describe('ClawBot 发送媒体消息：逐项执行与输出', () => {
	it('每个输入 item 依次申请、上传、发送，各输出一个 sendmessage 原始响应并带 pairedItem', async () => {
		const plains = [samplePlain(10, 1), samplePlain(20, 2)];
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: plains.map((plain) => binaryItem('data', plain, { mimeType: 'image/png' })),
			replies: { send: [{ message_id: '1' }, { message_id: '2' }] },
			cdn: [uploadOk('p1'), uploadOk('p2')],
		});
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([
			{ json: { message_id: '1' }, pairedItem: { item: 0 } },
			{ json: { message_id: '2' }, pairedItem: { item: 1 } },
		]);
		expect(httpRequestWithAuthentication.mock.calls.map((call) => call[1].url)).toEqual([
			'/ilink/bot/getuploadurl',
			'/ilink/bot/sendmessage',
			'/ilink/bot/getuploadurl',
			'/ilink/bot/sendmessage',
		]);
		expect(httpRequest).toHaveBeenCalledTimes(2);
		const keys = [0, 1].map(
			(index) => uploadBodyAt(httpRequestWithAuthentication, index).aeskey as string,
		);
		expect(keys[0]).not.toBe(keys[1]);
		for (const index of [0, 1]) {
			const cipher = cdnRequestAt(httpRequest, index).body as Buffer;
			expect(aesEcbDecrypt(cipher, Buffer.from(keys[index], 'hex')).equals(plains[index])).toBe(
				true,
			);
			const media = (itemAt(httpRequestWithAuthentication, index).image_item as IDataObject)
				.media as IDataObject;
			expect(media.encrypt_query_param).toBe(`p${index + 1}`);
		}
	});
});

describe('ClawBot 发送媒体消息：失败处理', () => {
	it('二进制字段不存在时报 NodeOperationError，指明「二进制字段」与字段名，且不发任何请求', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('file', samplePlain(10))],
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('输入 item 中没有「二进制字段」指定的二进制数据：data');
		expect(error.message).toContain(`「${BINARY_FIELD_LABEL}」`);
		expect(error.description).toContain(`「${BINARY_FIELD_LABEL}」`);
		expect(node.description.properties.map((property) => property.displayName)).toContain(
			BINARY_FIELD_LABEL,
		);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('输入 item 没有任何二进制数据、或「二进制字段」为空时报错且不发请求', async () => {
		for (const [items, field, message] of [
			[[{ json: {} }], 'data', '输入 item 中没有「二进制字段」指定的二进制数据：data'],
			[[binaryItem('data', samplePlain(10))], '  ', '「二进制字段」不能为空'],
		] as Array<[INodeExecutionData[], string, string]>) {
			const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
				items,
				parameters: { binaryPropertyName: field },
			});
			const error = await runError(ctx);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(message);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
			expect(httpRequest).not.toHaveBeenCalled();
		}
	});

	it('getuploadurl 没有返回上传地址时抛 NodeApiError，不上传也不发送', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			replies: { upload: {} },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('upload_full_url');
		expect(error.description).toBeTruthy();
		expect(httpRequest).not.toHaveBeenCalled();
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('getuploadurl 的 ret 不为 0 时抛 NodeApiError，不上传也不发送', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			replies: { upload: { ret: -2, errmsg: 'invalid param' } },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-2');
		expect(httpRequest).not.toHaveBeenCalled();
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('sendmessage 的 ret 不为 0 时抛 NodeApiError', async () => {
		const { ctx } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			replies: { send: { ret: -14 } },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-14');
	});

	it('CDN 返回 HTTP 400 时只上传 1 次，抛带状态码与 CDN 说明的 NodeApiError，不调用发送接口', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			cdn: [{ statusCode: 400, headers: { 'x-error-message': 'bad filekey' } }],
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('上传失败：CDN 返回 HTTP 400，bad filekey');
		expect(error.httpCode).toBe('400');
		expect(error.description).toBeTruthy();
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('CDN 连续 3 次返回 HTTP 500 时抛 NodeApiError，不调用发送接口', async () => {
		const failed: CdnScript = { statusCode: 500, body: Buffer.from('server busy') };
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			cdn: [failed, failed, failed],
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('上传失败：CDN 返回 HTTP 500，server busy（已尝试 3 次）');
		expect(httpRequest).toHaveBeenCalledTimes(3);
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('CDN 第 1 次返回 HTTP 500、第 2 次成功时继续发送', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10), { mimeType: 'image/png' })],
			cdn: [{ statusCode: 500 }, uploadOk('retry-ok')],
		});
		const [output] = await node.execute.call(ctx);
		expect(output).toHaveLength(1);
		expect(httpRequest).toHaveBeenCalledTimes(2);
		const media = (itemAt(httpRequestWithAuthentication).image_item as IDataObject)
			.media as IDataObject;
		expect(media.encrypt_query_param).toBe('retry-ok');
	});

	it('上传地址不是 HTTPS 时抛 NodeOperationError，不上传也不发送', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			replies: { upload: { upload_full_url: 'http://cdn.example.com/upload' } },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('CDN 地址不是 HTTPS');
		expect(httpRequest).not.toHaveBeenCalled();
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('上传地址不符合要求、CDN 拒绝上传与其他上传失败的说明各不相同', async () => {
		const configError = await runError(
			mediaContext({
				items: [binaryItem('data', samplePlain(10))],
				replies: { upload: { upload_full_url: 'http://cdn.example.com/upload' } },
			}).ctx,
		);
		const rejectedError = await runError(
			mediaContext({
				items: [binaryItem('data', samplePlain(10))],
				cdn: [{ statusCode: 413, body: Buffer.from('too large') }],
			}).ctx,
		);
		const failed: CdnScript = { statusCode: 502 };
		const retryError = await runError(
			mediaContext({
				items: [binaryItem('data', samplePlain(10))],
				cdn: [failed, failed, failed],
			}).ctx,
		);
		expect(configError.description).toBe(
			'getuploadurl 返回的上传地址不符合要求（只允许 HTTPS），重新执行通常无效',
		);
		expect(configError.description).not.toContain('请稍后重新执行');
		expect(rejectedError).toBeInstanceOf(NodeApiError);
		expect(rejectedError.description).toBe(
			'CDN 拒绝了这次上传，重新执行会重新申请上传地址；持续失败时请检查文件大小与类型',
		);
		expect(retryError).toBeInstanceOf(NodeApiError);
		expect(retryError.description).toBe(
			'请稍后重新执行，每次执行都会重新申请上传地址；持续失败时请检查 n8n 能否访问微信 CDN',
		);
		const missingUrlError = await runError(
			mediaContext({ items: [binaryItem('data', samplePlain(10))], replies: { upload: {} } }).ctx,
		);
		expect(missingUrlError.description).toBe(retryError.description);
	});

	it('执行被取消时中止正在进行的上传，不调用发送接口', async () => {
		const cancel = new AbortController();
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			cdn: [{ hangHeaders: true }],
			cancelSignal: cancel.signal,
		});
		const pending = runError(ctx);
		for (let round = 0; round < 100 && httpRequest.mock.calls.length === 0; round++) {
			await new Promise((resolve) => setImmediate(resolve));
		}
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect((cdnRequestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(false);
		cancel.abort();
		const error = await pending;
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('媒体传输已取消');
		expect(error.description).toBe('执行已被取消，这条媒体消息没有发出');
		expect((cdnRequestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('执行已被取消时不上传也不调用发送接口', async () => {
		const cancel = new AbortController();
		cancel.abort();
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [binaryItem('data', samplePlain(10))],
			cancelSignal: cancel.signal,
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(httpRequest).not.toHaveBeenCalled();
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(0);
	});

	it('开启「出错时继续」时第 1 个 item 上传失败，输出其错误并继续发送第 2 个', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = mediaContext({
			items: [
				binaryItem('data', samplePlain(10), { mimeType: 'image/png' }),
				binaryItem('data', samplePlain(20), { mimeType: 'image/png' }),
			],
			continueOnFail: true,
			cdn: [{ statusCode: 403, headers: { 'x-error-message': 'forbidden' } }, uploadOk('p2')],
		});
		const [output] = await node.execute.call(ctx);
		expect(output).toHaveLength(2);
		expect(output[0]).toEqual({
			json: {
				error: '上传失败：CDN 返回 HTTP 403，forbidden',
				description: expect.any(String),
			},
			pairedItem: { item: 0 },
		});
		expect(output[1]).toEqual({
			json: { message_id: '7225616052734251018' },
			pairedItem: { item: 1 },
		});
		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(ilinkRequests(httpRequestWithAuthentication, '/ilink/bot/sendmessage')).toHaveLength(1);
		expect(uploadBodyAt(httpRequestWithAuthentication, 1).rawsize).toBe(20);
	});
});
