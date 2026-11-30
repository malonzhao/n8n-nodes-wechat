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
	name: '删除留言回复',
	value: 'deleteReplyComment',
	action: '删除留言回复',
	description: '只删除公众号对留言的回复，不删除留言本身',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/reply/delete',
			body: {
				msg_data_id: '={{$parameter.msg_data_id}}',
				index: '={{$parameter.index}}',
				user_comment_id: '={{$parameter.user_comment_id}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '消息数据ID(msg_data_id)',
		name: 'msg_data_id',
		type: 'string',
		required: true,
		default: '',
		hint: '群发消息接口返回的 msg_data_id',
	},
	{
		displayName: '图文索引(index)',
		name: 'index',
		type: 'number',
		default: 0,
		hint: '多图文消息中要操作的文章序号，从 0 开始，0 表示第一篇',
	},
	{
		displayName: '留言ID(user_comment_id)',
		name: 'user_comment_id',
		type: 'string',
		required: true,
		default: '',
		hint: '「获取文章留言列表」输出的 comment 中的 user_comment_id',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['deleteReplyComment'] } },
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
				user_comment_id: '留言ID(user_comment_id)',
			},
			itemIndex,
		),
	};
};
