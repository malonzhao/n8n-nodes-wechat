import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '创建标签',
	value: 'createTag',
	action: '创建标签',
	description: '仅已认证的公众号可用，一个公众号最多创建 100 个标签',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/create',
			body: {
				tag: '={{$parameter.tag}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '标签信息(tag)',
		name: 'tag',
		type: 'collection',
		default: { name: '' },
		options: [
			{
				displayName: '标签名(name)',
				name: 'name',
				type: 'string',
				hint: '30 个字符以内',
				default: '',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['createTag'] } },
	properties,
);
