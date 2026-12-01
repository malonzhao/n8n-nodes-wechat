import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '邀请绑定客服账号',
	value: 'bindAccount',
	action: '邀请绑定客服账号',
	description: '仅已认证的公众号可用，客服账号已绑定微信号或已有待确认的邀请时不能再邀请',
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/kfaccount/inviteworker',
			body: {
				kf_account: '={{$parameter.kf_account}}',
				invite_wx: '={{$parameter.invite_wx}}',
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
		displayName: '微信号(invite_wx)',
		name: 'invite_wx',
		type: 'string',
		required: true,
		default: '',
		hint: '接收绑定邀请的客服人员微信号',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['bindAccount'] } },
	properties,
);
