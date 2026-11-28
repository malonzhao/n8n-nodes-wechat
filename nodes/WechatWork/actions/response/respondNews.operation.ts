import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';

/** 被动回复图文消息允许的文章数量上限。 */
export const MAX_REPLY_ARTICLES = 8;

export const option: INodePropertyOptions = {
	name: '回复图文',
	value: 'respondNews',
	action: '被动回复图文消息',
};

const properties: INodeProperties[] = [
	{
		displayName: '文章列表',
		name: 'newsArticles',
		type: 'fixedCollection',
		placeholder: '添加文章',
		default: {},
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加文章', sortable: true },
		hint: '支持 1 到 8 篇文章',
		options: [
			{
				displayName: '文章',
				name: 'article',
				values: [
					{
						displayName: '标题(Title)',
						name: 'title',
						type: 'string',
						default: '',
						required: true,
						hint: '不超过 128 个字节，超过会自动截断',
					},
					{
						displayName: '描述(Description)',
						name: 'description',
						type: 'string',
						default: '',
						hint: '不超过 512 个字节，超过会自动截断',
					},
					{
						displayName: '图片链接(PicUrl)',
						name: 'picUrl',
						type: 'string',
						default: '',
						hint: '支持 JPG、PNG 格式，较好的效果为大图 1068*455，小图 150*150',
					},
					{
						displayName: '跳转链接(Url)',
						name: 'url',
						type: 'string',
						default: '',
						hint: '点击文章后跳转的链接',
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

/** 构造图文回复的消息类型、文章数量与文章列表，数量不在 1 到 8 篇时报错。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const { article = [] } = ctx.getNodeParameter('newsArticles', itemIndex, {}) as {
		article?: IDataObject[];
	};
	if (article.length < 1 || article.length > MAX_REPLY_ARTICLES) {
		throw new NodeOperationError(
			ctx.getNode(),
			`图文消息需要 1 到 ${MAX_REPLY_ARTICLES} 篇文章，当前为 ${article.length} 篇`,
			{ itemIndex },
		);
	}
	return {
		MsgType: 'news',
		ArticleCount: article.length,
		Articles: {
			item: article.map(({ title = '', description = '', picUrl = '', url = '' }) => ({
				Title: String(title),
				Description: String(description),
				PicUrl: String(picUrl),
				Url: String(url),
			})),
		},
	};
};
