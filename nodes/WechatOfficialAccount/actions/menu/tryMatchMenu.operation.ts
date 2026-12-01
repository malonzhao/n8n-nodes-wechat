import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '测试个性化菜单匹配结果',
	value: 'tryMatchMenu',
	action: '测试个性化菜单匹配结果',
	description: '返回指定用户实际看到的菜单，仅已认证的公众号可用，每天最多调用 20000 次',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/menu/trymatch',
			body: { user_id: '={{$parameter.user_id}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户ID(user_id)',
		name: 'user_id',
		type: 'string',
		default: '',
		hint: '用户的 OpenID 或微信号',
		required: true,
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['tryMatchMenu'] } },
	properties,
);
