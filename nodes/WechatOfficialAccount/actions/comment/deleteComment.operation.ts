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
	name: '删除留言',
	value: 'deleteComment',
	action: '删除留言',
	description: '「留言ID(user_comment_id)」需先通过「获取文章留言列表」获得',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/delete',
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
	{ show: { resource: ['comment'], operation: ['deleteComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	commentIntegerLabels,
);
