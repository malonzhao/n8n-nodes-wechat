import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取草稿列表',
	value: 'batchGetDraft',
	action: '获取草稿列表',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/batchget',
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
		'开启后从第一条开始按「数量(Count)」逐页获取，每篇草稿输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '开始位置(Offset)',
		name: 'offset',
		type: 'number',
		typeOptions: { minValue: 0 },
		default: 0,
	}),
	{
		displayName: '数量(Count)',
		name: 'count',
		type: 'number',
		typeOptions: { maxValue: 20 },
		default: 10,
	},
	{
		displayName: '是否返回Content字段',
		name: 'no_content',
		type: 'options',
		default: 0,
		options: [
			{ name: '是', value: 0 },
			{ name: '否', value: 1 },
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['draft'], operation: ['batchGetDraft'] } },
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
