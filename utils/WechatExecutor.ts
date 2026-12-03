import {
	ICredentialDataDecryptedObject,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import {
	LegacyPagination,
	Operation,
	OperationResult,
	Pagination,
	RequestContext,
	Resource,
	WechatExecutor,
	WechatExecutorConfig,
} from './ExecutorTypes';
import {
	buildRoutingRequest,
	createHttpClient,
	getErrcode,
	isPlainObject,
	matchErrcodeHint,
	parseFullResponse,
} from './ExecutorRequest';
import { assertUploadBinary, toUploadSource, withDeclaredBinaryKeys } from './ExecutorUpload';
import {
	buildProxyOptions,
	isProxyEnabled,
	PROXY_HINT,
	TOKEN_ERROR_PREFIX,
} from './CredentialProxy';
import {
	cursorParamOf,
	firstPageCursor,
	nextPageStep,
	readPath,
	toPageRecord,
	toRecordList,
} from './ExecutorPagination';

export type {
	OperationResult,
	OperationExecute,
	RequestBuilder,
	LegacyPagination,
	PageItemsSource,
	CursorPagination,
	OffsetPagination,
	MaxIdPagination,
	Pagination,
	Resource,
	Operation,
	ErrcodeSource,
	ErrcodeHint,
	ErrcodeHints,
	RequestContext,
	RequestOptionsSource,
	CustomApiCallError,
	WechatExecutorProtocol,
	WechatExecutorConfig,
	WechatExecutor,
} from './ExecutorTypes';
export {
	isPlainObject,
	pruneEmpty,
	getErrcode,
	matchErrcodeHint,
	createHttpClient,
	parseDispositionFileName,
	parseFullResponse,
	buildRoutingRequest,
} from './ExecutorRequest';
export {
	BINARY_PROPERTY_SUFFIX,
	BINARY_FIELD_LABEL,
	toUploadSource,
	assertUploadBinary,
} from './ExecutorUpload';
export {
	isRelativePath,
	parseGenericPath,
	readGenericQueryParameters,
	assertNoAccessToken,
	readGenericJsonBody,
	buildGenericApiRequest,
} from './GenericApiRequest';

/** n8n 自动注入的「Custom API Call」选项在资源与操作下拉中的取值。 */
export const CUSTOM_API_CALL_KEY = '__CUSTOM_API_CALL__';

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

/** 校验启用代理的凭证中的「代理地址」，不合法时抛出带 itemIndex 的 NodeOperationError。 */
const assertProxyUrl = (
	ctx: IExecuteFunctions,
	credentials: ICredentialDataDecryptedObject,
	itemIndex?: number,
): void => {
	try {
		buildProxyOptions(credentials);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), (error as Error).message, { itemIndex });
	}
};

/** 判断错误是否已是换取 access_token 的报错或已带代理提示。 */
const hasProxyContext = (message: unknown, description: unknown): boolean =>
	(typeof message === 'string' && message.startsWith(TOKEN_ERROR_PREFIX)) ||
	[message, description].some((text) => typeof text === 'string' && text.includes(PROXY_HINT));

/** 把启用代理时发请求抛出的错误转换为说明中附带代理提示的 NodeApiError，不需要附加时返回原错误。 */
const toProxyRequestError = (
	ctx: IExecuteFunctions,
	error: unknown,
	itemIndex?: number,
): unknown => {
	const { message, description, httpCode, messages } = (error ?? {}) as {
		message?: unknown;
		description?: unknown;
		httpCode?: unknown;
		messages?: unknown;
	};
	if (hasProxyContext(message, description)) return error;
	const text = typeof message === 'string' ? message : String(error);
	const original = typeof description === 'string' ? description : undefined;
	const code = typeof httpCode === 'string' && httpCode ? httpCode : undefined;
	const wrapped = new NodeApiError(
		ctx.getNode(),
		{ message: text, description: original, httpCode: code } as JsonObject,
		{
			message: text,
			description: [original, PROXY_HINT].filter(Boolean).join('；'),
			itemIndex,
			...(code && { httpCode: code }),
		},
	);
	wrapped.message = text;
	if (Array.isArray(messages)) {
		const kept = messages.filter((entry): entry is string => typeof entry === 'string');
		wrapped.messages = [...new Set([...kept, ...wrapped.messages])];
	}
	return wrapped;
};

/** 执行发请求的步骤，失败时改抛附带代理提示的错误。 */
const withProxyHint = async <T>(
	ctx: IExecuteFunctions,
	step: () => Promise<T>,
	itemIndex?: number,
): Promise<T> => {
	try {
		return await step();
	} catch (error) {
		throw toProxyRequestError(ctx, error, itemIndex);
	}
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
			const tokenCredentials = await ctx.getCredentials(credentialType);
			const proxyEnabled = isProxyEnabled(tokenCredentials);
			if (proxyEnabled) assertProxyUrl(ctx, tokenCredentials, itemIndex);
			const send = <T>(step: () => Promise<T>) =>
				proxyEnabled ? withProxyHint(ctx, step, itemIndex) : step();
			const { httpClient, credentials } = await send(async () =>
				createHttpClient(ctx, credentialType),
			);
			const options = await buildOptions();
			result = await parseFullResponse(
				ctx,
				await send(async () => httpClient.request(ctx, options)),
				nonJsonResponseMessage,
				itemIndex,
			);
			const errcode = getErrcode(result.json);
			if (errcode !== undefined && tokenInvalidErrcodes.includes(errcode)) {
				const replayOptions = await buildOptions();
				const replayed = await send(async () =>
					httpClient.preAuthentication(
						ctx,
						credentials as ICredentialDataDecryptedObject,
						replayOptions,
					),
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
					(Resource & Record<string, unknown>) | undefined;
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
