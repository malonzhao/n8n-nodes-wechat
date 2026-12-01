import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '设置所属行业',
	value: 'setIndustry',
	action: '设置所属行业',
	description: '仅已认证的服务号可用，每月只能修改 1 次，修改后原行业中的模板会被删除',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/template/api_set_industry',
			body: {
				industry_id1: '={{$parameter.industry_id1}}',
				industry_id2: '={{$parameter.industry_id2}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '主营行业编号(industry_id1)',
		name: 'industry_id1',
		type: 'string',
		default: '',
		hint: '行业代码，例如 1 为 IT科技 - 互联网/电子商务，完整对照表见微信开放文档「设置所属行业」中的行业代码查询',
		required: true,
	},
	{
		displayName: '副营行业编号(industry_id2)',
		name: 'industry_id2',
		type: 'string',
		default: '',
		hint: '行业代码，例如 4 为 IT科技 - 电子技术，完整对照表见微信开放文档「设置所属行业」中的行业代码查询',
		required: true,
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['setIndustry'] } },
	properties,
);
