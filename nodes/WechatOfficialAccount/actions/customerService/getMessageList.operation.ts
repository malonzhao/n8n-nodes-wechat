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
	routing: {
		request: {
			method: 'POST',
			url: '/customservice/msgrecord/getmsglist',
			body: {
				starttime: '={{$parameters.starttime}}',
				endtime: '={{$parameters.endtime}}',
				msgid: '={{$parameters.msgid}}',
				number: '={{$parameters.number}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '开始时间',
		name: 'starttime',
		type: 'string',
		hint: '注意：格式为10位纯数字',
		default: '={{Math.round($now.minus({ hours: 1 }).toSeconds())}}',
		required: true,
	},
	{
		displayName: '结束时间',
		name: 'endtime',
		type: 'string',
		hint: '注意：格式为10位纯数字',
		default: '={{Math.round($now.toSeconds())}}',
		required: true,
	},
	returnAllProperty(
		'开启后从消息ID 1 开始按响应中的 msgid 自动翻页，每条聊天记录输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '消息ID',
		name: 'msgid',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 9999999999 },
		default: 1,
		required: true,
	}),
	{
		displayName: '数量',
		name: 'number',
		type: 'number',
		typeOptions: { minValue: 0, maxValue: 10000 },
		default: 10,
		required: true,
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
