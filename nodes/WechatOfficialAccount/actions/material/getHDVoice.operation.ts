import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取高清语音素材',
	value: 'getHDVoice',
	action: '获取高清语音素材',
	description: '仅适用于通过 JSSDK uploadVoice 上传的语音，输出 speex 格式、16K 采样率的语音文件',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/media/get/jssdk',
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
		hint: 'JSSDK uploadVoice 接口返回的 serverId',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['getHDVoice'] } },
	properties,
);
