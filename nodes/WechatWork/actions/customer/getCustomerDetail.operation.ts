import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户详情',
	value: 'getCustomerDetail',
	action: '获取客户详情',
	description: '按 external_userid 获取客户基础信息与添加了该客户的成员信息',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/externalcontact/get',
			qs: {
				external_userid: '={{$parameter.external_userid}}',
				cursor: '={{$parameter.cursor}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '客户 External UserID',
		name: 'external_userid',
		type: 'string',
		default: '',
		required: true,
		hint: '「获取客户列表」输出中的 external_userid',
	},
	{
		displayName: '分页游标',
		name: 'cursor',
		type: 'string',
		default: '',
		hint: '添加该客户的成员较多时，填写上一次响应中的 next_cursor 获取后续的 follow_user，首次请求不填',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getCustomerDetail'] } },
	properties,
);
