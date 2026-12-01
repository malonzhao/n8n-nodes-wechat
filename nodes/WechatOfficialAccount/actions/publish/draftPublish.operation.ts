import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '发布草稿',
	value: 'draftPublish',
	action: '发布草稿',
	description: '调用成功只表示发布任务已提交，发布结果需用「查询发布状态」确认',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/freepublish/submit',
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
		hint: '要发布的草稿的 media_id，可从「新增草稿」或「获取草稿列表」的响应中获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['publish'], operation: ['draftPublish'] } },
	properties,
);
