import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	jsonParse,
	NodeApiError,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import {
	API_CREDENTIAL,
	isPlainObject,
	NON_JSON_RESPONSE_MESSAGE,
	wechatWorkRequest,
} from '../../GenericFunctions';

/** 通用接口拒绝非 JSON 响应时的错误信息。 */
const JSON_ONLY_MESSAGE = '通用接口只支持 JSON 响应';

/** 引导用户改用临时素材下载操作的提示。 */
const MEDIA_GUIDE = '下载临时素材请改用「素材管理 - 获取临时素材」';

/** 接口路径需满足的格式：以单个 / 开头，且后面不紧跟 / 或 \。 */
const PATH_PATTERN = /^\/(?![/\\])/;

/** 校验接口路径解析后仍指向原主机时使用的探测地址。 */
const PROBE_ORIGIN = 'https://probe.invalid';

/** 支持的请求方法。 */
const METHODS: IHttpRequestMethods[] = ['GET', 'POST'];

/** 判断接口路径以单个 / 开头，且按 URL 规则解析后不会改变主机。 */
const isRelativePath = (path: string): boolean => {
	if (!PATH_PATTERN.test(path)) return false;
	try {
		return new URL(path, PROBE_ORIGIN).origin === PROBE_ORIGIN;
	} catch {
		return false;
	}
};

export const option: INodePropertyOptions = {
	name: '调用接口',
	value: 'request',
	action: '调用接口',
	description: '以 Wechat Work API 凭证调用节点尚未覆盖的企业微信服务端接口，自动附加 access_token',
};

const properties: INodeProperties[] = [
	{
		displayName: '请求方法',
		name: 'method',
		type: 'options',
		noDataExpression: true,
		default: 'GET',
		options: [
			{ name: 'GET', value: 'GET' },
			{ name: 'POST', value: 'POST' },
		],
		hint: 'POST 接口会真实修改企业数据，建议先在测试企业中验证',
	},
	{
		displayName: '接口路径',
		name: 'path',
		type: 'string',
		default: '',
		required: true,
		placeholder: '/cgi-bin/user/get',
		hint: '以 / 开头，相对于凭证中的接口基础地址；access_token 由节点自动附加',
	},
	{
		displayName: '查询参数',
		name: 'queryParameters',
		type: 'fixedCollection',
		default: {},
		placeholder: '添加参数',
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加参数' },
		options: [
			{
				name: 'parameters',
				displayName: '参数',
				values: [
					{ displayName: '名称', name: 'name', type: 'string', default: '' },
					{ displayName: '值', name: 'value', type: 'string', default: '' },
				],
			},
		],
	},
	{
		displayName: 'JSON 请求体',
		name: 'jsonBody',
		type: 'json',
		default: '{}',
		displayOptions: { show: { method: ['POST'] } },
		hint: '需为 JSON 对象，原样作为请求体发送',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['generic'], operation: ['request'] } },
	properties,
);

/** 校验接口路径并拆分为不带查询串的路径与路径中的查询参数。 */
const parsePath = (ctx: IExecuteFunctions, itemIndex: number): { url: string; qs: IDataObject } => {
	const path = String(ctx.getNodeParameter('path', itemIndex, '')).trim();
	if (!isRelativePath(path)) {
		throw new NodeOperationError(ctx.getNode(), '接口路径需以 / 开头，且不能是完整地址', {
			itemIndex,
			description: '例如 /cgi-bin/user/get，节点会把它拼接到凭证中的接口基础地址之后',
		});
	}
	const separator = path.indexOf('?');
	if (separator === -1) return { url: path, qs: {} };
	const qs: IDataObject = {};
	new URLSearchParams(path.slice(separator + 1)).forEach((value, key) => {
		qs[key] = value;
	});
	return { url: path.slice(0, separator), qs };
};

/** 读取「查询参数」中名称非空的项，值原样保留。 */
const readQueryParameters = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const collection = ctx.getNodeParameter('queryParameters', itemIndex, {}) as IDataObject;
	const list = (collection.parameters ?? []) as Array<{ name?: unknown; value?: unknown }>;
	const qs: IDataObject = {};
	for (const { name, value } of list) {
		const key = String(name ?? '').trim();
		if (key) qs[key] = value as IDataObject[string];
	}
	return qs;
};

/** 读取并校验 POST 请求体，必须是 JSON 对象。 */
const readBody = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const raw = ctx.getNodeParameter('jsonBody', itemIndex, '{}');
	let body: unknown = raw;
	if (typeof raw === 'string') {
		try {
			body = jsonParse(raw);
		} catch (error) {
			throw new NodeOperationError(ctx.getNode(), '请求体不是合法的 JSON 对象', {
				itemIndex,
				description: error.message,
			});
		}
	}
	if (!isPlainObject(body)) {
		throw new NodeOperationError(ctx.getNode(), '请求体需要是 JSON 对象', { itemIndex });
	}
	return body as IDataObject;
};

/** 在本地完成校验并构造通用接口的请求选项。 */
export const buildGenericRequest = (
	ctx: IExecuteFunctions,
	itemIndex: number,
): IHttpRequestOptions => {
	const raw = String(ctx.getNodeParameter('method', itemIndex, 'GET'))
		.trim()
		.toUpperCase();
	const method = METHODS.find((value) => value === raw);
	if (!method) {
		throw new NodeOperationError(ctx.getNode(), `请求方法只支持 GET 或 POST：${raw}`, {
			itemIndex,
		});
	}
	const { url, qs: pathQs } = parsePath(ctx, itemIndex);
	const qs = { ...pathQs, ...readQueryParameters(ctx, itemIndex) };
	if (Object.keys(qs).some((key) => key.toLowerCase() === 'access_token')) {
		throw new NodeOperationError(ctx.getNode(), '不需要填写 access_token', {
			itemIndex,
			description: 'access_token 由节点根据凭证自动附加，请从接口路径与查询参数中删除',
		});
	}
	if (method !== 'POST') return { method, url, qs };
	return { method, url, qs, body: readBody(ctx, itemIndex) };
};

/** 调用任意企业微信服务端接口，只接受 JSON 响应。 */
export const execute = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> => {
	const options = buildGenericRequest(ctx, itemIndex);
	let result: INodeExecutionData;
	try {
		result = await wechatWorkRequest(ctx, options, {
			credentialType: API_CREDENTIAL,
			resource: 'generic',
			itemIndex,
		});
	} catch (error) {
		if (error instanceof NodeOperationError && error.message === NON_JSON_RESPONSE_MESSAGE) {
			throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
				itemIndex,
				description: `${NON_JSON_RESPONSE_MESSAGE}，${error.description}；${MEDIA_GUIDE}`,
			});
		}
		throw error instanceof NodeApiError || error instanceof NodeOperationError
			? error
			: new NodeOperationError(ctx.getNode(), error as Error, { itemIndex });
	}
	if (result.binary) {
		throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
			itemIndex,
			description: `接口返回了文件附件；${MEDIA_GUIDE}`,
		});
	}
	return [{ json: result.json }];
};
