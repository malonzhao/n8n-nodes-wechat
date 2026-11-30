import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取在线客服列表',
	value: 'getOnlineAccounts',
	action: '获取在线客服列表',
	description: '仅已认证的公众号可用，输出包括在线状态与正在接待的会话数',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/customservice/getonlinekflist',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['getOnlineAccounts'] } },
	properties,
);
