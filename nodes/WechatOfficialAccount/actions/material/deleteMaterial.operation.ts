import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除永久素材',
	value: 'deleteMaterial',
	action: '删除永久素材',
	description: '可删除公众平台官网素材库中的素材，临时素材无法删除',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/material/del_material',
			body: { media_id: '={{$parameter.media_id}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID(media_id)',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		hint: '永久素材的 media_id，可从「上传永久素材」或「获取永久素材列表」的响应中获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['deleteMaterial'] } },
	properties,
);
