import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { toInteger } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '删除已发布文章',
	value: 'deletePublish',
	action: '删除已发布文章',
	description: '删除后不可恢复',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/freepublish/delete',
			body: { article_id: '={{$parameter.article_id}}', index: '={{$parameter.index}}' },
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
	{
		displayName: '删除范围',
		name: 'deleteScope',
		type: 'options',
		default: 'article',
		options: [
			{ name: '指定文章', value: 'article' },
			{ name: '全部文章', value: 'all' },
		],
		displayOptions: { show: { '@version': [2] } },
	},
	{
		displayName: '文章位置(index)',
		name: 'index',
		type: 'number',
		default: 0,
		hint: '要删除的文章在这次发布中的位置，第一篇为 1；填 0 会删除这次发布的全部文章',
		displayOptions: { show: { '@version': [1] } },
	},
	{
		displayName: '文章位置(index)',
		name: 'index',
		type: 'number',
		required: true,
		default: 1,
		typeOptions: { minValue: 1 },
		hint: '要删除的文章在这次发布中的位置，第一篇为 1',
		displayOptions: { show: { '@version': [2], deleteScope: ['article'] } },
	},
	{
		displayName: '将删除这次发布的全部文章，且不可恢复',
		name: 'deleteAllNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { '@version': [2], deleteScope: ['all'] } },
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['publish'], operation: ['deletePublish'] } },
	properties,
);

/** v2 按删除范围发送 index：全部文章时为 0，指定文章时为不小于 1 的文章位置。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	const deleteScope = ctx.getNodeParameter('deleteScope', itemIndex, 'article') as string;
	if (deleteScope === 'all') return { ...options, body: { ...body, index: 0 } };
	const index = toInteger(ctx, body.index, '文章位置(index)', itemIndex);
	if (index === undefined || index < 1) {
		throw new NodeOperationError(
			ctx.getNode(),
			`删除范围为「指定文章」时，「文章位置(index)」必须不小于 1：${String(body.index ?? '')}`,
			{
				itemIndex,
				description:
					'文章位置从 1 开始，第一篇为 1；要删除这次发布的全部文章，请把「删除范围」选为「全部文章」',
			},
		);
	}
	return { ...options, body: { ...body, index } };
};
