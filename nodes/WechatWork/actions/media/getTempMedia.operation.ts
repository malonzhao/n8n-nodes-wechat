import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取临时素材',
	value: 'getTempMedia',
	action: '获取临时素材',
	description: '按 media_id 下载临时素材，输出到二进制字段 data',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/media/get',
			qs: { media_id: '={{$parameter.media_id}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		hint: '通过「上传临时素材」或回调消息获得的 media_id，有效期 3 天；下载的文件输出到二进制字段 "data"',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['getTempMedia'] } },
	properties,
);
