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
	name: '打开文章留言',
	value: 'openArticleComment',
	action: '打开文章留言',
	description: '仅适用于已群发的文章，公众号需具备留言功能权限',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/open',
			body: {
				msg_data_id: '={{$parameter.msg_data_id}}',
				index: '={{$parameter.index}}',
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
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['openArticleComment'] } },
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
			},
			itemIndex,
		),
	};
};
