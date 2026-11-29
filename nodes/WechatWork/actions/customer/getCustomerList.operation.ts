import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户列表',
	value: 'getCustomerList',
	action: '获取客户列表',
	description: '按成员 UserID 获取该成员添加的全部客户 external_userid',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/externalcontact/list',
			qs: { userid: '={{$parameter.userid}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '成员 UserID',
		name: 'userid',
		type: 'string',
		default: '',
		required: true,
		hint: '需是已配置客户联系功能的成员',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getCustomerList'] } },
	properties,
);
