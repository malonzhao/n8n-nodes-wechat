import { INodeProperties } from 'n8n-workflow';
import * as getFollowUserList from './getFollowUserList.operation';
import * as getCustomerList from './getCustomerList.operation';
import * as getCustomerDetail from './getCustomerDetail.operation';
import * as batchGetCustomerDetail from './batchGetCustomerDetail.operation';
import * as updateCustomerRemark from './updateCustomerRemark.operation';
import * as getGroupChatList from './getGroupChatList.operation';
import * as getGroupChatDetail from './getGroupChatDetail.operation';

export {
	getFollowUserList,
	getCustomerList,
	getCustomerDetail,
	batchGetCustomerDetail,
	updateCustomerRemark,
	getGroupChatList,
	getGroupChatDetail,
};

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'getFollowUserList',
		displayOptions: { show: { resource: ['customer'] } },
		options: [
			getFollowUserList.option,
			getCustomerList.option,
			getCustomerDetail.option,
			batchGetCustomerDetail.option,
			updateCustomerRemark.option,
			getGroupChatList.option,
			getGroupChatDetail.option,
		],
	},
	...getFollowUserList.description,
	...getCustomerList.description,
	...getCustomerDetail.description,
	...batchGetCustomerDetail.description,
	...updateCustomerRemark.description,
	...getGroupChatList.description,
	...getGroupChatDetail.description,
];
