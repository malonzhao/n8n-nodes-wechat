import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '查询发布状态',
	value: 'getPublish',
	action: '查询发布状态',
	description: '查询「发布草稿」提交的发布任务，发布成功时返回 article_id',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/freepublish/get',
			body: { publish_id: '={{$parameter.publish_id}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '发布任务ID(publish_id)',
		name: 'publish_id',
		type: 'number',
		default: '',
		required: true,
		hint: '「发布草稿」返回的 publish_id',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['publish'], operation: ['getPublish'] } },
	properties,
);

/** v2 按 routing 取参后把发布任务ID 转为字符串。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	if (body.publish_id === undefined) return options;
	return { ...options, body: { ...body, publish_id: String(body.publish_id) } };
};
