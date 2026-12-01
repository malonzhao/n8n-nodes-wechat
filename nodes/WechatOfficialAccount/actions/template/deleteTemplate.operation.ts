import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除模板',
	value: 'deleteTemplate',
	action: '删除模板',
	description: '删除账号下已选用的模板，仅已认证的服务号可用',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/template/del_private_template',
			body: {
				template_id: '={{$parameter.template_id}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '模板ID(template_id)',
		name: 'template_id',
		type: 'string',
		default: '',
		required: true,
		hint: '「选用模板」返回的 template_id，也可在「获取已选用模板列表」中查看',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['deleteTemplate'] } },
	properties,
);
