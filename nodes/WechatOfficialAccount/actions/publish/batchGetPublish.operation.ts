import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取已发布文章列表',
	value: 'batchGetPublish',
	action: '获取已发布文章列表',
	description: '只包含已成功发布的文章，每页最多 20 条',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/freepublish/batchget',
			body: {
				offset: '={{$parameter.offset}}',
				count: '={{$parameter.count}}',
				no_content: '={{$parameter.no_content}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	returnAllProperty(
		'开启后从第一条开始按「数量(count)」逐页获取，列表中的每条已发布文章记录输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '开始位置(offset)',
		name: 'offset',
		type: 'number',
		typeOptions: { minValue: 0 },
		default: 0,
		hint: '从第几条开始返回，0 表示第一条',
	}),
	{
		displayName: '数量(count)',
		name: 'count',
		type: 'number',
		typeOptions: { maxValue: 20 },
		default: 10,
		hint: '每次返回的条数，取值范围为 1 到 20',
	},
	{
		displayName: '是否返回消息内容(no_content)',
		name: 'no_content',
		type: 'options',
		default: 0,
		options: [
			{ name: '是', value: 0 },
			{ name: '否', value: 1 },
		],
		hint: '选「否」时响应中不含文章正文 content',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['publish'], operation: ['batchGetPublish'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'offset',
	itemsPath: 'item',
	offsetParam: 'offset',
	countParam: 'count',
	totalField: 'total_count',
};
