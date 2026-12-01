import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传临时素材',
	value: 'uploadTempMedia',
	action: '上传临时素材',
	description: '上传 3 天后失效，有效期内 media_id 可重复使用',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/media/upload',
			qs: { type: '={{$parameter.type}}' },
			body: { mediaBINARY_PROPERTY_NAME: '={{$parameter.mediaBINARY_PROPERTY_NAME}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '素材类型(type)',
		name: 'type',
		type: 'options',
		default: 'image',
		hint: '临时素材接口不支持图文，请选择图片、语音、视频或缩略图',
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '图片', value: 'image', description: '支持 png、jpeg、jpg、gif 格式' },
			{
				name: '语音',
				value: 'voice',
				description: '不超过 2MB，播放长度不超过 60 秒，支持 amr、mp3 格式',
			},
			{ name: '视频', value: 'video', description: '不超过 10MB，支持 mp4 格式' },
			{ name: '缩略图', value: 'thumb', description: '不超过 64KB，支持 jpg 格式' },
			{ name: '图文', value: 'news', description: '临时素材接口不支持' },
		],
	},
	{
		displayName: '二进制字段',
		name: 'mediaBINARY_PROPERTY_NAME',
		type: 'string',
		default: 'data',
		required: true,
		hint: '输入 item 中存放要上传文件的二进制字段名，默认为 data',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['uploadTempMedia'] } },
	properties,
);
