import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import * as draft from '../../../nodes/WechatOfficialAccount/actions/draft';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	findNestedProperty,
	findProperty,
	nodeProperties,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

describe('公众号草稿管理：删除草稿的请求方式（v1 与 v2 共用）', () => {
	it.each([1, 2])('v%d 以 POST 请求，media_id 放在 body 中，qs 为空对象', async (version) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: version,
			parameters: { resource: 'draft', operation: 'deleteDraft', media_id: 'MEDIA_ID' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/draft/delete',
				qs: {},
				body: { media_id: 'MEDIA_ID' },
			},
		]);
	});
});

describe('公众号草稿管理：必填字段（v1 与 v2 共用）', () => {
	it('更新草稿的媒体文件ID 为必填', () => {
		expect(findProperty('draft', 'updateDraft', 'media_id').required).toBe(true);
	});

	it('新增草稿中图文消息的封面媒体文件ID 为必填，且只在图文消息下显示', () => {
		const articles = findProperty('draft', 'createDraft', 'articles');
		const thumb = findNestedProperty(articles, 'thumb_media_id');
		expect(thumb).toMatchObject({
			required: true,
			displayOptions: { show: { article_type: ['news'] } },
		});
	});
});

describe('公众号草稿管理：删除孤立的 getProductionDom', () => {
	it('草稿资源不再导出 getProductionDom，操作选项中也没有它', () => {
		expect(draft).not.toHaveProperty('getProductionDom');
		const operation = nodeProperties.find(
			(property: INodeProperties) =>
				property.name === 'operation' && property.displayOptions?.show?.resource?.includes('draft'),
		);
		const values = (operation?.options as INodePropertyOptions[]).map((option) => option.value);
		expect(values).not.toContain('getProductionDom');
		expect(new Set(values).size).toBe(values.length);
	});
});

describe('公众号 v2 草稿管理：逐项执行与报错', () => {
	it('删除草稿时 2 个 item 按各自的媒体文件ID 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'draft', operation: 'deleteDraft' },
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

	it('删除草稿时 errcode 不为 0 抛 NodeApiError；v1 收到同样的响应时原样输出', async () => {
		const response = { errcode: 40007, errmsg: 'invalid media_id' };
		const v2 = createOfficialAccountContext({
			parameters: { resource: 'draft', operation: 'deleteDraft', media_id: 'bad' },
			httpRequestWithAuthentication: respond(response),
		});
		const v1 = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'draft', operation: 'deleteDraft', media_id: 'bad' },
			httpRequestWithAuthentication: respond(response),
		});

		const error = await run(v2.ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=40007，errmsg=invalid media_id');
		await expect(run(v1.ctx)).resolves.toEqual([[{ json: response, binary: {} }]]);
	});
});

/** 表单中一篇图文消息的默认填写，标题与正文由用例覆盖。 */
const newsArticle = (overrides: IDataObject = {}): IDataObject => ({
	article_type: 'news',
	title: '标题',
	author: '',
	digest: '',
	content: '正文',
	content_source_url: '',
	thumb_media_id: 'THUMB',
	need_open_comment: 0,
	only_fans_can_comment: 0,
	pic_crop_235_1: '',
	pic_crop_1_1: '',
	...overrides,
});

/** 表单中一篇图片消息的填写，封面裁剪项由用例给出。 */
const newspicArticle = (cropList: IDataObject[], overrides: IDataObject = {}): IDataObject => ({
	article_type: 'newspic',
	title: '图片标题',
	content: '图片正文',
	need_open_comment: 0,
	only_fans_can_comment: 0,
	image_info: { image_list: [{ image_media_id: 'IMG1' }] },
	cover_info: { crop_percent_list: cropList },
	...overrides,
});

/** 图片消息剔除空字段、且不带 cover_info 时发出的内容。 */
const sentNewspic = (overrides: IDataObject = {}): IDataObject => ({
	article_type: 'newspic',
	title: '图片标题',
	content: '图片正文',
	need_open_comment: 0,
	only_fans_can_comment: 0,
	image_info: { image_list: [{ image_media_id: 'IMG1' }] },
	...overrides,
});

/** 保留默认比例 1:1、坐标留空的封面裁剪项。 */
const emptyCrop = { ratio: '1_1', x1: '', y1: '', x2: '', y2: '' };

describe('公众号 v2 草稿管理：更新草稿的文章结构', () => {
	it('只填写一篇文章时，articles 以对象发送，并保留 media_id 与 index', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 0,
				articles: { articles: [newsArticle({ title: '新标题' })] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/draft/update',
				qs: {},
				body: {
					media_id: 'MEDIA_ID',
					index: 0,
					articles: {
						article_type: 'news',
						title: '新标题',
						content: '正文',
						thumb_media_id: 'THUMB',
						need_open_comment: 0,
						only_fans_can_comment: 0,
					},
				},
			},
		]);
	});

	it('填写了两篇文章时在本地报错，说明每次只能更新一篇，且没有发出请求', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 0,
				articles: { articles: [newsArticle({ title: '一' }), newsArticle({ title: '二' })] },
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(
			'「更新草稿」每次只能更新一篇文章，「图文素材集合(articles)」中填写了 2 篇',
		);
		expect(error.context.itemIndex).toBe(0);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it.each([
		['图文素材集合为空对象', {}],
		['图文素材集合为空数组', { articles: [] }],
	])('%s时在本地报错，提示填写一篇文章，且没有发出请求', async (_, articles) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 0,
				articles,
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('更新草稿时没有填写「图文素材集合(articles)」');
		expect(error.description).toBe('请在「图文素材集合(articles)」中添加一篇要更新的文章');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('更新为图片消息且封面裁剪项坐标留空时，articles 对象中不包含 cover_info', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 1,
				articles: { articles: [newspicArticle([emptyCrop])] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			media_id: 'MEDIA_ID',
			index: 1,
			articles: sentNewspic(),
		});
	});

	it('更新草稿时只保留坐标完整的封面裁剪项', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const complete = { ratio: '16_9', x1: '0', y1: '0', x2: '1', y2: '0.5625' };
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 0,
				articles: {
					articles: [
						newspicArticle([{ ratio: '1_1', x1: '0', y1: '0', x2: '1', y2: '' }, complete]),
					],
				},
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).articles).toEqual(
			sentNewspic({ cover_info: { crop_percent_list: [complete] } }),
		);
	});
});

describe('公众号 v2 草稿管理：新增草稿的封面裁剪信息', () => {
	it('封面裁剪项保留默认比例 1:1、坐标留空时，这篇文章不包含 cover_info', async () => {
		const httpRequestWithAuthentication = respond({ media_id: 'NEW_MEDIA' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'createDraft',
				articles: { articles: [newspicArticle([emptyCrop])] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/draft/add',
				qs: {},
				body: { articles: [sentNewspic()] },
			},
		]);
	});

	it.each([
		['字符串', { x1: '0', y1: '0', x2: '1', y2: '1' }],
		['数值', { x1: 0, y1: 0, x2: 1, y2: 1 }],
	])('四个坐标以%s填为 0、0、1、1 时，crop_percent_list 包含该裁剪项', async (_, coordinates) => {
		const httpRequestWithAuthentication = respond({ media_id: 'NEW_MEDIA' });
		const crop = { ratio: '1_1', ...coordinates };
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'createDraft',
				articles: { articles: [newspicArticle([crop])] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			articles: [sentNewspic({ cover_info: { crop_percent_list: [crop] } })],
		});
	});

	it('逐篇剔除缺少任一坐标的裁剪项，其他文章与字段不受影响', async () => {
		const httpRequestWithAuthentication = respond({ media_id: 'NEW_MEDIA' });
		const complete = { ratio: '2.35_1', x1: '0.1945', y1: '0', x2: '1', y2: '0.5236' };
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'draft',
				operation: 'createDraft',
				articles: {
					articles: [
						newsArticle(),
						newspicArticle([{ ratio: '1_1', x1: '0', y1: '0', x2: '1' }, complete]),
						newspicArticle([{ ratio: '16_9', x1: '', y1: '0', x2: '1', y2: '1' }], {
							title: '第三篇',
						}),
					],
				},
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			articles: [
				{
					article_type: 'news',
					title: '标题',
					content: '正文',
					thumb_media_id: 'THUMB',
					need_open_comment: 0,
					only_fans_can_comment: 0,
				},
				sentNewspic({ cover_info: { crop_percent_list: [complete] } }),
				sentNewspic({ title: '第三篇' }),
			],
		});
	});
});

describe('公众号 v1 草稿管理：新增与更新草稿按原样发送', () => {
	it('新增草稿时坐标留空的封面裁剪项与空字段照常发送', async () => {
		const httpRequestWithAuthentication = respond({ media_id: 'NEW_MEDIA' });
		const article = newspicArticle([emptyCrop]);
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'draft',
				operation: 'createDraft',
				articles: { articles: [article] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/draft/add',
				qs: {},
				body: { articles: [article] },
			},
		]);
	});

	it('更新草稿时 articles 仍以数组发送，填写两篇也不在本地报错', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const articles = [newsArticle({ title: '一' }), newspicArticle([emptyCrop])];
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'draft',
				operation: 'updateDraft',
				media_id: 'MEDIA_ID',
				index: 0,
				articles: { articles },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/draft/update',
				qs: {},
				body: { media_id: 'MEDIA_ID', index: 0, articles },
			},
		]);
	});
});

describe('公众号 v2 草稿管理：新增与更新草稿的逐项执行与报错', () => {
	it('新增草稿时 2 个 item 各自清理封面裁剪项，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond({ media_id: 'M1' }, { media_id: 'M2' });
		const crop = { ratio: '1_1', x1: '0', y1: '0', x2: '1', y2: '1' };
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'draft', operation: 'createDraft' },
			itemParameters: [
				{ articles: { articles: [newspicArticle([emptyCrop])] } },
				{ articles: { articles: [newspicArticle([crop])] } },
			],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ articles: [sentNewspic()] },
			{ articles: [sentNewspic({ cover_info: { crop_percent_list: [crop] } })] },
		]);
		expect(result).toEqual([
			[
				{ json: { media_id: 'M1' }, pairedItem: { item: 0 } },
				{ json: { media_id: 'M2' }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('更新草稿时第 2 个 item 填写了两篇文章，开启出错时继续后只为第 1 个 item 发出请求', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'draft', operation: 'updateDraft', media_id: 'MEDIA_ID', index: 0 },
			itemParameters: [
				{ articles: { articles: [newsArticle()] } },
				{ articles: { articles: [newsArticle(), newsArticle()] } },
			],
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(output).toEqual([
			{ json: { errcode: 0, errmsg: 'ok' }, pairedItem: { item: 0 } },
			{
				json: {
					error: '「更新草稿」每次只能更新一篇文章，「图文素材集合(articles)」中填写了 2 篇',
					description:
						'请只保留一篇文章，并用「文章位置(index)」指定要更新的位置；需要更新多篇时，请为每篇文章各执行一次',
				},
				pairedItem: { item: 1 },
			},
		]);
	});

	it.each(['createDraft', 'updateDraft'])(
		'%s 的 errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg',
		async (operation) => {
			const httpRequestWithAuthentication = respond({ errcode: 53404, errmsg: 'not allowed' });
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: 'draft',
					operation,
					media_id: 'MEDIA_ID',
					index: 0,
					articles: { articles: [newsArticle()] },
				},
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeApiError);
			expect(error.message).toBe('微信公众号接口返回错误：errcode=53404，errmsg=not allowed');
		},
	);
});
