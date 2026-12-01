import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取用户的标签列表',
	value: 'getTagIdList',
	action: '获取用户的标签列表',
	description: '仅已认证的公众号可用，返回该用户已有的全部标签 ID',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/getidlist',
			body: {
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
		default: '',
		required: true,
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getTagIdList'] } },
	properties,
);
