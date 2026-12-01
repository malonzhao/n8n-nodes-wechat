import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取临时素材',
	value: 'getMedia',
	action: '获取临时素材',
	description: '视频素材输出含 video_url 的 JSON，其他类型的素材输出为二进制文件',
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
		hint: '「上传临时素材」返回的 media_id，上传 3 天后失效；也可填写 Trigger 输出中的 mediaid（用户发来的图片、语音、视频消息）',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['getMedia'] } },
	properties,
);
