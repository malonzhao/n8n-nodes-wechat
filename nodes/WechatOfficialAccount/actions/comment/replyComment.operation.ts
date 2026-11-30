import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { toIntegerFields } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '回复评论',
	value: 'replyComment',
	action: '回复评论',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/reply/add',
			body: {
				msg_data_id: '={{$parameter.msg_data_id}}',
				index: '={{$parameter.index}}',
				user_comment_id: '={{$parameter.user_comment_id}}',
				content: '={{$parameter.content}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '消息数据ID',
		name: 'msg_data_id',
		type: 'string',
		required: true,
		default: '',
		hint: '注意：是群发返回的msg_data_id',
	},
	{
		displayName: '图文索引',
		name: 'index',
		type: 'number',
		default: 0,
		hint: '注意：多图文时，用来指定第几篇图文，从0开始，不带默认操作该msg_data_id的第一篇图文',
	},
	{
		displayName: '评论ID',
		name: 'user_comment_id',
		type: 'string',
		required: true,
		default: '',
	},
	{
		displayName: '回复内容',
		name: 'content',
		type: 'string',
		required: true,
		default: '',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['replyComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	return {
		...options,
		body: toIntegerFields(
			ctx,
			options.body as IDataObject,
			{
				msg_data_id: '消息数据ID(msg_data_id)',
				index: '图文索引(index)',
				user_comment_id: '评论ID(user_comment_id)',
			},
			itemIndex,
		),
	};
};
