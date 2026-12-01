import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { isPlainObject, pruneEmpty } from '../../../../utils/WechatExecutor';

export const option: INodePropertyOptions = {
	name: '回复图文消息',
	value: 'respondNews',
	action: '回复图文消息',
	description:
		'须在 5 秒内应答上游 Wechat OfficialAccount Trigger 收到的这次消息，v2 Trigger 的「响应方式」需设为「被动回复」',
};

const properties: INodeProperties[] = [
	{
		displayName: '接收方(ToUserName)',
		name: 'ToUserName',
		type: 'string',
		default: '={{$json.fromusername}}',
		hint: '用户的 OpenID，默认取 Trigger 输出中的 fromusername',
		required: true,
	},
	{
		displayName: '发送方(FromUserName)',
		name: 'FromUserName',
		type: 'string',
		default: '={{$json.tousername}}',
		hint: '公众号的原始 ID，默认取 Trigger 输出中的 tousername',
		required: true,
	},
	{
		displayName: '创建时间(CreateTime)',
		name: 'CreateTime',
		type: 'hidden',
		default: '={{Math.round($now.toSeconds())}}',
		required: true,
	},
	{
		displayName: '消息类型(MsgType)',
		name: 'MsgType',
		type: 'hidden',
		default: 'news',
		required: true,
	},
	{
		displayName: '图文消息数(ArticleCount)',
		name: 'ArticleCount',
		type: 'hidden',
		default: '={{($parameter?.Articles?.item||[]).length}}',
	},
	{
		displayName: '文章列表(Articles)',
		name: 'Articles',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加文章' },
		placeholder: '添加文章',
		default: [{ Title: '', Description: '', PicUrl: '', Url: '' }],
		hint: '回复用户发来的文本、图片、语音、视频、图文、地理位置消息时只能回复 1 篇，其他场景最多 8 篇，超出部分不发送',
		options: [
			{
				displayName: '文章',
				name: 'item',
				values: [
					{
						displayName: '标题(Title)',
						name: 'Title',
						type: 'string',
						default: '',
					},
					{
						displayName: '描述(Description)',
						name: 'Description',
						type: 'string',
						default: '',
					},
					{
						displayName: '图片链接(PicUrl)',
						name: 'PicUrl',
						type: 'string',
						default: '',
						hint: '支持 JPG、PNG 格式，大图建议 360×200，小图建议 200×200',
					},
					{
						displayName: '跳转链接(Url)',
						name: 'Url',
						type: 'string',
						default: '',
						hint: '用户点击文章后打开的链接',
					},
				],
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondNews'] } },
	properties,
);

/** 读取图文消息参数中的文章列表，结构不符时返回空列表。 */
const readArticles = (ctx: IExecuteFunctions, itemIndex: number): unknown[] => {
	const articles: unknown = ctx.getNodeParameter('Articles', itemIndex, {});
	if (!isPlainObject(articles) || !Array.isArray(articles.item)) return [];
	return articles.item;
};

/** 构造图文回复的消息类型、文章数量与文章列表，剔除空字段与空文章。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const item = readArticles(ctx, itemIndex)
		.filter(isPlainObject)
		.map(({ Title, Description, PicUrl, Url }) => pruneEmpty({ Title, Description, PicUrl, Url }))
		.filter((article): article is IDataObject => article !== undefined);
	return pruneEmpty({
		MsgType: 'news',
		ArticleCount: item.length,
		Articles: { item },
	}) as IDataObject;
};
