import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户列表',
	value: 'getCustomerList',
	action: '获取客户列表',
	description: '返回该成员添加的全部客户的 external_userid，只能查询应用可见范围内的成员',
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
		displayName: '成员UserID(userid)',
		name: 'userid',
		type: 'string',
		default: '',
		required: true,
		hint: '须是已配置客户联系功能的成员，可通过「获取配置了客户联系功能的成员列表」获得',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getCustomerList'] } },
	properties,
);
