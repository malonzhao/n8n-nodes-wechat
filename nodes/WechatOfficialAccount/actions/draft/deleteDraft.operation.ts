import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除草稿',
	value: 'deleteDraft',
	action: '删除草稿',
	description: '删除后不可恢复',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/delete',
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
		hint: '要删除的草稿的 media_id，可从「新增草稿」或「获取草稿列表」的响应中获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['draft'], operation: ['deleteDraft'] } },
	properties,
);
