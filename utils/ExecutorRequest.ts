import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	INodeExecutionData,
	NodeOperationError,
} from 'n8n-workflow';
import HttpRequest from './HttpRequest';
import { getNodeParameters } from './Helpers';
import { ErrcodeHints, ErrcodeSource, Operation } from './ExecutorTypes';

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
