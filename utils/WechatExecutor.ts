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

/** 没有 kind 字段的游标分页声明，沿用企业微信原有的翻页逻辑。 */
export interface LegacyPagination {
	kind?: undefined;
	itemsField: string;
	cursorParam: string;
	nextCursorField: string;
}

/** 声明了 kind 的分页共有的记录字段配置，itemsField 是 itemsPath 的别名。 */
export interface PageItemsSource {
	itemsPath?: string;
	itemsField?: string;
	wrapKey?: string;
}

/** 按响应中的下一页游标翻页的声明。 */
export interface CursorPagination extends PageItemsSource {
	kind: 'cursor';
	cursorParam: string;
	nextCursorField: string;
	pageSizeParam?: string;
	firstCursor?: string | number;
}

/** 按偏移量翻页、以响应中的总数判定结束的声明。 */
export interface OffsetPagination extends PageItemsSource {
	kind: 'offset';
	offsetParam: string;
	countParam: string;
	totalField: string;
}

/** 以本页记录中最大的 ID 作为下一页游标的声明。 */
export interface MaxIdPagination extends PageItemsSource {
	kind: 'maxId';
	cursorParam: string;
	idField: string;
	pageSizeParam: string;
	firstCursor: string | number;
}

/** 「返回全部」自动分页的声明。 */
export type Pagination = LegacyPagination | CursorPagination | OffsetPagination | MaxIdPagination;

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

/** 不同于微信 errcode 约定的接口协议扩展点，请求相关字段只作用于静态鉴权凭证，readErrcode 与 describeError 作用于整个执行器实例。 */
export interface WechatExecutorProtocol {
	resolveBaseURL?: (ctx: IExecuteFunctions, credentialType: string) => Promise<string> | string;
	prepareRequest?: (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		credentialType: string,
	) => Promise<IHttpRequestOptions> | IHttpRequestOptions;
	parseBody?: (text: string) => IDataObject;
	readErrcode?: (data: unknown) => number | undefined;
	describeError?: (data: unknown) => string;
}

/** 共用执行器的节点配置。 */
export interface WechatExecutorConfig {
	productName: string;
	baseURL: string;
	tokenInvalidErrcodes: number[];
	resourceCredentials: Record<string, string>;
	errcodeHints: ErrcodeHints;
	customApiCallError: CustomApiCallError;
	staticAuthCredentials: string[];
	protocol?: WechatExecutorProtocol;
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

/** 上传操作中「二进制字段」参数的显示名。 */
export const BINARY_FIELD_LABEL = '二进制字段';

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

/** 请求体中的二进制字段名为空，或输入 item 中没有该字段的二进制数据时抛出 NodeOperationError，值为二进制数据对象时不校验。 */
export const assertUploadBinary = (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	itemIndex: number,
): void => {
	const { body } = options;
	if (!isPlainObject(body)) return;
	const binary = ctx.getInputData()[itemIndex]?.binary ?? {};
	for (const [key, value] of Object.entries(body)) {
		if (!key.endsWith(BINARY_PROPERTY_SUFFIX) || isPlainObject(value)) continue;
		const field = value === undefined || value === null ? '' : String(value);
		if (!field) {
			throw new NodeOperationError(ctx.getNode(), `「${BINARY_FIELD_LABEL}」不能为空`, {
				itemIndex,
				description: `请在「${BINARY_FIELD_LABEL}」中填写输入 item 里存放要上传文件的二进制字段名，默认为 data`,
			});
		}
		if (!binary[field]) {
			throw new NodeOperationError(
				ctx.getNode(),
				`输入 item 中没有「${BINARY_FIELD_LABEL}」指定的二进制数据：${field}`,
				{
					itemIndex,
					description: `请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「${BINARY_FIELD_LABEL}」`,
				},
			);
		}
	}
};

/** 把 routing 模板中声明、但因值为空被剔除的二进制键以空串补回请求体，供上传前校验使用。 */
const withDeclaredBinaryKeys = (
	operation: Operation,
	options: IHttpRequestOptions,
): IHttpRequestOptions => {
	const template = operation.option.routing?.request?.body;
	const { body } = options;
	if (!isPlainObject(template) || !isPlainObject(body)) return options;
	const missing = Object.keys(template).filter(
		(key) => key.endsWith(BINARY_PROPERTY_SUFFIX) && !(key in body),
	);
	if (!missing.length) return options;
	return { ...options, body: { ...body, ...Object.fromEntries(missing.map((key) => [key, ''])) } };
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

/** 按点号路径读取对象中的字段，路径中途不是对象时返回 undefined。 */
const readPath = (data: unknown, path: string): unknown =>
	path
		.split('.')
		.reduce<unknown>((value, key) => (isPlainObject(value) ? value[key] : undefined), data);

/** 把记录字段的值统一为记录列表，数组原样返回，单个对象视为一条记录，其他值视为没有记录。 */
const toRecordList = (value: unknown): unknown[] => {
	if (Array.isArray(value)) return value;
	if (isPlainObject(value)) return [value];
	return [];
};

/** 判断游标是否为空。 */
const isEmptyCursor = (value: unknown): boolean =>
	value === undefined || value === null || value === '';

/** 从请求参数中读取每页大小，未声明或不是正数时返回 undefined。 */
const readPageSize = (params: IDataObject, pageSizeParam?: string): number | undefined => {
	if (!pageSizeParam) return undefined;
	const size = Number(params[pageSizeParam]);
	return Number.isFinite(size) && size > 0 ? size : undefined;
};

/** 返回本页记录中 idField 按数值取的最大值，没有可用的数值时返回 undefined。 */
const maxRecordId = (list: unknown[], idField: string): number | undefined => {
	const ids = list
		.map((record) => (isPlainObject(record) ? Number(record[idField]) : NaN))
		.filter((id) => Number.isFinite(id));
	return ids.length ? Math.max(...ids) : undefined;
};

/** 声明了 kind 的分页在翻完一页后的结果：结束，或携带下一页的游标及其来源说明。 */
type PageStep = { done: true } | { done: false; cursor: unknown; source: string };

/** 按分页声明计算第一页的游标，undefined 表示第一页不携带游标参数。 */
const firstPageCursor = (pagination: Exclude<Pagination, LegacyPagination>): unknown => {
	if (pagination.kind === 'offset') return 0;
	return pagination.firstCursor;
};

/** 按分页声明返回存放游标或偏移量的请求参数名。 */
const cursorParamOf = (pagination: Exclude<Pagination, LegacyPagination>): string =>
	pagination.kind === 'offset' ? pagination.offsetParam : pagination.cursorParam;

/** 按分页声明与本页响应判定是否结束，未结束时给出下一页的游标。 */
const nextPageStep = (
	pagination: Exclude<Pagination, LegacyPagination>,
	json: IDataObject,
	list: unknown[],
	params: IDataObject,
	cursor: unknown,
	fetched: number,
): PageStep => {
	if (pagination.kind === 'offset') {
		const total = Number(readPath(json, pagination.totalField));
		if (fetched >= total) return { done: true };
		return {
			done: false,
			cursor: Number(cursor) + list.length,
			source: `计算出的 ${pagination.offsetParam} `,
		};
	}
	const pageSize = readPageSize(params, pagination.pageSizeParam);
	if (pageSize !== undefined && list.length < pageSize) return { done: true };
	if (pagination.kind === 'maxId') {
		const next = maxRecordId(list, pagination.idField);
		if (next === undefined) return { done: true };
		return { done: false, cursor: next, source: `返回记录中 ${pagination.idField} 的最大值` };
	}
	const next = readPath(json, pagination.nextCursorField);
	if (isEmptyCursor(next)) return { done: true };
	return { done: false, cursor: next, source: `返回的 ${pagination.nextCursorField} ` };
};

/** 把单条记录转换为输出 item，字符串记录在声明了 wrapKey 时包装为对象。 */
const toPageRecord = (record: unknown, wrapKey?: string): INodeExecutionData => {
	if (typeof record === 'string' && wrapKey) return { json: { [wrapKey]: record } };
	return { json: (record ?? {}) as IDataObject };
};

/** 把产品名作为中文句子开头使用，以 ASCII 字母或数字结尾时补一个半角空格。 */
const toProductLabel = (productName: string): string =>
	/[A-Za-z0-9]$/.test(productName) ? `${productName} ` : productName;

/** 把响应体统一为文本，已被解析成对象等非文本形态时返回 undefined。 */
const readResponseText = (body: unknown): string | undefined => {
	if (typeof body === 'string') return body;
	if (Buffer.isBuffer(body)) return body.toString('utf8');
	if (body instanceof ArrayBuffer) return Buffer.from(body).toString('utf8');
	if (ArrayBuffer.isView(body)) {
		return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8');
	}
	return undefined;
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
		protocol,
	} = config;
	const productLabel = toProductLabel(productName);
	const nonJsonResponseMessage = `${productLabel}接口返回的内容不是 JSON`;

	const getCredentialType: WechatExecutor['getCredentialType'] = (resource) =>
		resourceCredentials[resource];

	const getErrcodeHint: WechatExecutor['getErrcodeHint'] = (errcode, source = {}) =>
		matchErrcodeHint(errcodeHints, errcode, source);

	const readErrcode = protocol?.readErrcode ?? getErrcode;

	const assertErrcode: WechatExecutor['assertErrcode'] = (ctx, data, itemIndex, source = {}) => {
		const errcode = readErrcode(data);
		if (errcode === undefined || errcode === 0) return;
		const { errmsg = '' } = data as IDataObject;
		const detail = protocol
			? `${protocol.describeError?.(data) || `errcode=${errcode}`}，errmsg=${errmsg}`
			: `errcode=${errcode}，errmsg=${errmsg}`;
		throw new NodeApiError(ctx.getNode(), data as JsonObject, {
			message: `${productLabel}接口返回错误：${detail}`,
			description: getErrcodeHint(errcode, source),
			itemIndex,
		});
	};

	const parseProtocolBody = (
		ctx: IExecuteFunctions,
		body: unknown,
		itemIndex?: number,
	): IDataObject => {
		const text = readResponseText(body);
		if (text === undefined && (body === undefined || body === null)) return {};
		if (text !== undefined && !text.trim()) return {};
		let parsed: unknown = body;
		if (text !== undefined) {
			try {
				parsed = protocol?.parseBody ? protocol.parseBody(text) : JSON.parse(text);
			} catch (error) {
				throw new NodeOperationError(ctx.getNode(), nonJsonResponseMessage, {
					itemIndex,
					description: error.message,
				});
			}
		}
		if (!isPlainObject(parsed)) {
			throw new NodeOperationError(ctx.getNode(), nonJsonResponseMessage, {
				itemIndex,
				description: '响应不是 JSON 对象',
			});
		}
		return parsed as IDataObject;
	};

	const requestWithProtocol = async (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		credentialType: string,
		itemIndex?: number,
	): Promise<INodeExecutionData> => {
		const resolved = protocol?.resolveBaseURL
			? await protocol.resolveBaseURL(ctx, credentialType)
			: baseURL;
		const merged: IHttpRequestOptions = { baseURL: resolved, json: true, ...options };
		const prepared = protocol?.prepareRequest
			? await protocol.prepareRequest(ctx, merged, credentialType)
			: merged;
		const final: IHttpRequestOptions = { ...prepared, encoding: 'arraybuffer' };
		delete final.returnFullResponse;
		const body = await ctx.helpers.httpRequestWithAuthentication.call(ctx, credentialType, final);
		return { json: parseProtocolBody(ctx, body, itemIndex) };
	};

	const request: WechatExecutor['request'] = async (
		ctx,
		source,
		{ credentialType, itemIndex, resource },
	) => {
		const buildOptions = async () => (typeof source === 'function' ? await source() : source);
		let result: INodeExecutionData;
		if (protocol && staticAuthCredentials.includes(credentialType)) {
			result = await requestWithProtocol(ctx, await buildOptions(), credentialType, itemIndex);
		} else if (staticAuthCredentials.includes(credentialType)) {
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

	const requestLegacyPages = async (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		{ itemsField, cursorParam, nextCursorField }: LegacyPagination,
		context: RequestContext & { credentialType: string; itemIndex: number },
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
			const { json } = await request(ctx, { ...options, [target]: params }, context);
			const list = json[itemsField];
			if (Array.isArray(list)) {
				for (const record of list) records.push({ json: (record ?? {}) as IDataObject });
			}
			const next = String(json[nextCursorField] ?? '');
			if (seen.has(next)) {
				throw new NodeOperationError(ctx.getNode(), `分页游标重复，已停止翻页：${next}`, {
					itemIndex,
					description: `${productLabel}返回的 ${nextCursorField} 与之前的页相同，继续翻页会无限循环`,
				});
			}
			seen.add(next);
			cursor = next;
		} while (cursor);
		return records;
	};

	const requestKindPages = async (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		pagination: Exclude<Pagination, LegacyPagination>,
		context: RequestContext & { credentialType: string; itemIndex: number },
	): Promise<INodeExecutionData[]> => {
		const { itemIndex } = context;
		const target = options.body !== undefined ? 'body' : 'qs';
		const base = { ...((options[target] ?? {}) as IDataObject) };
		const itemsPath = pagination.itemsPath ?? pagination.itemsField ?? '';
		const cursorParam = cursorParamOf(pagination);
		const records: INodeExecutionData[] = [];
		const seen = new Set<string>();
		let cursor = firstPageCursor(pagination);
		if (cursor !== undefined) seen.add(String(cursor));
		for (;;) {
			const params = { ...base };
			if (cursor === undefined) delete params[cursorParam];
			else params[cursorParam] = cursor as IDataObject[string];
			const { json } = await request(ctx, { ...options, [target]: params }, context);
			const list = toRecordList(readPath(json, itemsPath));
			for (const record of list) records.push(toPageRecord(record, pagination.wrapKey));
			if (!list.length) break;
			const step = nextPageStep(pagination, json, list, params, cursor, records.length);
			if (step.done) break;
			const key = String(step.cursor);
			if (seen.has(key)) {
				throw new NodeOperationError(ctx.getNode(), `分页游标重复，已停止翻页：${key}`, {
					itemIndex,
					description: `${productLabel}${step.source}与之前的页相同，继续翻页会无限循环`,
				});
			}
			seen.add(key);
			cursor = step.cursor;
		}
		return records;
	};

	const requestAllPages: WechatExecutor['requestAllPages'] = async (
		ctx,
		options,
		pagination,
		context,
	) =>
		pagination.kind === undefined
			? requestLegacyPages(ctx, options, pagination, context)
			: requestKindPages(ctx, options, pagination, context);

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
					if (pagination && ctx.getNodeParameter('returnAll', i, false) === true) {
						result = await requestAllPages(ctx, options, pagination, requestContext);
					} else {
						assertUploadBinary(
							ctx,
							operation.buildRequest ? options : withDeclaredBinaryKeys(operation, options),
							i,
						);
						result = await request(ctx, toUploadSource(ctx, options, i), requestContext);
					}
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
		throw new NodeOperationError(ctx.getNode(), '「接口路径」需以 / 开头，且不能是完整地址', {
			itemIndex,
			description: `例如 ${examplePath}，节点会把它拼接到接口域名之后（公众号为 https://api.weixin.qq.com，企业微信为 https://qyapi.weixin.qq.com）`,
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
			description: 'access_token 由节点根据凭证自动附加，请从「接口路径」与「查询参数」中删除',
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
			throw new NodeOperationError(ctx.getNode(), '「JSON 请求体」不是合法的 JSON 对象', {
				itemIndex,
				description: error.message,
			});
		}
	}
	if (!isPlainObject(body)) {
		throw new NodeOperationError(ctx.getNode(), '「JSON 请求体」需要是 JSON 对象', { itemIndex });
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
