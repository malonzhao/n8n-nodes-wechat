import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传临时素材',
	value: 'uploadTempMedia',
	action: '上传临时素材',
	description: '上传图片、语音、视频或文件，获得 3 天内有效的 media_id',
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
		displayName: '素材类型',
		name: 'type',
		type: 'options',
		default: 'image',
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '图片', value: 'image', description: '不超过 10MB，支持 JPG、PNG 格式' },
			{
				name: '语音',
				value: 'voice',
				description: '不超过 2MB，播放长度不超过 60 秒，仅支持 AMR 格式',
			},
			{ name: '视频', value: 'video', description: '不超过 10MB，支持 MP4 格式' },
			{ name: '文件', value: 'file', description: '不超过 20MB' },
		],
	},
	{
		displayName: '二进制字段',
		name: 'mediaBINARY_PROPERTY_NAME',
		type: 'string',
		default: 'data',
		required: true,
		hint: '填写左侧输入面板中待上传文件所在的二进制字段名，默认为 "data"；上传后得到的 media_id 有效期 3 天',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['uploadTempMedia'] } },
	properties,
);
