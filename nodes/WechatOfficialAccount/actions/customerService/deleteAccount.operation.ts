import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '删除客服账号',
	value: 'deleteAccount',
	action: '删除客服账号',
	description: '仅已认证的公众号可用，需填写完整客服账号',
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/kfaccount/del',
			body: {
				kf_account: '={{$parameter.kf_account}}',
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
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['deleteAccount'] } },
	properties,
);
