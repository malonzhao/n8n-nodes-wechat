import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取自定义菜单配置',
	value: 'getCustomMenu',
	action: '获取自定义菜单配置',
	description: '只能查询通过接口创建的菜单，包含默认菜单与全部个性化菜单；未认证的订阅号不可用',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/menu/get',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['getCustomMenu'] } },
	properties,
);
