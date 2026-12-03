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
	name: '标记留言精选',
	value: 'electComment',
	action: '标记留言精选',
	description: '精选留言数达到上限或留言已被用户删除时无法标记',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/markelect',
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
	{ show: { resource: ['comment'], operation: ['electComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	commentIntegerLabels,
);
