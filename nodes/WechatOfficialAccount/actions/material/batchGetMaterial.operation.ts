import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取永久素材列表(batchGetMaterial)',
	value: 'batchGetMaterial',
	action: '获取永久素材列表',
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
		displayName: '媒体类型(Type)',
		name: 'type',
		type: 'options',
		default: 'image',
		options: [
			{ name: '图片(Image)', value: 'image' },
			{ name: '语音(Voice)', value: 'voice' },
			{ name: '视频(Video)', value: 'video' },
			{ name: '图文(News)', value: 'news' },
		],
	},
	returnAllProperty(
		'开启后从第一条开始按「数量(Count)」逐页获取，每个素材输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '开始位置(Offset)',
		name: 'offset',
		type: 'number',
		default: 0,
	}),
	{
		displayName: '数量(Count)',
		name: 'count',
		type: 'number',
		default: 20,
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
