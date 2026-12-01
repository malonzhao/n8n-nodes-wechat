import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取永久素材列表',
	value: 'batchGetMaterial',
	action: '获取永久素材列表',
	description: '按类型获取，包含公众平台官网素材库中的素材，不包含临时素材',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/material/batchget_material',
			body: {
				type: '={{$parameter.type}}',
				offset: '={{$parameter.offset}}',
				count: '={{$parameter.count}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '素材类型(type)',
		name: 'type',
		type: 'options',
		default: 'image',
		options: [
			{ name: '图片', value: 'image' },
			{ name: '语音', value: 'voice' },
			{ name: '视频', value: 'video' },
			{ name: '图文', value: 'news' },
		],
	},
	returnAllProperty(
		'开启后从第一个素材开始按「数量(count)」逐页获取，每个素材输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始位置(offset)',
		name: 'offset',
		type: 'number',
		default: 0,
		hint: '从第几个素材开始返回，0 表示第一个',
	}),
	{
		displayName: '数量(count)',
		name: 'count',
		type: 'number',
		default: 20,
		hint: '每次返回的素材数量，取值范围为 1 到 20',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['batchGetMaterial'] } },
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
