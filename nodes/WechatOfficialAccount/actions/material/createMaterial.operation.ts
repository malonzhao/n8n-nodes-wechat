import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传永久素材',
	value: 'createMaterial',
	action: '上传永久素材',
	description: '素材库中图文与图片素材上限为 100000 个，其他类型为 1000 个',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/material/add_material',
			qs: { type: '={{$parameter.type}}' },
			body: {
				mediaBINARY_PROPERTY_NAME: '={{$parameter.mediaBINARY_PROPERTY_NAME}}',
				description: '={{$parameter.description}}',
			},
			json: false,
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
			{
				name: '图片',
				value: 'image',
				description: '不超过 10MB，支持 bmp、png、jpeg、jpg、gif 格式',
			},
			{
				name: '语音',
				value: 'voice',
				description: '不超过 2MB，播放长度不超过 60 秒，支持 mp3、wma、wav、amr 格式',
			},
			{ name: '视频', value: 'video', description: '不超过 10MB，支持 mp4 格式' },
			{ name: '缩略图', value: 'thumb', description: '不超过 64KB，支持 jpg 格式' },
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
	{
		displayName: '描述(description)',
		name: 'description',
		type: 'collection',
		default: { title: '', introduction: '' },
		hint: '上传视频素材时填写视频的标题与简介',
		options: [
			{
				displayName: '标题(title)',
				name: 'title',
				type: 'string',
				default: '',
			},
			{
				displayName: '简介(introduction)',
				name: 'introduction',
				type: 'string',
				default: '',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['createMaterial'] } },
	properties,
);
