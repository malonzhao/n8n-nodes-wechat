import { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取配置了客户联系功能的成员列表',
	value: 'getFollowUserList',
	action: '获取配置了客户联系功能的成员列表',
	description: '输出已配置客户联系功能的成员 UserID 列表 follow_user',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/externalcontact/get_follow_user_list',
		},
	},
};

export const description: INodeProperties[] = [];
