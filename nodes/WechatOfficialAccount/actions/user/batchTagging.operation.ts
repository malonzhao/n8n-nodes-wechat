import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { toIntegerFields } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '批量为用户添加标签',
	value: 'batchTagging',
	action: '批量为用户添加标签',
	description: '仅已认证的公众号可用，一次最多为 50 个用户添加同一个标签，每个用户最多 20 个标签',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/members/batchtagging',
			body: {
				openid_list: '={{$parameter.openid_list}}',
				tagid: '={{$parameter.tagid}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: 'OpenID列表(openid_list)',
		name: 'openid_list',
		type: 'string',
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加OpenID' },
		default: [''],
		hint: '逐个添加用户的 OpenID，一次最多 50 个',
		required: true,
	},
	{
		displayName: '标签ID(tagid)',
		name: 'tagid',
		type: 'number',
		default: '',
		required: true,
		hint: '在「获取标签」或「创建标签」的响应中获得的标签 ID',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['batchTagging'] } },
	properties,
);

/** v2 按 routing 取参后把标签ID 转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	return { ...options, body: toIntegerFields(ctx, body, { tagid: '标签ID(tagid)' }, itemIndex) };
};
