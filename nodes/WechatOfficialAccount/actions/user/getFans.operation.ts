import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取关注用户列表',
	value: 'getFans',
	action: '获取关注用户列表',
	description: '仅已认证的公众号可用，每页最多 10000 个 OpenID',
	routing: {
		request: {
			method: 'GET',
			url: '/cgi-bin/user/get',
			qs: { next_openid: '={{$parameter.next_openid}}' },
		},
	},
};

const properties: INodeProperties[] = [
	returnAllProperty(
		'开启后从第一个关注用户开始按 next_openid 自动翻页，每页最多 1 万个 OpenID，每个 OpenID 输出为一个 item，关注用户很多时会输出同等数量的 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '起始用户OpenID(next_openid)',
		name: 'next_openid',
		type: 'string',
		default: '',
		hint: '填写上一页响应中的 next_openid，留空时从头开始拉取',
	}),
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['getFans'] } },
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
