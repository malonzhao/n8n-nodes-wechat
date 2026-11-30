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
	name: '获取标签下粉丝列表',
	value: 'getTagFans',
	action: '获取标签下粉丝列表',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/user/tag/get',
			body: {
				tagid: '={{$parameter.tagid}}',
				next_openid: '={{$parameter.next_openid}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '标签ID',
		name: 'tagid',
		type: 'string',
		default: '',
		required: true,
	},
	returnAllProperty(
		'开启后从第一个粉丝开始按 next_openid 自动翻页，每个 OpenID 输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始用户OpenID',
		name: 'next_openid',
		type: 'string',
		default: '',
		hint: '说明：拉取起始OPENID，不填默认从头开始拉取',
	}),
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getTagFans'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'cursor',
	itemsPath: 'data.openid',
	cursorParam: 'next_openid',
	nextCursorField: 'next_openid',
	wrapKey: 'openid',
};

/** v2 按 routing 取参后把标签ID 转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	return { ...options, body: toIntegerFields(ctx, body, { tagid: '标签ID(tagid)' }, itemIndex) };
};
