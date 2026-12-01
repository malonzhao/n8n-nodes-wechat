import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取所有客服账号',
	value: 'getAccounts',
	action: '获取所有客服账号',
	description: '仅已认证的公众号可用，输出包括客服绑定的微信号与绑定邀请的状态',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/customservice/getkflist',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['getAccounts'] } },
	properties,
);
