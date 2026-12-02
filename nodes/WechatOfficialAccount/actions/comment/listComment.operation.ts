import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { integerFieldsRequest } from '../../GenericFunctions';
import { Pagination, RequestBuilder } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';
import { articleIntegerLabels, indexProperty, msgDataIdProperty } from './fields';

export const option: INodePropertyOptions = {
	name: '获取文章留言列表',
	value: 'listComment',
	action: '获取文章留言列表',
	description: '仅适用于已群发的文章，每次最多获取 49 条留言',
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
	msgDataIdProperty,
	indexProperty,
	returnAllProperty(
		'开启后从第一条留言开始按「获取数目(count)」逐页获取，每条留言输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始位置(begin)',
		name: 'begin',
		type: 'number',
		required: true,
		default: 0,
		hint: '从第几条留言开始获取，0 表示第一条',
	}),
	{
		displayName: '获取数目(count)',
		name: 'count',
		type: 'number',
		required: true,
		typeOptions: { minValue: 1, maxValue: 49 },
		default: 49,
		hint: '每次获取的留言条数，取值范围为 1 到 49，50 及以上会被接口拒绝',
	},
	{
		displayName: '留言类型(type)',
		name: 'type',
		type: 'options',
		required: true,
		default: 0,
		options: [
			{ name: '全部留言', value: 0, description: '普通留言与精选留言' },
			{ name: '普通留言', value: 1 },
			{ name: '精选留言', value: 2 },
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
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	{ ...articleIntegerLabels, begin: '起始位置(begin)', count: '获取数目(count)' },
);
