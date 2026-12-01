import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	jsonParse,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { getNodeParameters } from '../../../../utils/Helpers';
import { buildRoutingRequest, isPlainObject } from '../../../../utils/WechatExecutor';
import { createHttpClient } from '../../GenericFunctions';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '发送模板消息',
	value: 'sendTemplateMessage',
	action: '发送模板消息',
	description: '仅已认证的服务号可用，需先通过「选用模板」把模板添加到账号',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/message/template/send',
			body: {
				touser: '={{$parameter.touser}}',
				template_id: '={{$parameter.template_id}}',
				url: '={{$parameter.url}}',
				miniprogram: '={{$parameter.miniprogram}}',
				data: '={{$parameter.data}}',
				client_msg_id: '={{$parameter.client_msg_id}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户OpenID(touser)',
		name: 'touser',
		type: 'string',
		default: '',
		required: true,
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
	{
		displayName: '模板ID(template_id)',
		name: 'template_id',
		type: 'string',
		default: '',
		required: true,
		hint: '「选用模板」返回的 template_id，也可在「获取已选用模板列表」中查看',
	},
	{
		displayName: '模板跳转链接(url)',
		name: 'url',
		type: 'string',
		default: '',
		hint: '用户点击消息后打开的链接；与「小程序跳转配置(miniprogram)」都填写时优先跳转小程序，都不填时无跳转；海外账号不支持跳转',
	},
	{
		displayName: '小程序跳转配置(miniprogram)',
		name: 'miniprogram',
		type: 'collection',
		default: { appid: '', pagepath: '' },
		hint: '填写后优先跳转小程序，微信客户端版本不支持跳转小程序时打开「模板跳转链接(url)」',
		options: [
			{ displayName: '小程序AppID(appid)', name: 'appid', type: 'string', default: '' },
			{ displayName: '小程序页面路径(pagepath)', name: 'pagepath', type: 'string', default: '' },
		],
	},
	{
		displayName: '模板内容(data)',
		name: 'data',
		type: 'json',
		default: '{}',
		hint: 'JSON 对象，键为模板中的关键词，例如 {"thing1":{"value":"巧克力"},"time2":{"value":"2024-01-01 10:00"}}；关键词可在「获取已选用模板列表」返回的模板内容中查看',
		required: true,
	},
	{
		displayName: '防重入ID(client_msg_id)',
		name: 'client_msg_id',
		type: 'string',
		default: '',
		hint: '同一用户与同一防重入ID 在 10 分钟内只发送一条消息，超过 10 分钟不保证去重；不需要防重入时留空',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['sendTemplateMessage'] } },
	properties,
);

/** v1 执行路径的发送模板消息，只按第 0 个输入 item 发起请求且不判定 errcode。 */
export const legacyExecute = async (ctx: IExecuteFunctions): Promise<INodeExecutionData[][]> => {
	let requestOptions = option.routing!.request as IHttpRequestOptions;
	const nodeParameters = getNodeParameters(ctx);
	nodeParameters.data = JSON.parse(nodeParameters.data as string);
	let { qs = {}, body = {} } = requestOptions;
	qs = Object.keys(qs).reduce((p, c) => ({ ...p, [c]: nodeParameters[c] }), {});
	body = Object.keys(body as object).reduce((p, c) => ({ ...p, [c]: nodeParameters[c] }), {});
	requestOptions = { ...requestOptions, qs, body } as IHttpRequestOptions;
	const httpClient = await createHttpClient(ctx, 'wechatOfficialAccountApi');
	try {
		const { body } = await httpClient.request(ctx, requestOptions);
		return [ctx.helpers.returnJsonArray({ json: JSON.parse(body.toString('utf8')) })];
	} catch (err) {
		throw new NodeOperationError(ctx.getNode(), err);
	}
};

/** 模板内容(data) 的格式示例。 */
const TEMPLATE_DATA_EXAMPLE =
	'{ "thing1": { "value": "巧克力" }, "time2": { "value": "2024-01-01 10:00" } }';

/** 读取模板内容(data)，接受 JSON 文本或表达式直接返回的对象，结果必须是 JSON 对象。 */
const readTemplateData = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const raw = ctx.getNodeParameter('data', itemIndex);
	let data: unknown = raw;
	if (typeof raw === 'string') {
		try {
			data = jsonParse(raw);
		} catch (error) {
			throw new NodeOperationError(ctx.getNode(), '「模板内容(data)」不是合法的 JSON 对象', {
				itemIndex,
				description: `解析错误：${error.message}；格式示例：${TEMPLATE_DATA_EXAMPLE}`,
			});
		}
	}
	if (!isPlainObject(data)) {
		throw new NodeOperationError(ctx.getNode(), '「模板内容(data)」需要是 JSON 对象', {
			itemIndex,
			description: `格式示例：${TEMPLATE_DATA_EXAMPLE}`,
		});
	}
	return data as IDataObject;
};

/** v2 执行路径构造发送模板消息的请求，模板内容(data) 原样放进请求体，其余空的可选字段被剔除。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const data = readTemplateData(ctx, itemIndex);
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	return { ...options, body: { ...(options.body as IDataObject), data } };
};
