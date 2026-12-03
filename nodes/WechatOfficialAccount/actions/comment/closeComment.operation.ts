import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { integerFieldsRequest } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { articleIntegerLabels, indexProperty, msgDataIdProperty } from './fields';

export const option: INodePropertyOptions = {
	name: '关闭文章留言',
	value: 'closeComment',
	action: '关闭文章留言',
	description: '仅适用于已群发的文章，公众号需具备留言功能权限',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/close',
			body: {
				msg_data_id: '={{$parameter.msg_data_id}}',
				index: '={{$parameter.index}}',
			},
		},
	},
};

const properties: INodeProperties[] = [msgDataIdProperty, indexProperty];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['closeComment'] } },
	properties,
);

/** v2 按 routing 取参后把数值字段转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	articleIntegerLabels,
);
