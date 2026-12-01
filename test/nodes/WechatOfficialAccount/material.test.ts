import FormData from 'form-data';
import { INodePropertyOptions, NodeApiError } from 'n8n-workflow';
import { binaryItem } from '../../helpers/fakeExecuteFunctions';
import {
	createOfficialAccountContext,
	findProperty,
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
