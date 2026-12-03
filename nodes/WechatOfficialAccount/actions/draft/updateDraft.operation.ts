import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest, isPlainObject } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { articlesProperty } from './articles';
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
	articlesProperty({ hint: '只填写一篇要更新的文章', thumbMediaIdRequired: false }),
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
