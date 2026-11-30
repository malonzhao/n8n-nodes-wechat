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
	name: '删除标签',
	value: 'deleteTag',
	action: '删除标签',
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
		displayName: '标签信息',
		name: 'tag',
		type: 'collection',
		default: { id: '' },
		options: [
			{
				displayName: '标签ID',
				name: 'id',
				type: 'number',
				default: '',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['user'], operation: ['deleteTag'] } },
	properties,
);

/** v2 按 routing 取参后把标签信息中的标签ID 转为整数。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	if (!isPlainObject(body.tag)) return options;
	const tag = toIntegerFields(ctx, body.tag as IDataObject, { id: '标签ID(tag.id)' }, itemIndex);
	return { ...options, body: { ...body, tag } };
};
