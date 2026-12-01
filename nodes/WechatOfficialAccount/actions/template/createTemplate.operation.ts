import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '选用模板',
	value: 'createTemplate',
	action: '选用模板',
	description: '从类目模板库或行业模板库把模板添加到账号并返回 template_id，仅已认证的服务号可用',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/template/api_add_template',
			body: {
				template_id_short: '={{$parameter.template_id_short}}',
				keyword_name_list: '={{$parameter.keyword_name_list}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '模板编号(template_id_short)',
		name: 'template_id_short',
		type: 'string',
		default: '',
		required: true,
		hint: '模板库中模板的编号，形如 TM** 或 OPENTM**，类目模板为纯数字 ID',
	},
	{
		displayName: '模板关键词(keyword_name_list)',
		name: 'keyword_name_list',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加关键词' },
		default: [''],
		hint: '逐个添加类目模板的关键词并按模板中的顺序排列；为空或关键词不在模板库中时接口返回 40246',
		required: true,
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['createTemplate'] } },
	properties,
);
