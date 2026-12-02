import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { integerFieldsRequest } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '删除标签',
	value: 'deleteTag',
	action: '删除标签',
	description: '仅已认证的公众号可用，系统默认标签不能删除',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/tags/delete',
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
		default: { id: '' },
		options: [
			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-miscased-id
				displayName: '标签ID(id)',
				name: 'id',
				type: 'number',
				default: '',
				hint: '在「获取标签」或「创建标签」的响应中获得的标签 ID',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['deleteTag'] } },
	properties,
);

/** v2 按 routing 取参后把标签信息中的标签ID 转为整数。 */
export const buildRequest: RequestBuilder = integerFieldsRequest(
	{ option, description },
	{ id: '标签ID(id)' },
	'tag',
);
