import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取已选用模板列表',
	value: 'getAllTemplates',
	action: '获取已选用模板列表',
	description: '仅已认证的服务号可用，返回每个模板的 template_id、标题与内容',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/template/get_all_private_template',
		},
	},
};

const properties: INodeProperties[] = [];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['getAllTemplates'] } },
	properties,
);
