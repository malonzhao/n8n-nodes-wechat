import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { toIntegerFields } from '../../GenericFunctions';
import { Pagination, RequestBuilder } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取聊天记录',
	value: 'getMessageList',
	action: '获取聊天记录',
	description: '查询时段不能超过 24 小时，每次最多获取 10000 条',
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/msgrecord/getmsglist',
			body: {
				starttime: '={{$parameter.starttime}}',
				endtime: '={{$parameter.endtime}}',
				msgid: '={{$parameter.msgid}}',
				number: '={{$parameter.number}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '开始时间(starttime)',
		name: 'starttime',
		type: 'string',
		hint: 'Unix 时间戳（秒），例如 1700000000，与「结束时间(endtime)」的间隔不能超过 24 小时',
		default: '={{Math.round($now.minus({ hours: 1 }).toSeconds())}}',
		required: true,
	},
	{
		displayName: '结束时间(endtime)',
		name: 'endtime',
		type: 'string',
		hint: 'Unix 时间戳（秒），与「开始时间(starttime)」的间隔不能超过 24 小时',
		default: '={{Math.round($now.toSeconds())}}',
		required: true,
	},
	returnAllProperty(
		'开启后从「消息ID(msgid)」1 开始按响应中的 msgid 自动翻页，每条聊天记录输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '消息ID(msgid)',
		name: 'msgid',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 9999999999 },
		default: 1,
		required: true,
		hint: '从该 msgid 开始获取，首次填 1；返回条数等于「数量(number)」时，可把响应中的 msgid 填入此处继续获取',
	}),
	{
		displayName: '数量(number)',
		name: 'number',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 10000 },
		default: 10,
		required: true,
		hint: '每次获取的聊天记录条数，最多 10000 条',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['getMessageList'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'cursor',
	itemsPath: 'recordlist',
	cursorParam: 'msgid',
	nextCursorField: 'msgid',
	pageSizeParam: 'number',
	firstCursor: 1,
};

/** v2 按 routing 取参后把开始时间与结束时间转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	return {
		...options,
		body: toIntegerFields(
			ctx,
			options.body as IDataObject,
			{ starttime: '开始时间(starttime)', endtime: '结束时间(endtime)' },
			itemIndex,
		),
	};
};
