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

const properties: INodeProperties[] = [msgDataIdProperty, indexProperty, userCommentIdProperty];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['deleteReplyComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	commentIntegerLabels,
);
