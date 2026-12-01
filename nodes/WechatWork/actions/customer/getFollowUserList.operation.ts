import { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取配置了客户联系功能的成员列表',
	value: 'getFollowUserList',
	action: '获取配置了客户联系功能的成员列表',
	description:
		'需使用「客户联系」Secret 或已设为客户联系可调用应用的自建应用，只返回应用可见范围内的成员',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/externalcontact/get_follow_user_list',
		},
	},
};

export const description: INodeProperties[] = [];
