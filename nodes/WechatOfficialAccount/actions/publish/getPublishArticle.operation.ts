import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取已发布文章',
	value: 'getPublishArticle',
	action: '获取已发布文章',
	description: '只能获取已成功发布的文章',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/freepublish/getarticle',
			body: { article_id: '={{$parameter.article_id}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '文章ID(article_id)',
		name: 'article_id',
		type: 'string',
		default: '',
		required: true,
		hint: '发布成功后的 article_id，可在「查询发布状态」或「获取已发布文章列表」的响应中获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['publish'], operation: ['getPublishArticle'] } },
	properties,
);
