import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { toIntegerFields } from '../../GenericFunctions';
import { Pagination, RequestBuilder } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '查看指定文章的评论数据',
	value: 'listComment',
	action: '查看指定文章的评论数据',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/comment/list',
			body: {
				msg_data_id: '={{$parameter.msg_data_id}}',
				index: '={{$parameter.index}}',
				begin: '={{$parameter.begin}}',
				count: '={{$parameter.count}}',
				type: '={{$parameter.type}}',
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
	returnAllProperty(
		'开启后从第一条评论开始按「获取数目」逐页获取，每条评论输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始位置',
		name: 'begin',
		type: 'number',
		required: true,
		default: 0,
	}),
	{
		displayName: '获取数目',
		name: 'count',
		type: 'number',
		required: true,
		typeOptions: { minValue: 1, maxValue: 49 },
		default: 49,
		hint: '注意：取值范围为 1 到 49，50 及以上会被接口拒绝',
	},
	{
		displayName: '评论类型',
		name: 'type',
		type: 'options',
		required: true,
		default: 0,
		options: [
			{ name: '普通评论&精选评论', value: 0 },
			{ name: '普通评论', value: 1 },
			{ name: '精选评论', value: 2 },
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['comment'], operation: ['listComment'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'offset',
	itemsPath: 'comment',
	offsetParam: 'begin',
	countParam: 'count',
	totalField: 'total',
};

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
				begin: '起始位置(begin)',
				count: '获取数目(count)',
			},
			itemIndex,
		),
	};
};
