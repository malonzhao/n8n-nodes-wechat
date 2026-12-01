import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取永久素材',
	value: 'getMaterial',
	action: '获取永久素材',
	description: '图文与视频素材输出 JSON，其他类型的素材输出为二进制文件',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/material/get_material',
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
	{ show: { resource: ['material'], operation: ['getMaterial'] } },
	properties,
);
