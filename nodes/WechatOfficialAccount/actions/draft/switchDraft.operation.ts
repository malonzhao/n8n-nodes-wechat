import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '设置草稿箱开关',
	value: 'switchDraft',
	action: '设置草稿箱开关',
	description: '官方已废弃该接口，草稿箱与发布功能已全量开放，无需再设置或查询开关',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/switch',
			qs: {
				checkonly: '={{$parameter.checkonly}}',
			},
		},
	},
};

export const properties: INodeProperties[] = [
	{
		displayName: '是否仅检查状态(checkonly)',
		name: 'checkonly',
		type: 'options',
		default: 0,
		options: [
			{ name: '否', value: 0 },
			{ name: '是', value: 1 },
		],
		hint: '选「是」时只查询开关状态，不做设置',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['draft'], operation: ['switchDraft'] } },
	properties,
);
