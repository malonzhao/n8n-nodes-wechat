import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '获取关注用户列表',
	value: 'getFans',
	action: '获取关注用户列表',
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
		'开启后从第一个关注用户开始按 next_openid 自动翻页，每页最多 1 万个 OpenID，每个 OpenID 输出为一个 item，粉丝很多时会输出同等数量的 item；关闭时只请求一页并原样输出响应',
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
