import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取临时素材',
	value: 'getTempMedia',
	action: '获取临时素材',
	description:
		'下载的文件输出到二进制字段 data，「媒体文件ID(media_id)」无效或过期时按接口错误报错',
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
		displayName: '媒体文件ID(media_id)',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		hint: '「上传临时素材」返回的 media_id，或 Trigger 输出中的 mediaid，3 天内有效',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['getTempMedia'] } },
	properties,
);
