import {
	ICredentialDataDecryptedObject,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	INodeExecutionData,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import HttpRequest from '../../utils/HttpRequest';
import { buildUploadOptions, getNodeParameters } from '../../utils/Helpers';
import { Operation, OperationResult, Pagination, Resource } from './WechatWork.type';

/** 企业微信服务端接口的基础地址。 */
export const BASE_URL = 'https://qyapi.weixin.qq.com';

/** 自建应用凭证类型名。 */
export const API_CREDENTIAL = 'wechatWorkApi';

/** 消息推送凭证类型名。 */
export const MESSAGE_PUSH_CREDENTIAL = 'wechatWorkMessagePushApi';

/** 触发强制刷新 access_token 并重放一次的 errcode。 */
export const TOKEN_INVALID_ERRCODES = [40014, 42001];

/** 发起请求的凭证类型与资源名，用于选取适用的 errcode 提示。 */
export interface ErrcodeSource {
	credentialType?: string;
	resource?: string;
}

/** 单条 errcode 提示及其生效的凭证类型或资源。 */
export interface ErrcodeHint extends ErrcodeSource {
	hint: string;
}

/** 常见 errcode 对应的排查提示，只在匹配的凭证类型与资源下生效，同一 errcode 可按来源给出多条。 */
export const ERRCODE_HINTS: Record<number, ErrcodeHint | ErrcodeHint[]> = {
	93000: {
		credentialType: MESSAGE_PUSH_CREDENTIAL,
		hint: 'key 无效：请填写内部群聊「消息推送」Webhook 地址中 key= 后面的 36 位字符，不要填写智能机器人的 BotID、Secret、Token 或 EncodingAESKey；如果 key 无误，请确认该消息推送没有被移出群聊或停用',
	},
	45009: {
		credentialType: MESSAGE_PUSH_CREDENTIAL,
		hint: '接口调用频率超过限制：每个消息推送每分钟最多发送 20 条消息，请降低发送频率后重试',
	},
	48002: [
		{
			resource: 'customer',
			hint: '接口无权限调用：客户联系接口需使用「客户联系」Secret，或在企业微信后台把该自建应用配置为客户联系的可调用应用',
		},
		{
			resource: 'generic',
			hint: '接口无权限调用：请确认凭证中的 Secret 有权调用该接口，例如通讯录接口需使用「通讯录同步」Secret，客户联系接口需使用「客户联系」Secret 或把自建应用设为可调用应用；部分接口还需要在管理后台为应用授权',
		},
	],
	60020: {
		credentialType: API_CREDENTIAL,
		hint: '请求来源 IP 不在可信 IP 列表中：需在企业微信后台为应用配置可信 IP，把 n8n 服务器的出口 IP 加入其中',
	},
};

/** n8n 自动注入的「Custom API Call」选项在资源与操作下拉中的取值。 */
export const CUSTOM_API_CALL_KEY = '__CUSTOM_API_CALL__';

/** 接口响应无法解析为 JSON 时的错误信息。 */
export const NON_JSON_RESPONSE_MESSAGE = '企业微信接口返回的内容不是 JSON';

/** 声明式请求体中表示上传二进制字段的键名后缀。 */
export const BINARY_PROPERTY_SUFFIX = 'BINARY_PROPERTY_NAME';

/** 请求选项，或每次调用都返回新请求选项的构造函数。 */
export type RequestOptionsSource =
	IHttpRequestOptions | (() => IHttpRequestOptions | Promise<IHttpRequestOptions>);

/** 资源名到凭证类型的映射，未列出的资源不需要凭证。 */
const RESOURCE_CREDENTIALS: Record<string, string> = {
	messagePush: MESSAGE_PUSH_CREDENTIAL,
	message: API_CREDENTIAL,
	media: API_CREDENTIAL,
	customer: API_CREDENTIAL,
	generic: API_CREDENTIAL,
};

/** 请求选项中的 BaseURL 等通用设置。 */
const BASE_REQUEST_OPTIONS = { baseURL: BASE_URL, json: true };

/** 返回资源对应的凭证类型。 */
export const getCredentialType = (resource: string): string | undefined =>
	RESOURCE_CREDENTIALS[resource];

/** 判断值是否为普通对象。 */
export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
	if (Object.prototype.toString.call(value) !== '[object Object]') return false;
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};

/** 递归剔除 undefined、空字符串、空数组与空对象，保留 0 与 false。 */
export const pruneEmpty = (value: unknown): unknown => {
	if (value === undefined || value === '') return undefined;
	if (Array.isArray(value)) {
		const list = value.map(pruneEmpty).filter((v) => v !== undefined);
		return list.length ? list : undefined;
	}
	if (isPlainObject(value)) {
		const entries = Object.entries(value)
			.map(([k, v]) => [k, pruneEmpty(v)] as const)
			.filter(([, v]) => v !== undefined);
		return entries.length ? Object.fromEntries(entries) : undefined;
	}
	return value;
};

/** 读取响应中的 errcode，不存在时返回 undefined。 */
const getErrcode = (data: unknown): number | undefined => {
	if (!isPlainObject(data) || data.errcode === undefined || data.errcode === null) return undefined;
	return Number(data.errcode);
};

/** 返回 errcode 在指定来源下适用的提示，来源不匹配时返回 undefined。 */
export const getErrcodeHint = (
	errcode: number,
	{ credentialType, resource }: ErrcodeSource = {},
): string | undefined => {
	const entry = ERRCODE_HINTS[errcode];
	if (!entry) return undefined;
	const rules = Array.isArray(entry) ? entry : [entry];
	return rules.find(
		(rule) =>
			(rule.credentialType === undefined || rule.credentialType === credentialType) &&
			(rule.resource === undefined || rule.resource === resource),
	)?.hint;
};

/** errcode 存在且不为 0 时抛出 NodeApiError，按来源附上适用的提示。 */
export const assertErrcode = (
	ctx: IExecuteFunctions,
	data: unknown,
	itemIndex?: number,
	source: ErrcodeSource = {},
) => {
	const errcode = getErrcode(data);
	if (errcode === undefined || errcode === 0) return;
	const { errmsg = '' } = data as IDataObject;
	throw new NodeApiError(ctx.getNode(), data as JsonObject, {
		message: `企业微信接口返回错误：errcode=${errcode}，errmsg=${errmsg}`,
		description: getErrcodeHint(errcode, source),
		itemIndex,
	});
};

/** 创建自建应用的请求客户端，token 剩余不足 5 分钟时先刷新。 */
export const createHttpClient = async (ctx: IExecuteFunctions, credentialType: string = '') => {
	const credentials = await ctx.getCredentials(credentialType);
	const { baseURL, expiresAt } = credentials as { baseURL: string; expiresAt: number };
	const httpClient = HttpRequest.create(
		{ baseURL, returnFullResponse: true, json: true, encoding: 'arraybuffer' },
		credentialType,
	);
	if (!expiresAt || expiresAt - 300 * 1000 < Date.now()) {
		await httpClient.preAuthentication(ctx, credentials, {
			method: 'GET',
			url: '/cgi-bin/get_api_domain_ip',
		});
	}
	return { httpClient, credentials };
};

/** 解码 RFC 5987 形式的扩展文件名，编码非法时返回 undefined。 */
const decodeExtendedFileName = (value: string): string | undefined => {
	try {
		return decodeURIComponent(value.trim().replace(/^"|"$/g, ''));
	} catch {
		return undefined;
	}
};

/** 从 Content-Disposition 中解析文件名，兼容 filename* 扩展形式与被按 latin1 解码的 UTF-8 字节。 */
export const parseDispositionFileName = (contentDisposition: string): string => {
	const extended = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(contentDisposition);
	const decodedExtended = extended ? decodeExtendedFileName(extended[1]) : undefined;
	if (decodedExtended !== undefined) return decodedExtended;
	const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(contentDisposition);
	const raw = (plain?.[1] ?? plain?.[2] ?? '').trim();
	if (!/^[\x00-\xff]*$/.test(raw)) return raw;
	const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
	return utf8.includes('�') ? raw : utf8;
};

/** 把完整响应转换为输出 item，附件响应输出为二进制。 */
const parseFullResponse = async (
	ctx: IExecuteFunctions,
	response: IN8nHttpFullResponse,
	itemIndex?: number,
): Promise<INodeExecutionData> => {
	const headers = (response.headers ?? {}) as Record<string, string>;
	const body = response.body as Buffer | string | IDataObject;
	const contentDisposition = headers['content-disposition'] || '';
	if (contentDisposition.includes('attachment')) {
		const contentType = headers['content-type'];
		const mimeType = contentType?.split(';').find((value) => value.includes('/'));
		const fileName = parseDispositionFileName(contentDisposition);
		const data = await ctx.helpers.prepareBinaryData(
			Buffer.from(body as Buffer),
			fileName,
			mimeType,
		);
		return { json: {}, binary: { data } };
	}
	if (Buffer.isBuffer(body) || body instanceof ArrayBuffer || typeof body === 'string') {
		const text = Buffer.from(body as Buffer).toString('utf8');
		if (!text) return { json: {} };
		try {
			return { json: JSON.parse(text) };
		} catch {
			throw new NodeOperationError(ctx.getNode(), NON_JSON_RESPONSE_MESSAGE, {
				itemIndex,
				description: `响应的 content-type 为 ${headers['content-type'] || '未知'}`,
			});
		}
	}
	return { json: (body ?? {}) as IDataObject };
};

/** 调用企业微信接口时的凭证类型、资源名与输入 item 下标。 */
export interface RequestContext extends ErrcodeSource {
	itemIndex?: number;
}

/** 以指定凭证调用企业微信接口，返回输出 item，errcode 不为 0 时抛错；传入函数时每次发送前重新构造请求选项。 */
export const wechatWorkRequest = async (
	ctx: IExecuteFunctions,
	source: RequestOptionsSource,
	{ credentialType = API_CREDENTIAL, itemIndex, resource }: RequestContext = {},
): Promise<INodeExecutionData> => {
	const buildOptions = async () => (typeof source === 'function' ? await source() : source);
	let result: INodeExecutionData;
	if (credentialType === MESSAGE_PUSH_CREDENTIAL) {
		const body = await ctx.helpers.httpRequestWithAuthentication.call(
			ctx,
			MESSAGE_PUSH_CREDENTIAL,
			{
				...BASE_REQUEST_OPTIONS,
				...(await buildOptions()),
			},
		);
		result = { json: (body ?? {}) as IDataObject };
	} else {
		const { httpClient, credentials } = await createHttpClient(ctx, credentialType);
		result = await parseFullResponse(
			ctx,
			await httpClient.request(ctx, await buildOptions()),
			itemIndex,
		);
		const errcode = getErrcode(result.json);
		if (errcode !== undefined && TOKEN_INVALID_ERRCODES.includes(errcode)) {
			const replayed = await httpClient.preAuthentication(
				ctx,
				credentials as ICredentialDataDecryptedObject,
				await buildOptions(),
			);
			result = await parseFullResponse(ctx, replayed, itemIndex);
		}
	}
	assertErrcode(ctx, result.json, itemIndex, { credentialType, resource });
	return result;
};

/** 按 routing 声明从当前 item 的参数构造请求选项。 */
export const buildRoutingRequest = (
	ctx: IExecuteFunctions,
	operation: Operation,
	itemIndex: number,
): IHttpRequestOptions => {
	const request = operation.option.routing?.request as IHttpRequestOptions | undefined;
	if (!request) {
		throw new NodeOperationError(ctx.getNode(), `未找到 ${operation.option.value} 的请求配置`, {
			itemIndex,
		});
	}
	const parameters = getNodeParameters(ctx, itemIndex);
	const pick = (template: object = {}) =>
		(pruneEmpty(
			Object.keys(template).reduce((p, c) => ({ ...p, [c]: parameters[c] }), {} as IDataObject),
		) ?? {}) as IDataObject;
	const options = { ...request, qs: pick(request.qs) } as IHttpRequestOptions;
	if (request.body !== undefined) options.body = pick(request.body as object);
	return options;
};

/** 请求体含二进制字段时返回每次调用都重新构造 multipart 请求的函数，否则原样返回请求选项。 */
export const toUploadSource = (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	itemIndex: number,
): RequestOptionsSource => {
	const { body } = options;
	if (!isPlainObject(body) || !Object.keys(body).some((k) => k.endsWith(BINARY_PROPERTY_SUFFIX))) {
		return options;
	}
	return () => buildUploadOptions(ctx, { ...options, body: { ...body } }, itemIndex);
};

/** 按 next_cursor 自动翻页直到游标为空，把每页记录逐条转为输出 item，游标重复时报错。 */
export const requestAllPages = async (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	{ itemsField, cursorParam, nextCursorField }: Pagination,
	context: RequestContext & { itemIndex: number },
): Promise<INodeExecutionData[]> => {
	const { itemIndex } = context;
	const target = options.body !== undefined ? 'body' : 'qs';
	const records: INodeExecutionData[] = [];
	const seen = new Set<string>();
	let cursor = '';
	do {
		const params = { ...((options[target] ?? {}) as IDataObject) };
		if (cursor) params[cursorParam] = cursor;
		else delete params[cursorParam];
		const { json } = await wechatWorkRequest(ctx, { ...options, [target]: params }, context);
		const list = json[itemsField];
		if (Array.isArray(list)) {
			for (const record of list) records.push({ json: (record ?? {}) as IDataObject });
		}
		const next = String(json[nextCursorField] ?? '');
		if (seen.has(next)) {
			throw new NodeOperationError(ctx.getNode(), `分页游标重复，已停止翻页：${next}`, {
				itemIndex,
				description: `企业微信返回的 ${nextCursorField} 与之前的页相同，继续翻页会无限循环`,
			});
		}
		seen.add(next);
		cursor = next;
	} while (cursor);
	return records;
};

/** 判断返回值是否已是 INodeExecutionData。 */
const isExecutionData = (value: unknown): value is INodeExecutionData =>
	isPlainObject(value) && isPlainObject(value.json);

/** 把执行结果统一为输出 item 列表。 */
const toExecutionData = (result: OperationResult): INodeExecutionData[] => {
	const list = Array.isArray(result) ? result : [result];
	return list.map((value) =>
		isExecutionData(value) ? value : { json: (value ?? {}) as IDataObject },
	);
};

/** 「通用接口 - 调用接口」会自动附加并刷新 access_token 的说明。 */
const GENERIC_API_GUIDE =
	'「通用接口 - 调用接口」使用 Wechat Work API 凭证，会自动附加 access_token，并在过期时刷新后重放请求';

/** 指向「通用接口 - 调用接口」的 Custom API Call 报错信息。 */
const CUSTOM_API_CALL_MESSAGE =
	'Wechat Work 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」';

/** 按资源对应的凭证类型构造操作选中 Custom API Call 时的报错。 */
const customApiCallOperationError = (
	ctx: IExecuteFunctions,
	resourceName: string,
	itemIndex: number,
): NodeOperationError => {
	const credentialType = getCredentialType(resourceName);
	if (credentialType === API_CREDENTIAL) {
		return new NodeOperationError(ctx.getNode(), CUSTOM_API_CALL_MESSAGE, {
			itemIndex,
			description: `在 HTTP Request 节点中使用 Wechat Work API 凭证时，access_token 过期后不会自动刷新，约 2 小时后请求会持续失败；${GENERIC_API_GUIDE}`,
		});
	}
	if (credentialType === MESSAGE_PUSH_CREDENTIAL) {
		return new NodeOperationError(
			ctx.getNode(),
			'消息推送（原群机器人）不支持 Custom API Call，请改用 HTTP Request 节点并选择 Wechat Work Message Push API 凭证',
			{
				itemIndex,
				description: 'Wechat Work Message Push API 凭证会自动在请求中附加 key',
			},
		);
	}
	return new NodeOperationError(ctx.getNode(), '被动回复不支持 Custom API Call', {
		itemIndex,
		description: '被动回复只能应答 Wechat Work Trigger 的回调，请选择具体的回复类型',
	});
};

/** 企业微信节点的通用执行器，逐项执行并按 errcode 判定成败。 */
export const executeWechatWork = async (
	ctx: IExecuteFunctions,
	resources: Record<string, unknown>,
): Promise<INodeExecutionData[][]> => {
	const items = ctx.getInputData();
	const returnData: INodeExecutionData[] = [];
	for (let i = 0; i < items.length; i++) {
		try {
			const resourceName = ctx.getNodeParameter('resource', i) as string;
			if (resourceName === CUSTOM_API_CALL_KEY) {
				throw new NodeOperationError(ctx.getNode(), CUSTOM_API_CALL_MESSAGE, {
					itemIndex: i,
					description: `${GENERIC_API_GUIDE}；消息推送（原群机器人）接口可在 HTTP Request 节点中选择 Wechat Work Message Push API 凭证调用`,
				});
			}
			const operationName = ctx.getNodeParameter('operation', i, '') as string;
			if (operationName === CUSTOM_API_CALL_KEY) {
				throw customApiCallOperationError(ctx, resourceName, i);
			}
			const resource = resources[resourceName] as (Resource & Record<string, unknown>) | undefined;
			const operation = resource?.[operationName] as Operation | undefined;
			if (!resource || !operation) {
				throw new NodeOperationError(
					ctx.getNode(),
					`不支持的操作：${resourceName}.${operationName}`,
					{ itemIndex: i },
				);
			}
			const execute = operation.execute || resource.execute;
			const credentialType = getCredentialType(resourceName);
			const context = { credentialType, resource: resourceName, itemIndex: i };
			let result: OperationResult;
			if (execute) {
				result = await execute(ctx, i);
			} else {
				if (!credentialType) {
					throw new NodeOperationError(ctx.getNode(), `资源 ${resourceName} 不支持声明式请求`, {
						itemIndex: i,
					});
				}
				const options = operation.buildRequest
					? await operation.buildRequest(ctx, i)
					: buildRoutingRequest(ctx, operation, i);
				const { pagination } = operation;
				result =
					pagination && ctx.getNodeParameter('returnAll', i, false) === true
						? await requestAllPages(ctx, options, pagination, context)
						: await wechatWorkRequest(ctx, toUploadSource(ctx, options, i), context);
			}
			const outputs = toExecutionData(result);
			for (const output of outputs) assertErrcode(ctx, output.json, i, context);
			for (const output of outputs) returnData.push({ ...output, pairedItem: { item: i } });
		} catch (error) {
			if (ctx.continueOnFail()) {
				const json: IDataObject = { error: error.message };
				if (error.description) json.description = error.description;
				returnData.push({ json, pairedItem: { item: i } });
				continue;
			}
			if (error instanceof NodeApiError || error instanceof NodeOperationError) throw error;
			throw new NodeOperationError(ctx.getNode(), error, { itemIndex: i });
		}
	}
	return [returnData];
};
