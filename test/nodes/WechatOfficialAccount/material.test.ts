import FormData from 'form-data';
import { IDataObject, INodePropertyOptions, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { getErrcodeHint } from '../../../nodes/WechatOfficialAccount/GenericFunctions';
import { binaryItem } from '../../helpers/fakeExecuteFunctions';
import {
	createOfficialAccountContext,
	findProperty,
	freshCredential,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

describe('公众号素材管理：临时素材的上传类型（v1 与 v2 共用）', () => {
	it('类型选项包含图片、语音、视频与缩略图，news 选项保留且 hint 注明接口不支持图文', () => {
		const type = findProperty('material', 'uploadTempMedia', 'type');
		const options = type.options as INodePropertyOptions[];
		expect(options.map((option) => option.value)).toEqual([
			'image',
			'voice',
			'video',
			'thumb',
			'news',
		]);
		expect(options).toContainEqual(expect.objectContaining({ name: '缩略图', value: 'thumb' }));
		expect(type.default).toBe('image');
		expect(type.hint).toContain('临时素材接口不支持图文');
	});

	it.each([1, 2])(
		'v%d 选择缩略图时 qs 中 type 为 thumb，以 multipart 上传文件',
		async (version) => {
			const httpRequestWithAuthentication = respond({
				type: 'thumb',
				thumb_media_id: 'T-1',
				created_at: 1,
			});
			const { ctx } = createOfficialAccountContext({
				typeVersion: version,
				parameters: {
					resource: 'material',
					operation: 'uploadTempMedia',
					type: 'thumb',
					mediaBINARY_PROPERTY_NAME: 'data',
				},
				items: [
					binaryItem('data', Buffer.from('JPG'), { fileName: 'a.jpg', mimeType: 'image/jpeg' }),
				],
				httpRequestWithAuthentication,
			});

			await run(ctx);

			const [options] = sent(httpRequestWithAuthentication);
			expect(options).toMatchObject({
				method: 'POST',
				url: '/cgi-bin/media/upload',
				qs: { type: 'thumb' },
			});
			expect(options.body).toBeInstanceOf(FormData);
		},
	);
});

/** 按媒体文件ID 操作素材的 4 个操作。 */
const MEDIA_ID_OPERATIONS = ['getMaterial', 'deleteMaterial', 'getMedia', 'getHDVoice'];

describe('公众号素材管理：必填字段（v1 与 v2 共用）', () => {
	it.each(MEDIA_ID_OPERATIONS)('%s 的媒体文件ID 为必填', (operation) => {
		expect(findProperty('material', operation, 'media_id').required).toBe(true);
	});
});

describe('公众号 v2 素材管理：逐项执行与报错', () => {
	it('删除永久素材时 2 个 item 按各自的媒体文件ID 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'deleteMaterial' },
			itemParameters: [{ media_id: 'M1' }, { media_id: 'M2' }],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ media_id: 'M1' },
			{ media_id: 'M2' },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('上传临时素材时 errcode 不为 0 抛 NodeApiError；v1 收到同样的响应时原样输出', async () => {
		const response = { errcode: 40004, errmsg: 'invalid media type' };
		const parameters = {
			resource: 'material',
			operation: 'uploadTempMedia',
			type: 'news',
			mediaBINARY_PROPERTY_NAME: 'data',
		};
		const items = [
			binaryItem('data', Buffer.from('X'), { fileName: 'a.jpg', mimeType: 'image/jpeg' }),
		];
		const v2 = createOfficialAccountContext({
			parameters,
			items,
			httpRequestWithAuthentication: respond(response),
		});
		const v1 = createOfficialAccountContext({
			typeVersion: 1,
			parameters,
			items,
			httpRequestWithAuthentication: respond(response),
		});

		const error = await run(v2.ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40004，errmsg=invalid media type');
		await expect(run(v1.ctx)).resolves.toEqual([[{ json: response, binary: {} }]]);
	});
});

/** 缺少二进制数据时的报错信息。 */
const missingBinary = (field: string) => `输入 item 中没有「二进制字段」指定的二进制数据：${field}`;

/** 只有 JSON、没有二进制数据的输入 item。 */
const jsonOnlyItem = { json: { title: 'x' } };

describe('公众号 v2 素材管理：上传前校验二进制字段', () => {
	it('上传图文消息图片时输入 item 没有二进制数据，凭证已过期也不发出任何请求', async () => {
		const httpRequestWithAuthentication = jest.fn();
		const httpRequest = jest.fn();
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'uploadImage',
				mediaBINARY_PROPERTY_NAME: 'data',
			},
			items: [jsonOnlyItem],
			credentials: {
				wechatOfficialAccountApi: { ...freshCredential(), sessionToken: '', expiresAt: 0 },
			},
			httpRequestWithAuthentication,
			httpRequest,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(missingBinary('data'));
		expect(error.message).toContain('「二进制字段」');
		expect(error.description).toContain('输入面板');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('上传临时素材时二进制数据在 file 中而「二进制字段」为 data，报错指明 data 且不发请求', async () => {
		const httpRequestWithAuthentication = jest.fn();
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'uploadTempMedia',
				type: 'image',
				mediaBINARY_PROPERTY_NAME: 'data',
			},
			items: [
				binaryItem('file', Buffer.from('JPG'), { fileName: 'a.jpg', mimeType: 'image/jpeg' }),
			],
			httpRequestWithAuthentication,
		});

		await expect(run(ctx)).rejects.toThrow(missingBinary('data'));
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('上传永久素材开启出错时继续，3 个 item 中第 2 个缺少二进制数据，只发出 2 次上传请求', async () => {
		const httpRequestWithAuthentication = respond(
			{ media_id: 'P-1', url: 'https://mmbiz.qpic.cn/1' },
			{ media_id: 'P-3', url: 'https://mmbiz.qpic.cn/3' },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'createMaterial',
				type: 'image',
				mediaBINARY_PROPERTY_NAME: 'data',
				description: {},
			},
			items: [
				binaryItem('data', Buffer.from('A'), { fileName: 'a.jpg', mimeType: 'image/jpeg' }),
				jsonOnlyItem,
				binaryItem('data', Buffer.from('C'), { fileName: 'c.jpg', mimeType: 'image/jpeg' }),
			],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(output).toEqual([
			{ json: { media_id: 'P-1', url: 'https://mmbiz.qpic.cn/1' }, pairedItem: { item: 0 } },
			{
				json: {
					error: missingBinary('data'),
					description: '请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「二进制字段」',
				},
				pairedItem: { item: 1 },
			},
			{ json: { media_id: 'P-3', url: 'https://mmbiz.qpic.cn/3' }, pairedItem: { item: 2 } },
		]);
	});

	it('上传图文消息图片的「二进制字段」为空时报不能为空，凭证已过期也不发出任何请求', async () => {
		const httpRequestWithAuthentication = jest.fn();
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'uploadImage', mediaBINARY_PROPERTY_NAME: '' },
			items: [
				binaryItem('data', Buffer.from('JPG'), { fileName: 'a.jpg', mimeType: 'image/jpeg' }),
			],
			credentials: {
				wechatOfficialAccountApi: { ...freshCredential(), sessionToken: '', expiresAt: 0 },
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二进制字段」不能为空');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('v1 第 0 个 item 缺少二进制数据时不经过新校验，仍由 n8n 的 assertBinaryData 报错', async () => {
		const httpRequestWithAuthentication = jest.fn();
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'material',
				operation: 'uploadImage',
				mediaBINARY_PROPERTY_NAME: 'data',
			},
			items: [jsonOnlyItem],
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error.message).toBe('No binary data property "data" exists on item!');
		expect(error.message).not.toContain('二进制字段');
		expect(ctx.helpers.assertBinaryData).toHaveBeenCalledWith(0, 'data');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

/** 取出 multipart 请求体的文本。 */
const multipartOf = (options: IDataObject) => (options.body as FormData).getBuffer().toString();

/** 「上传图文消息图片」的参数。 */
const UPLOAD_IMAGE = {
	resource: 'material',
	operation: 'uploadImage',
	mediaBINARY_PROPERTY_NAME: 'data',
};

/** 带指定文件名与内容的 jpg 输入 item。 */
const jpgItem = (name: string) =>
	binaryItem('data', Buffer.from(`JPG-${name}`), {
		fileName: `${name}.jpg`,
		mimeType: 'image/jpeg',
	});

describe('公众号 v2 素材管理：上传失败的排查提示', () => {
	it('上传图文消息图片返回 40137 时，错误信息含 errcode 与 errmsg，说明提到 jpg、png', async () => {
		const { ctx } = createOfficialAccountContext({
			parameters: UPLOAD_IMAGE,
			items: [
				binaryItem('data', Buffer.from('TEXT'), { fileName: 'a.txt', mimeType: 'text/plain' }),
			],
			httpRequestWithAuthentication: respond({ errcode: 40137, errmsg: 'invalid image format' }),
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'微信公众号接口返回错误：errcode=40137，errmsg=invalid image format',
		);
		expect(error.description).toBe(getErrcodeHint(40137, { resource: 'material' }));
		expect(error.description).toContain('不是有效图片');
		expect(error.description).toContain('jpg、png');
	});

	it('上传永久素材返回 40113 时，说明提示核对文件格式与扩展名', async () => {
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'createMaterial',
				type: 'voice',
				mediaBINARY_PROPERTY_NAME: 'data',
				description: {},
			},
			items: [binaryItem('data', Buffer.from('X'), { fileName: 'a.ogg', mimeType: 'audio/ogg' })],
			httpRequestWithAuthentication: respond({ errcode: 40113, errmsg: 'unsupported file type' }),
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'微信公众号接口返回错误：errcode=40113，errmsg=unsupported file type',
		);
		expect(error.description).toContain('文件格式');
		expect(error.description).toContain('扩展名');
	});

	it('开启出错时继续，3 个 item 上传图文消息图片，第 2 个返回 40137，只有它输出错误与提示', async () => {
		const httpRequestWithAuthentication = respond(
			{ url: 'https://mmbiz.qpic.cn/1' },
			{ errcode: 40137, errmsg: 'invalid image format' },
			{ url: 'https://mmbiz.qpic.cn/3' },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: UPLOAD_IMAGE,
			items: [jpgItem('a'), jpgItem('b'), jpgItem('c')],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(output).toEqual([
			{ json: { url: 'https://mmbiz.qpic.cn/1' }, pairedItem: { item: 0 } },
			{
				json: {
					error: '微信公众号接口返回错误：errcode=40137，errmsg=invalid image format',
					description: getErrcodeHint(40137, { resource: 'material' }),
				},
				pairedItem: { item: 1 },
			},
			{ json: { url: 'https://mmbiz.qpic.cn/3' }, pairedItem: { item: 2 } },
		]);
	});

	it('通用接口返回 40005 时只展示 errcode 与 errmsg，不附带素材管理的上传提示', async () => {
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'generic',
				operation: 'request',
				method: 'GET',
				path: '/cgi-bin/media/upload',
				queryParameters: {},
			},
			httpRequestWithAuthentication: respond({ errcode: 40005, errmsg: 'invalid file type' }),
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40005，errmsg=invalid file type');
		expect(error.description ?? undefined).toBeUndefined();
		expect(getErrcodeHint(40005, { resource: 'material' })).toBeTruthy();
	});

	it('v1 上传收到 40137 时原样输出接口返回的 JSON，不报错也不附带提示', async () => {
		const response = { errcode: 40137, errmsg: 'invalid image format' };
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: UPLOAD_IMAGE,
			items: [jpgItem('a')],
			httpRequestWithAuthentication: respond(response),
		});

		await expect(run(ctx)).resolves.toEqual([[{ json: response, binary: {} }]]);
	});
});

describe('公众号 v2 素材管理：批量上传图文消息图片（issue #11 回归）', () => {
	it('3 个各带不同文件的 item 按顺序发出 3 次请求，每次上传对应 item 的文件，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ url: 'https://mmbiz.qpic.cn/a' },
			{ url: 'https://mmbiz.qpic.cn/b' },
			{ url: 'https://mmbiz.qpic.cn/c' },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: UPLOAD_IMAGE,
			items: [jpgItem('a'), jpgItem('b'), jpgItem('c')],
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		const requests = sent(httpRequestWithAuthentication);
		expect(requests).toHaveLength(3);
		requests.forEach((options, index) => {
			const name = ['a', 'b', 'c'][index];
			expect(options).toMatchObject({ method: 'POST', url: '/cgi-bin/media/uploadimg' });
			const multipart = multipartOf(options);
			expect(multipart).toContain(`name="media"; filename="${name}.jpg"`);
			expect(multipart).toContain(`JPG-${name}`);
			for (const other of ['a', 'b', 'c'].filter((value) => value !== name)) {
				expect(multipart).not.toContain(`JPG-${other}`);
			}
		});
		expect(output).toEqual([
			{ json: { url: 'https://mmbiz.qpic.cn/a' }, pairedItem: { item: 0 } },
			{ json: { url: 'https://mmbiz.qpic.cn/b' }, pairedItem: { item: 1 } },
			{ json: { url: 'https://mmbiz.qpic.cn/c' }, pairedItem: { item: 2 } },
		]);
	});
});

describe('公众号 v2 素材管理：参数值为 null', () => {
	it('删除永久素材的媒体文件ID 求值为 null 时照常请求，接口返回 errcode 时抛 NodeApiError', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 40007, errmsg: 'invalid media_id' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'material', operation: 'deleteMaterial', media_id: null },
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ media_id: null },
		]);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40007，errmsg=invalid media_id');
	});

	it('上传永久素材的描述中标题求值为 null 时照常上传，并输出接口结果', async () => {
		const response = { media_id: 'V-1', url: '' };
		const httpRequestWithAuthentication = respond(response);
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'createMaterial',
				type: 'video',
				mediaBINARY_PROPERTY_NAME: 'data',
				description: { title: null, introduction: '简介' },
			},
			items: [binaryItem('data', Buffer.from('MP4'), { fileName: 'v.mp4', mimeType: 'video/mp4' })],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		const [options] = sent(httpRequestWithAuthentication);
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/material/add_material',
			qs: { type: 'video' },
		});
		const multipart = multipartOf(options);
		expect(multipart).toContain('name="media"; filename="v.mp4"');
		expect(multipart).toContain('{"title":null,"introduction":"简介"}');
		expect(result).toEqual([[{ json: response, pairedItem: { item: 0 } }]]);
	});

	it('上传图文消息图片的「二进制字段」求值为 null 时报不能为空，凭证已过期也不发出任何请求', async () => {
		const httpRequestWithAuthentication = jest.fn();
		const httpRequest = jest.fn();
		const { ctx } = createOfficialAccountContext({
			parameters: { ...UPLOAD_IMAGE, mediaBINARY_PROPERTY_NAME: null },
			items: [jpgItem('a')],
			credentials: {
				wechatOfficialAccountApi: { ...freshCredential(), sessionToken: '', expiresAt: 0 },
			},
			httpRequestWithAuthentication,
			httpRequest,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二进制字段」不能为空');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest).not.toHaveBeenCalled();
	});
});
