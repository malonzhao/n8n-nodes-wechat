import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	jsonParse,
	NodeOperationError,
} from 'n8n-workflow';
import { isPlainObject } from './ExecutorRequest';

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
