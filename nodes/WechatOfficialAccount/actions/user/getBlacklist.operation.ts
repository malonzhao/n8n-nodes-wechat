import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { Pagination, RequestBuilder } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取公众号的黑名单列表',
	value: 'getBlacklist',
	action: '获取公众号的黑名单列表',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/members/getblacklist',
			body: {
				begin_openid: '={{$parameter.begin_openid}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	returnAllProperty(
		'开启后从黑名单开头按 next_openid 自动翻页，每个 OpenID 输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始OpenID',
		name: 'begin_openid',
		type: 'string',
		default: '',
		hint: '注意：输入为空时从开头拉取',
	}),
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getBlacklist'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'cursor',
	itemsPath: 'data.openid',
	cursorParam: 'begin_openid',
	nextCursorField: 'next_openid',
	wrapKey: 'openid',
	firstCursor: '',
};

/** v2 按 routing 取参，起始OpenID 留空时以空串发送。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	return { ...options, body: { begin_openid: '', ...(options.body as IDataObject) } };
};
