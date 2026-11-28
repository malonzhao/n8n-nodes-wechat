import {
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { pruneEmpty } from '@nodes/WechatWork/GenericFunctions';
import { splitList } from '@nodes/WechatWork/actions/webhook/sendBotMessage.operation';
import {
	cursorPagination,
	pageProperties,
	readPageParams,
} from '@nodes/WechatWork/actions/customer/pagination';

export const option: INodePropertyOptions = {
	name: '获取客户群列表',
	value: 'getGroupChatList',
	action: '获取客户群列表',
	description: '按跟进状态与群主筛选客户群，支持游标分页与返回全部',
};

const properties: INodeProperties[] = [
	{
		displayName: '客户群跟进状态',
		name: 'status_filter',
		type: 'options',
		default: 0,
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '所有列表', value: 0 },
			{ name: '离职待继承', value: 1 },
			{ name: '离职继承中', value: 2 },
			{ name: '离职继承完成', value: 3 },
		],
	},
	{
		displayName: '群主 UserID 列表',
		name: 'owner_userid_list',
		type: 'string',
		default: '',
		placeholder: 'zhangsan,lisi',
		hint: '多个 UserID 用逗号分隔；不填时获取应用可见范围内全部群主的数据（可见范围超过 1000 人时会返回 81017），群主为离职成员时必须填写',
	},
	...pageProperties(1000),
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getGroupChatList'] } },
	properties,
);

/** 「返回全部」按 next_cursor 翻页并逐条输出 group_chat_list。 */
export const pagination = cursorPagination('group_chat_list');

/** 构造获取客户群列表的请求，未填写群主时不带 owner_filter。 */
export const buildRequest = (ctx: IExecuteFunctions, itemIndex: number): IHttpRequestOptions => {
	const owners = splitList(ctx.getNodeParameter('owner_userid_list', itemIndex, ''));
	const body = {
		status_filter: ctx.getNodeParameter('status_filter', itemIndex, 0),
		owner_filter: owners.length ? { userid_list: owners } : undefined,
		...readPageParams(ctx, itemIndex),
	};
	return {
		method: 'POST',
		url: '/cgi-bin/externalcontact/groupchat/list',
		body: pruneEmpty(body) ?? {},
	};
};
