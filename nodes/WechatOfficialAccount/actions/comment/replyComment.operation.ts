import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { integerFieldsRequest } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import {
	commentIntegerLabels,
	indexProperty,
	msgDataIdProperty,
	userCommentIdProperty,
} from './fields';

export const option: INodePropertyOptions = {
	name: '回复留言',
	value: 'replyComment',
	action: '回复留言',
	description: '每条留言只能回复一次，留言已有回复时接口会拒绝',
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
	msgDataIdProperty,
	indexProperty,
	userCommentIdProperty,
	{
		displayName: '回复内容(content)',
		name: 'content',
		type: 'string',
		required: true,
		default: '',
		hint: '回复的文字，不能为空，超出长度上限时接口会拒绝',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['replyComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	commentIntegerLabels,
);
