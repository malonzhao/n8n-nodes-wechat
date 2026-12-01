import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取用户基本信息',
	value: 'getUserInfo',
	action: '获取用户基本信息',
	description: '仅已认证的公众号可用',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/user/info',
			qs: {
				openid: '={{$parameter.openid}}',
				lang: '={{$parameter.lang}}',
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
		displayName: '语言(lang)',
		name: 'lang',
		type: 'string',
		default: '',
		hint: '返回内容的国家地区语言版本，例如 zh_CN',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getUserInfo'] } },
	properties,
);
