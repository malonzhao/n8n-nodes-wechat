import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '批量获取用户基本信息',
	value: 'batchGetUserInfo',
	action: '批量获取用户基本信息',
	description: '仅已认证的公众号可用，一次最多 100 个用户，用户须已关注本公众号',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/user/info/batchget',
			body: { user_list: '={{$parameter.user_list}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户列表(user_list)',
		name: 'user_list',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		placeholder: '添加用户',
		default: { user_list: [{ openid: '', lang: '' }] },
		hint: '一次最多 100 个用户，用户须已关注本公众号',
		options: [
			{
				displayName: '用户列表',
				name: 'user_list',
				values: [
					{
						displayName: '用户OpenID(openid)',
						name: 'openid',
						type: 'string',
						default: '',
						required: true,
						hint: '已关注本公众号的用户的 OpenID',
					},
					{
						displayName: '语言(lang)',
						name: 'lang',
						type: 'string',
						default: '',
						hint: '返回内容的国家地区语言版本：zh_CN 简体、zh_TW 繁体、en 英语，留空时为 zh_CN',
					},
				],
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['batchGetUserInfo'] } },
	properties,
);
