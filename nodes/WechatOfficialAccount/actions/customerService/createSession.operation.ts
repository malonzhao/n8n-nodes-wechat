import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '创建会话',
	value: 'createSession',
	action: '创建会话',
	description: '仅已认证的公众号可用，指定的客服账号必须已绑定微信号且在线',
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/kfsession/create',
			body: {
				kf_account: '={{$parameter.kf_account}}',
				openid: '={{$parameter.openid}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '客服账号(kf_account)',
		name: 'kf_account',
		type: 'string',
		required: true,
		default: '',
		hint: '完整客服账号，格式为 账号前缀@公众号微信号，例如 test1@test',
	},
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
	{ show: { resource: ['customerService'], operation: ['createSession'] } },
	properties,
);
