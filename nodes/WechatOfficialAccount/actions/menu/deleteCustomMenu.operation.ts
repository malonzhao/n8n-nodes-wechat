import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除自定义菜单',
	value: 'deleteCustomMenu',
	action: '删除自定义菜单',
	description: '同时删除默认菜单与全部个性化菜单；未认证的订阅号不可用',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/menu/delete',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['deleteCustomMenu'] } },
	properties,
);
