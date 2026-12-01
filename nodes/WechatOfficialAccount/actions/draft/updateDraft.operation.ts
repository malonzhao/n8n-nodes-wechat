import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest, isPlainObject } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { pruneCoverInfo } from './coverInfo';

export const option: INodePropertyOptions = {
	name: '更新草稿',
	value: 'updateDraft',
	action: '更新草稿',
	description: '每次只能更新草稿中的一篇文章',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/update',
			body: {
				media_id: '={{$parameter.media_id}}',
				index: '={{$parameter.index}}',
				articles: '={{$parameter.articles}}',
			},
		},
	},
};

const displayOptions = { show: { resource: ['draft'], operation: ['updateDraft'] } };

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID(media_id)',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		hint: '要更新的草稿的 media_id，可从「新增草稿」或「获取草稿列表」的响应中获得',
	},
	{
		displayName: '文章位置(index)',
		name: 'index',
		type: 'number',
		default: 0,
		hint: '要更新的文章在草稿中的位置，从 0 开始，0 表示第一篇；只有多图文草稿才需要填写',
	},
	{
		displayName: '图文素材集合(articles)',
		name: 'articles',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {
			articles: [
				{
					article_type: 'news',
					title: '',
					author: '',
					digest: '',
					content: '',
					content_source_url: '',
					thumb_media_id: '',
					need_open_comment: 0,
					only_fans_can_comment: 0,
					pic_crop_235_1: '',
					pic_crop_1_1: '',
				},
			],
		},
		hint: '只填写一篇要更新的文章',
		placeholder: '添加图文素材',
		options: [
			{
				displayName: '图文素材',
				name: 'articles',
				// eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
				values: [
					{
						displayName: '文章类型(article_type)',
						name: 'article_type',
						type: 'options',
						default: 'news',
						options: [
							{ name: '图文消息', value: 'news' },
							{ name: '图片消息', value: 'newspic' },
						],
					},
					{
						displayName: '标题(title)',
						name: 'title',
						type: 'string',
						default: '',
						required: true,
						displayOptions: { show: { article_type: ['news', 'newspic'] } },
						hint: '不超过 32 个字',
					},
					{
						displayName: '作者(author)',
						name: 'author',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '不超过 16 个字',
					},
					{
						displayName: '摘要(digest)',
						name: 'digest',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '不超过 120 个字，只有单图文消息才有摘要，多图文消息的摘要为空；不填时默认抓取正文前 54 个字',
					},
					{
						displayName: '消息内容(content)',
						name: 'content',
						type: 'string',
						default: '',
						required: true,
						displayOptions: { show: { article_type: ['news', 'newspic'] } },
						hint: '支持 HTML 标签，必须少于 2 万字符且小于 1MB，JS 会被去除；正文中的图片须使用「上传图文消息图片」返回的链接，外部图片链接会被过滤；图片消息只支持纯文本和商品等特殊标签，商品不超过 50 个',
					},
					{
						displayName: '原文地址(content_source_url)',
						name: 'content_source_url',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '点击「阅读原文」后跳转的链接，不超过 1KB',
					},
					{
						displayName: '封面媒体文件ID(thumb_media_id)',
						name: 'thumb_media_id',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '封面图片，必须是永久素材的 media_id，可从「上传永久素材」的响应中获得',
					},
					{
						displayName: '打开留言(need_open_comment)',
						name: 'need_open_comment',
						type: 'options',
						default: 0,
						displayOptions: { show: { article_type: ['news', 'newspic'] } },
						options: [
							{ name: '否', value: 0 },
							{ name: '是', value: 1 },
						],
					},
					{
						displayName: '仅关注用户可留言(only_fans_can_comment)',
						name: 'only_fans_can_comment',
						type: 'options',
						default: 0,
						displayOptions: { show: { article_type: ['news', 'newspic'] } },
						options: [
							{ name: '否', value: 0 },
							{ name: '是', value: 1 },
						],
					},
					{
						displayName: '消息封面裁剪为2.35:1规格坐标(pic_crop_235_1)',
						name: 'pic_crop_235_1',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '以封面图片左上角为 (0,0)、右下角为 (1,1) 建立坐标系，按 X1_Y1_X2_Y2 的格式填写裁剪区域左上角与右下角的坐标，每个坐标最多保留 6 位小数，例如 0.1945_0_1_0.5236；官方现行文档已不再列出该字段',
					},
					{
						displayName: '消息封面裁剪为1:1规格坐标(pic_crop_1_1)',
						name: 'pic_crop_1_1',
						type: 'string',
						default: '',
						displayOptions: { show: { article_type: ['news'] } },
						hint: '按 1:1 裁剪，坐标格式同「消息封面裁剪为2.35:1规格坐标(pic_crop_235_1)」；官方现行文档已不再列出该字段',
					},
					{
						displayName: '图片信息(image_info)',
						name: 'image_info',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						default: { image_list: [{ image_media_id: '' }] },
						required: true,
						displayOptions: { show: { article_type: ['newspic'] } },
						hint: '最多 20 张，第一张为封面图',
						placeholder: '添加图片信息',
						options: [
							{
								displayName: '图片列表',
								name: 'image_list',
								values: [
									{
										displayName: '图片媒体文件ID(image_media_id)',
										name: 'image_media_id',
										type: 'string',
										required: true,
										default: '',
										hint: '必须是永久素材的 media_id，可从「上传永久素材」的响应中获得',
									},
								],
							},
						],
					},
					{
						displayName: '封面信息(cover_info)',
						name: 'cover_info',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						default: { crop_percent_list: [{ ratio: '1_1', x1: '', y1: '', x2: '', y2: '' }] },
						displayOptions: { show: { article_type: ['newspic'] } },
						hint: '以图片左上角为 (0,0)、右下角为 (1,1) 建立坐标系，填写裁剪区域左上角与右下角的坐标',
						placeholder: '添加封面信息',
						options: [
							{
								displayName: '封面裁剪信息',
								name: 'crop_percent_list',
								// eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
								values: [
									{
										displayName: '裁剪比例(ratio)',
										name: 'ratio',
										type: 'options',
										default: '1_1',
										options: [
											{ name: '1:1', value: '1_1' },
											{ name: '16:9', value: '16_9' },
											{ name: '2.35:1', value: '2.35_1' },
										],
									},
									{ displayName: '左上角坐标X值(x1)', name: 'x1', type: 'string', default: '' },
									{ displayName: '左上角坐标Y值(y1)', name: 'y1', type: 'string', default: '' },
									{ displayName: '右下角坐标X值(x2)', name: 'x2', type: 'string', default: '' },
									{ displayName: '右下角坐标Y值(y2)', name: 'y2', type: 'string', default: '' },
								],
							},
						],
					},
					{
						displayName: '商品信息(product_info)',
						name: 'product_info',
						type: 'collection',
						default: { footer_product_info: { product_key: '' } },
						displayOptions: { show: { article_type: ['newspic'] } },
						options: [
							{
								displayName: '文末的商品相关信息(footer_product_info)',
								name: 'footer_product_info',
								type: 'collection',
								default: { product_key: '' },
								options: [
									{
										displayName: '商品Key(product_key)',
										name: 'product_key',
										type: 'string',
										default: '',
									},
								],
							},
						],
					},
				],
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(displayOptions, properties);

/** v2 按 routing 取参后校验只填写了一篇文章，并以单个对象发送且剔除坐标不完整的封面裁剪项。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	const articles = isPlainObject(body.articles)
		? [body.articles]
		: Array.isArray(body.articles)
			? body.articles
			: [];
	if (!articles.length) {
		throw new NodeOperationError(ctx.getNode(), '更新草稿时没有填写「图文素材集合(articles)」', {
			itemIndex,
			description: '请在「图文素材集合(articles)」中添加一篇要更新的文章',
		});
	}
	if (articles.length > 1) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「更新草稿」每次只能更新一篇文章，「图文素材集合(articles)」中填写了 ${articles.length} 篇`,
			{
				itemIndex,
				description:
					'请只保留一篇文章，并用「文章位置(index)」指定要更新的位置；需要更新多篇时，请为每篇文章各执行一次',
			},
		);
	}
	return { ...options, body: { ...body, articles: pruneCoverInfo(articles[0]) as IDataObject } };
};
