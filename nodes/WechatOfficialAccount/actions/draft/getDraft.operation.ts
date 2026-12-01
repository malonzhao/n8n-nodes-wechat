import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取草稿详情',
	value: 'getDraft',
	action: '获取草稿详情',
	description: '只能获取草稿箱中的草稿，已发布或群发的草稿会从草稿箱中移除',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/get',
			body: {
				media_id: '={{$parameter.media_id}}',
			},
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
		hint: '要获取的草稿的 media_id，可从「新增草稿」或「获取草稿列表」的响应中获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['draft'], operation: ['getDraft'] } },
	properties,
);
