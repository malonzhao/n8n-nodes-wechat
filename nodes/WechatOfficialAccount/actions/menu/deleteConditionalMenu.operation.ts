import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除个性化菜单',
	value: 'deleteConditionalMenu',
	action: '删除个性化菜单',
	description: '仅已认证的公众号可用，每天最多调用 2000 次',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/menu/delconditional',
			body: { menuid: '={{$parameter.menuid}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '菜单ID(menuid)',
		name: 'menuid',
		type: 'string',
		default: '',
		required: true,
		hint: '「创建个性化菜单」返回的 menuid，也可在「获取自定义菜单配置」响应的 conditionalmenu 中查看',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['deleteConditionalMenu'] } },
	properties,
);
