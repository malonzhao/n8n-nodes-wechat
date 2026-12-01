import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取永久素材总数',
	value: 'getMaterialCount',
	action: '获取永久素材总数',
	description: '包含公众平台官网素材库中的素材，图文与图片素材上限为 100000 个，其他类型为 1000 个',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/material/get_materialcount',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['getMaterialCount'] } },
	properties,
);
