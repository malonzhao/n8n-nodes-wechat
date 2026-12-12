import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户详情',
	value: 'getCustomerDetail',
	action: '获取客户详情',
	description: '返回客户的基础信息与跟进成员，跟进成员超过 500 人时需分页获取',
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
		displayName: '客户ID(external_userid)',
		name: 'external_userid',
		type: 'string',
		default: '',
		required: true,
		hint: '「获取客户列表」输出中的 external_userid，不是企业成员的 UserID',
	},
	{
		displayName: '分页游标(cursor)',
		name: 'cursor',
		type: 'string',
		default: '',
		hint: '跟进成员超过 500 人时，填写上一次响应中的 next_cursor 获取后续的 follow_user，首次请求不填',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getCustomerDetail'] } },
	properties,
);
