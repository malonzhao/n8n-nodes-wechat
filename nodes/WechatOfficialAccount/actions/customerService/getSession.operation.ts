import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户会话状态',
	value: 'getSession',
	action: '获取客户会话状态',
	description: '仅已认证的公众号可用，输出接待客服账号与会话接入时间',
	routing: {
		request: {
			method: 'GET',
			url: '/customservice/kfsession/getsession',
			qs: {
				openid: '={{$parameter.openid}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户OpenID(openid)',
		name: 'openid',
		type: 'string',
		required: true,
		default: '',
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['getSession'] } },
	properties,
);
