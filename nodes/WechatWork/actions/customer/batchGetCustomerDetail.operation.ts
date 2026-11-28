import {
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { pruneEmpty } from '@nodes/WechatWork/GenericFunctions';
import { splitList } from '@nodes/WechatWork/actions/webhook/sendBotMessage.operation';
import {
	cursorPagination,
	pageProperties,
	readPageParams,
} from '@nodes/WechatWork/actions/customer/pagination';

/** 单次请求允许的成员 UserID 数量上限。 */
const MAX_USERIDS = 100;

export const option: INodePropertyOptions = {
	name: '批量获取客户详情',
	value: 'batchGetCustomerDetail',
	action: '批量获取客户详情',
	description: '按 1 到 100 个成员 UserID 批量获取其客户详情，支持游标分页与返回全部',
};

const properties: INodeProperties[] = [
	{
		displayName: '成员 UserID 列表',
		name: 'userid_list',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'zhangsan,lisi',
		hint: '多个 UserID 用逗号分隔，1 到 100 个',
	},
	...pageProperties(100),
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['batchGetCustomerDetail'] } },
	properties,
);

/** 「返回全部」按 next_cursor 翻页并逐条输出 external_contact_list。 */
export const pagination = cursorPagination('external_contact_list');

/** 校验成员数量为 1 到 100 个并构造批量获取客户详情的请求。 */
export const buildRequest = (ctx: IExecuteFunctions, itemIndex: number): IHttpRequestOptions => {
	const useridList = splitList(ctx.getNodeParameter('userid_list', itemIndex, ''));
	if (!useridList.length || useridList.length > MAX_USERIDS) {
		throw new NodeOperationError(
			ctx.getNode(),
			`成员 UserID 列表需填写 1 到 ${MAX_USERIDS} 个，当前为 ${useridList.length} 个`,
			{ itemIndex, description: '超过 100 个成员时请拆分为多个 item 分批查询' },
		);
	}
	return {
		method: 'POST',
		url: '/cgi-bin/externalcontact/batch/get_by_user',
		body: pruneEmpty({ userid_list: useridList, ...readPageParams(ctx, itemIndex) }) ?? {},
	};
};
