import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { articlesProperty } from './articles';
import { pruneCoverInfo } from './coverInfo';

export const option: INodePropertyOptions = {
	name: '新增草稿',
	value: 'createDraft',
	action: '新增草稿',
	description: '文章可为图文消息或图片消息，草稿发布或群发后会从草稿箱中移除',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/draft/add',
			body: {
				articles: '={{$parameter.articles}}',
			},
		},
	},
};

const properties: INodeProperties[] = [articlesProperty({ thumbMediaIdRequired: true })];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['draft'], operation: ['createDraft'] } },
	properties,
);

/** v2 按 routing 取参后剔除每篇文章中坐标不完整的封面裁剪项。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	if (!Array.isArray(body.articles)) return options;
	return { ...options, body: { ...body, articles: body.articles.map(pruneCoverInfo) } };
};
