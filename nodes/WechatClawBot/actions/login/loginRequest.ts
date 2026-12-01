import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';
import {
	buildIlinkHeaders,
	NON_JSON_RESPONSE_MESSAGE,
	parseIlinkJson,
} from '../../GenericFunctions';

/** 表示请求超时的错误码。 */
const TIMEOUT_CODES = new Set(['ECONNABORTED', 'ETIMEDOUT', 'ESOCKETTIMEDOUT']);

/** 登录接口请求的附加设置。 */
export interface LoginRequestSettings {
	action: string;
	baseURL: string;
	timeoutResult?: IDataObject;
}

/** 判断错误是否为客户端请求超时。 */
export const isTimeoutError = (error: unknown): boolean => {
	const { code, message, cause } = (error ?? {}) as {
		code?: unknown;
		message?: unknown;
		cause?: { code?: unknown };
	};
	return (
		TIMEOUT_CODES.has(String(code)) ||
		TIMEOUT_CODES.has(String(cause?.code)) ||
		/timeout/i.test(String(message ?? ''))
	);
};

/** 把响应体统一解析为对象，文本按无损规则解析，无法解析时抛出 NodeOperationError。 */
const parseLoginResponse = (
	ctx: IExecuteFunctions,
	body: unknown,
	itemIndex: number,
): IDataObject => {
	if (body === undefined || body === null || body === '') return {};
	if (typeof body !== 'string' && !Buffer.isBuffer(body)) return body as IDataObject;
	const text = Buffer.isBuffer(body) ? body.toString('utf8') : body;
	if (!text.trim()) return {};
	try {
		return parseIlinkJson(text);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), NON_JSON_RESPONSE_MESSAGE, {
			itemIndex,
			description: error.message,
		});
	}
};

/** 以不带鉴权与 base_info 的 iLink 请求头调用登录接口，返回原样响应；HTTP 失败时抛出 NodeApiError，配置了超时结果时超时返回该结果。 */
export const loginRequest = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
	options: Omit<IHttpRequestOptions, 'baseURL' | 'headers' | 'json'>,
	{ action, baseURL, timeoutResult }: LoginRequestSettings,
): Promise<IDataObject> => {
	let body: unknown;
	try {
		body = await ctx.helpers.httpRequest({
			...options,
			baseURL,
			headers: buildIlinkHeaders(),
			json: true,
		});
	} catch (error) {
		if (timeoutResult && isTimeoutError(error)) return { ...timeoutResult };
		throw new NodeApiError(ctx.getNode(), error as JsonObject, {
			itemIndex,
			message: `${action}失败：${error.message}`,
			description: `请确认 n8n 服务器能访问 ${baseURL}，稍后重试`,
		});
	}
	return parseLoginResponse(ctx, body, itemIndex);
};
