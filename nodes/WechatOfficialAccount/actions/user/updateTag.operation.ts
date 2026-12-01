import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest, isPlainObject } from '../../../../utils/WechatExecutor';
import { toIntegerFields } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '编辑标签',
	value: 'updateTag',
	action: '编辑标签',
	description: '仅已认证的公众号可用，系统默认标签不能编辑',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/update',
			body: {
				tag: '={{$parameter.tag}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '标签信息(tag)',
		name: 'tag',
		type: 'collection',
		default: { id: '', name: '' },
		options: [
			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-miscased-id
				displayName: '标签ID(id)',
				name: 'id',
				type: 'number',
				default: '',
				hint: '在「获取标签」或「创建标签」的响应中获得的标签 ID',
			},
			{
				displayName: '标签名(name)',
				name: 'name',
				type: 'string',
				hint: '30 个字符以内',
				default: '',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['updateTag'] } },
	properties,
);

/** v2 按 routing 取参后把标签信息中的标签ID 转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	if (!isPlainObject(body.tag)) return options;
	const tag = toIntegerFields(ctx, body.tag as IDataObject, { id: '标签ID(id)' }, itemIndex);
	return { ...options, body: { ...body, tag } };
};
