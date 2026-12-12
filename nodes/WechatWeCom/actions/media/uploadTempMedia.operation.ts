import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传临时素材',
	value: 'uploadTempMedia',
	action: '上传临时素材',
	description: '返回的 media_id 3 天内有效，可用于应用消息与被动回复，不能用于消息推送',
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
		hint: '输入 item 中存放要上传文件的二进制字段名，默认为 data；文件须大于 5 字节',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['uploadTempMedia'] } },
	properties,
);
