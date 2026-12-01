import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '设置用户备注名',
	value: 'updateRemark',
	action: '设置用户备注名',
	description: '仅已认证的公众号可用',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/user/info/updateremark',
			body: {
				openid: '={{$parameter.openid}}',
				remark: '={{$parameter.remark}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户OpenID(openid)',
		name: 'openid',
		type: 'string',
		default: '',
		required: true,
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
	{
		displayName: '备注(remark)',
		name: 'remark',
		type: 'string',
		default: '',
		required: true,
		hint: '新的备注名，长度必须小于 30 个字节',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['updateRemark'] } },
	properties,
);
