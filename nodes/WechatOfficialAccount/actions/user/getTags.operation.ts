import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取标签',
	value: 'getTags',
	action: '获取标签',
	description: '仅已认证的公众号可用，返回已创建的全部标签及每个标签下的用户数',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/tags/get',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getTags'] } },
	properties,
);
