import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '取消拉黑用户',
	value: 'batchUnblacklist',
	action: '取消拉黑用户',
	description: '仅已认证的公众号可用，一次最多 20 个用户',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/members/batchunblacklist',
			body: {
				openid_list: '={{$parameter.openid_list}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: 'OpenID列表(openid_list)',
		name: 'openid_list',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加OpenID' },
		hint: '逐个添加用户的 OpenID，一次最多 20 个',
		default: [''],
		required: true,
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['batchUnblacklist'] } },
	properties,
);
