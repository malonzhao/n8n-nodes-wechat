import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '添加客服账号',
	value: 'createAccount',
	action: '添加客服账号',
	description: '仅已认证的公众号可用，需先在公众平台为公众号设置微信号，最多添加 100 个客服账号',
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/kfaccount/add',
			body: {
				kf_account: '={{$parameter.kf_account}}',
				nickname: '={{$parameter.nickname}}',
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
		hint: '完整客服账号，格式为 账号前缀@公众号微信号，例如 test1@test；账号前缀最多 10 个字符，只能包含英文、数字或下划线',
	},
	{
		displayName: '客服昵称(nickname)',
		name: 'nickname',
		type: 'string',
		required: true,
		default: '',
		hint: '最长 16 个字',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['createAccount'] } },
	properties,
);
