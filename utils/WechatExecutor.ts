import {
	ICredentialDataDecryptedObject,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	JsonObject,
	jsonParse,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import HttpRequest from './HttpRequest';
import { buildUploadOptions, getNodeParameters } from './Helpers';

/** 单个输入 item 执行后的返回值。 */
export type OperationResult = IDataObject | IDataObject[] | INodeExecutionData[];

/** 自定义执行函数，按输入 item 下标执行一次。 */
export type OperationExecute = (
	ctx: IExecuteFunctions,
	itemIndex: number,
) => Promise<OperationResult>;

/** 按输入 item 下标构造声明式请求选项的函数。 */
export type RequestBuilder = (
	ctx: IExecuteFunctions,
	itemIndex: number,
) => IHttpRequestOptions | Promise<IHttpRequestOptions>;

/** 「返回全部」自动分页的声明。 */
export interface Pagination {
	itemsField: string;
	cursorParam: string;
	nextCursorField: string;
}

/** 资源模块的导出，可带资源级的自定义执行函数。 */
export interface Resource {
	description: INodeProperties[];
	execute?: OperationExecute;
}

/** 操作模块的导出，执行优先级为 execute、buildRequest、routing。 */
export interface Operation extends Resource {
	option: INodePropertyOptions;
	buildRequest?: RequestBuilder;
	pagination?: Pagination;
}

/** 发起请求的凭证类型与资源名，用于选取适用的 errcode 提示。 */
export interface ErrcodeSource {
	credentialType?: string;
	resource?: string;
}

/** 单条 errcode 提示及其生效的凭证类型或资源。 */
export interface ErrcodeHint extends ErrcodeSource {
	hint: string;
}

/** errcode 到提示的登记表，同一 errcode 可按来源给出多条。 */
export type ErrcodeHints = Record<number, ErrcodeHint | ErrcodeHint[]>;

/** 调用接口时的凭证类型、资源名与输入 item 下标。 */
export interface RequestContext extends ErrcodeSource {
	itemIndex?: number;
}

/** 请求选项，或每次调用都返回新请求选项的构造函数。 */
export type RequestOptionsSource =
	| IHttpRequestOptions
	| (() => IHttpRequestOptions | Promise<IHttpRequestOptions>);

/** 资源或操作选中 Custom API Call 时构造报错的函数，从资源入口调用时 operation 为 undefined。 */
export type CustomApiCallError = (
	ctx: IExecuteFunctions,
	resource: string,
	operation: string | undefined,
	itemIndex: number,
) => NodeOperationError;

/** 共用执行器的节点配置。 */
export interface WechatExecutorConfig {
	productName: string;
	baseURL: string;
	tokenInvalidErrcodes: number[];
	resourceCredentials: Record<string, string>;
	errcodeHints: ErrcodeHints;
	customApiCallError: CustomApiCallError;
	staticAuthCredentials: string[];
}

/** 按节点配置实例化的执行器。 */
export interface WechatExecutor {
	nonJsonResponseMessage: string;
	getCredentialType: (resource: string) => string | undefined;
	getErrcodeHint: (errcode: number, source?: ErrcodeSource) => string | undefined;
	assertErrcode: (
		ctx: IExecuteFunctions,
		data: unknown,
		itemIndex?: number,
		source?: ErrcodeSource,
	) => void;
	request: (
		ctx: IExecuteFunctions,
		source: RequestOptionsSource,
		context: RequestContext & { credentialType: string },
	) => Promise<INodeExecutionData>;
	requestAllPages: (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		pagination: Pagination,
		context: RequestContext & { credentialType: string; itemIndex: number },
	) => Promise<INodeExecutionData[]>;
	execute: (
		ctx: IExecuteFunctions,
		resources: Record<string, unknown>,
	) => Promise<INodeExecutionData[][]>;
}

/** n8n 自动注入的「Custom API Call」选项在资源与操作下拉中的取值。 */
export const CUSTOM_API_CALL_KEY = '__CUSTOM_API_CALL__';

/** 声明式请求体中表示上传二进制字段的键名后缀。 */
export const BINARY_PROPERTY_SUFFIX = 'BINARY_PROPERTY_NAME';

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
export const getErrcode = (data: unknown): number | undefined => {
	if (!isPlainObject(data) || data.errcode === undefined || data.errcode === null) return undefined;
	return Number(data.errcode);
};

/** 从登记表中返回 errcode 在指定来源下适用的提示，来源不匹配时返回 undefined。 */
export const matchErrcodeHint = (
	hints: ErrcodeHints,
	errcode: number,
	{ credentialType, resource }: ErrcodeSource = {},
): string | undefined => {
	const entry = hints[errcode];
	if (!entry) return undefined;
	const rules = Array.isArray(entry) ? entry : [entry];
	return rules.find(
		(rule) =>
			(rule.credentialType === undefined || rule.credentialType === credentialType) &&
			(rule.resource === undefined || rule.resource === resource),
	)?.hint;
};

/** 创建换取 token 的请求客户端，token 缺失或剩余不足 5 分钟时先刷新。 */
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
	if (/[\u0100-\uffff]/.test(raw)) return raw;
	const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
	return utf8.includes('�') ? raw : utf8;
};

/** 把完整响应转换为输出 item，附件响应输出为二进制，非 JSON 文本以指定信息报错。 */
export const parseFullResponse = async (
	ctx: IExecuteFunctions,
	response: IN8nHttpFullResponse,
	nonJsonResponseMessage: string,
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
			throw new NodeOperationError(ctx.getNode(), nonJsonResponseMessage, {
				itemIndex,
				description: `响应的 content-type 为 ${headers['content-type'] || '未知'}`,
			});
		}
	}
	return { json: (body ?? {}) as IDataObject };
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

/** 按节点配置创建共用执行器实例。 */
export const createWechatExecutor = (config: WechatExecutorConfig): WechatExecutor => {
	const {
		productName,
		baseURL,
		tokenInvalidErrcodes,
		resourceCredentials,
		errcodeHints,
		customApiCallError,
		staticAuthCredentials,
	} = config;
	const nonJsonResponseMessage = `${productName}接口返回的内容不是 JSON`;

	const getCredentialType: WechatExecutor['getCredentialType'] = (resource) =>
		resourceCredentials[resource];

	const getErrcodeHint: WechatExecutor['getErrcodeHint'] = (errcode, source = {}) =>
		matchErrcodeHint(errcodeHints, errcode, source);

	const assertErrcode: WechatExecutor['assertErrcode'] = (ctx, data, itemIndex, source = {}) => {
		const errcode = getErrcode(data);
		if (errcode === undefined || errcode === 0) return;
		const { errmsg = '' } = data as IDataObject;
		throw new NodeApiError(ctx.getNode(), data as JsonObject, {
			message: `${productName}接口返回错误：errcode=${errcode}，errmsg=${errmsg}`,
			description: getErrcodeHint(errcode, source),
			itemIndex,
		});
	};

	const request: WechatExecutor['request'] = async (
		ctx,
		source,
		{ credentialType, itemIndex, resource },
	) => {
		const buildOptions = async () => (typeof source === 'function' ? await source() : source);
		let result: INodeExecutionData;
		if (staticAuthCredentials.includes(credentialType)) {
			const body = await ctx.helpers.httpRequestWithAuthentication.call(ctx, credentialType, {
				baseURL,
				json: true,
				...(await buildOptions()),
			});
			result = { json: (body ?? {}) as IDataObject };
		} else {
			const { httpClient, credentials } = await createHttpClient(ctx, credentialType);
			result = await parseFullResponse(
				ctx,
				await httpClient.request(ctx, await buildOptions()),
				nonJsonResponseMessage,
				itemIndex,
			);
			const errcode = getErrcode(result.json);
			if (errcode !== undefined && tokenInvalidErrcodes.includes(errcode)) {
				const replayed = await httpClient.preAuthentication(
					ctx,
					credentials as ICredentialDataDecryptedObject,
					await buildOptions(),
				);
				result = await parseFullResponse(ctx, replayed, nonJsonResponseMessage, itemIndex);
			}
		}
		assertErrcode(ctx, result.json, itemIndex, { credentialType, resource });
		return result;
	};

	const requestAllPages: WechatExecutor['requestAllPages'] = async (
		ctx,
		options,
		{ itemsField, cursorParam, nextCursorField },
		context,
	) => {
		const { itemIndex } = context;
		const target = options.body !== undefined ? 'body' : 'qs';
		const records: INodeExecutionData[] = [];
		const seen = new Set<string>();
		let cursor = '';
		do {
			const params = { ...((options[target] ?? {}) as IDataObject) };
			if (cursor) params[cursorParam] = cursor;
			else delete params[cursorParam];
			const { json } = await request(ctx, { ...options, [target]: params }, context);
			const list = json[itemsField];
			if (Array.isArray(list)) {
				for (const record of list) records.push({ json: (record ?? {}) as IDataObject });
			}
			const next = String(json[nextCursorField] ?? '');
			if (seen.has(next)) {
				throw new NodeOperationError(ctx.getNode(), `分页游标重复，已停止翻页：${next}`, {
					itemIndex,
					description: `${productName}返回的 ${nextCursorField} 与之前的页相同，继续翻页会无限循环`,
				});
			}
			seen.add(next);
			cursor = next;
		} while (cursor);
		return records;
	};

	const execute: WechatExecutor['execute'] = async (ctx, resources) => {
		const items = ctx.getInputData();
		const returnData: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const resourceName = ctx.getNodeParameter('resource', i) as string;
				if (resourceName === CUSTOM_API_CALL_KEY) {
					throw customApiCallError(ctx, resourceName, undefined, i);
				}
				const operationName = ctx.getNodeParameter('operation', i, '') as string;
				if (operationName === CUSTOM_API_CALL_KEY) {
					throw customApiCallError(ctx, resourceName, operationName, i);
				}
				const resource = resources[resourceName] as
					| (Resource & Record<string, unknown>)
					| undefined;
				const operation = resource?.[operationName] as Operation | undefined;
				if (!resource || !operation) {
					throw new NodeOperationError(
						ctx.getNode(),
						`不支持的操作：${resourceName}.${operationName}`,
						{ itemIndex: i },
					);
				}
				const operationExecute = operation.execute || resource.execute;
				const credentialType = getCredentialType(resourceName);
				const context = { credentialType, resource: resourceName, itemIndex: i };
				let result: OperationResult;
				if (operationExecute) {
					result = await operationExecute(ctx, i);
				} else {
					if (!credentialType) {
						throw new NodeOperationError(ctx.getNode(), `资源 ${resourceName} 不支持声明式请求`, {
							itemIndex: i,
						});
					}
					const requestContext = { ...context, credentialType };
					const options = operation.buildRequest
						? await operation.buildRequest(ctx, i)
						: buildRoutingRequest(ctx, operation, i);
					const { pagination } = operation;
					result =
						pagination && ctx.getNodeParameter('returnAll', i, false) === true
							? await requestAllPages(ctx, options, pagination, requestContext)
							: await request(ctx, toUploadSource(ctx, options, i), requestContext);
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
				throw error instanceof NodeApiError || error instanceof NodeOperationError
					? error
					: new NodeOperationError(ctx.getNode(), error, { itemIndex: i });
			}
		}
		return [returnData];
	};

	return {
		nonJsonResponseMessage,
		getCredentialType,
		getErrcodeHint,
		assertErrcode,
		request,
		requestAllPages,
		execute,
	};
};

/** 接口路径需满足的格式：以单个 / 开头，且后面不紧跟 / 或 \。 */
const PATH_PATTERN = /^\/(?![/\\])/;

/** 校验接口路径解析后仍指向原主机时使用的探测地址。 */
const PROBE_ORIGIN = 'https://probe.invalid';

/** 通用接口支持的请求方法。 */
const GENERIC_METHODS: IHttpRequestMethods[] = ['GET', 'POST'];

/** 判断接口路径以单个 / 开头，且按 URL 规则解析后不会改变主机。 */
export const isRelativePath = (path: string): boolean => {
	if (!PATH_PATTERN.test(path)) return false;
	try {
		return new URL(path, PROBE_ORIGIN).origin === PROBE_ORIGIN;
	} catch {
		return false;
	}
};

/** 读取并校验「接口路径」，拆分为不带查询串的路径与路径中的查询参数，报错说明以 examplePath 为例。 */
export const parseGenericPath = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	examplePath: string,
): { url: string; qs: IDataObject } => {
	const path = String(ctx.getNodeParameter('path', itemIndex, '')).trim();
	if (!isRelativePath(path)) {
		throw new NodeOperationError(ctx.getNode(), '接口路径需以 / 开头，且不能是完整地址', {
			itemIndex,
			description: `例如 ${examplePath}，节点会把它拼接到凭证中的接口基础地址之后`,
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
export const readGenericQueryParameters = (
	ctx: IExecuteFunctions,
	itemIndex: number,
): IDataObject => {
	const collection = ctx.getNodeParameter('queryParameters', itemIndex, {}) as IDataObject;
	const list = (collection.parameters ?? []) as Array<{ name?: unknown; value?: unknown }>;
	const qs: IDataObject = {};
	for (const { name, value } of list) {
		const key = String(name ?? '').trim();
		if (key) qs[key] = value as IDataObject[string];
	}
	return qs;
};

/** 查询参数中出现 access_token（不区分大小写）时抛出 NodeOperationError。 */
export const assertNoAccessToken = (
	ctx: IExecuteFunctions,
	qs: IDataObject,
	itemIndex: number,
): void => {
	if (Object.keys(qs).some((key) => key.toLowerCase() === 'access_token')) {
		throw new NodeOperationError(ctx.getNode(), '不需要填写 access_token', {
			itemIndex,
			description: 'access_token 由节点根据凭证自动附加，请从接口路径与查询参数中删除',
		});
	}
};

/** 读取并校验「JSON 请求体」，兼容表达式直接返回对象，结果必须是 JSON 对象。 */
export const readGenericJsonBody = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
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

/** 在本地完成校验并构造通用接口的请求选项，路径报错说明以 examplePath 为例。 */
export const buildGenericApiRequest = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	examplePath: string,
): IHttpRequestOptions => {
	const raw = String(ctx.getNodeParameter('method', itemIndex, 'GET'))
		.trim()
		.toUpperCase();
	const method = GENERIC_METHODS.find((value) => value === raw);
	if (!method) {
		throw new NodeOperationError(ctx.getNode(), `请求方法只支持 GET 或 POST：${raw}`, {
			itemIndex,
		});
	}
	const { url, qs: pathQs } = parseGenericPath(ctx, itemIndex, examplePath);
	const qs = { ...pathQs, ...readGenericQueryParameters(ctx, itemIndex) };
	assertNoAccessToken(ctx, qs, itemIndex);
	if (method !== 'POST') return { method, url, qs };
	return { method, url, qs, body: readGenericJsonBody(ctx, itemIndex) };
};
