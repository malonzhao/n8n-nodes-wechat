import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取行业信息',
	value: 'getIndustry',
	action: '获取行业信息',
	description: '仅已认证的服务号可用，返回账号设置的主营行业与副营行业',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/template/get_industry',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['getIndustry'] } },
	properties,
);
