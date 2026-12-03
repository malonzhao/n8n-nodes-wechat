import { ICredentialDataDecryptedObject, IHttpRequestOptions, INodeProperties } from 'n8n-workflow';

/** 启用代理的凭证在请求失败时附加的排查提示。 */
export const PROXY_HINT =
	'凭证已启用代理：请确认代理服务器可以访问，并核对凭证的「代理地址」、「代理用户名」与「代理密码」';

/** 换取 access_token 失败时错误信息的统一前缀。 */
export const TOKEN_ERROR_PREFIX = '获取 access_token 失败';

/** 代理地址示例，用于 placeholder 与报错中的改法说明。 */
const PROXY_URL_EXAMPLE = 'http://203.0.113.10:3128';

/** 判断凭证是否启用了代理。 */
export const isProxyEnabled = (credentials: ICredentialDataDecryptedObject): boolean =>
	credentials.proxyEnabled === true;

/** 生成凭证的四个代理字段，whitelist 为平台中登记出口 IP 的位置。 */
export const createProxyProperties = (whitelist: string): INodeProperties[] => [
	{
		displayName: '启用代理',
		name: 'proxyEnabled',
		type: 'boolean',
		default: false,
		description:
			'Whether to send requests made with this credential through an HTTP or HTTPS proxy',
		hint: `开启后，使用该凭证的请求都经代理发出，需把代理服务器的出口 IP 加入${whitelist}；关闭开关并保存后，已填写的代理信息不会保留`,
	},
	{
		displayName: '代理地址',
		name: 'proxyUrl',
		type: 'string',
		default: '',
		required: true,
		placeholder: PROXY_URL_EXAMPLE,
		hint: '代理服务器的地址，只支持 http:// 或 https:// 开头，格式为「协议://主机:端口」，省略端口时按协议使用 80 或 443',
		displayOptions: { show: { proxyEnabled: [true] } },
	},
	{
		displayName: '代理用户名',
		name: 'proxyUsername',
		type: 'string',
		default: '',
		hint: '代理服务器要求认证时填写，留空则不向代理认证',
		displayOptions: { show: { proxyEnabled: [true] } },
	},
	{
		displayName: '代理密码',
		name: 'proxyPassword',
		type: 'string',
		typeOptions: { password: true },
		default: '',
		hint: '代理服务器要求认证时填写，与「代理用户名」配套',
		displayOptions: { show: { proxyEnabled: [true] } },
	},
];

/** 解析「代理地址」，格式不正确时返回 undefined。 */
const parseProxyUrl = (value: string): URL | undefined => {
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return undefined;
	try {
		return new URL(value);
	} catch {
		return undefined;
	}
};

/** 按凭证构造请求的 proxy 选项，未启用代理时返回 undefined，「代理地址」不合法时抛出 Error。 */
export const buildProxyOptions = (
	credentials: ICredentialDataDecryptedObject,
): IHttpRequestOptions['proxy'] | undefined => {
	if (!isProxyEnabled(credentials)) return undefined;
	const value = String(credentials.proxyUrl ?? '').trim();
	if (!value) {
		throw new Error(
			`启用代理后「代理地址」必填：请填写代理服务器地址，如 ${PROXY_URL_EXAMPLE}，或关闭「启用代理」`,
		);
	}
	const url = parseProxyUrl(value);
	if (!url) {
		throw new Error(
			`「代理地址」格式不正确：请按「协议://主机:端口」填写，如 ${PROXY_URL_EXAMPLE}`,
		);
	}
	const scheme = url.protocol.replace(/:$/, '').toLowerCase();
	if (scheme !== 'http' && scheme !== 'https') {
		throw new Error(`「代理地址」只支持 http:// 或 https:// 开头的地址，不支持 ${scheme}:// 代理`);
	}
	if (url.username || url.password) {
		throw new Error('「代理地址」中不能包含用户名或密码：请分别填写到「代理用户名」与「代理密码」');
	}
	if ((url.pathname !== '' && url.pathname !== '/') || url.search || url.hash) {
		throw new Error('「代理地址」只能包含协议、主机与端口：请去掉路径、查询参数与片段');
	}
	const proxy: NonNullable<IHttpRequestOptions['proxy']> = {
		host: url.hostname,
		port: Number(url.port) || (scheme === 'https' ? 443 : 80),
		protocol: scheme,
	};
	const username = credentials.proxyUsername;
	if (typeof username === 'string' && username) {
		proxy.auth = { username, password: String(credentials.proxyPassword ?? '') };
	}
	return proxy;
};

/** 网络错误码对应的中文原因。 */
const NETWORK_ERROR_REASONS: Record<string, string> = {
	ECONNREFUSED: '连接被拒绝',
	ECONNRESET: '连接被重置',
	ENOTFOUND: '无法解析主机名',
	EAI_AGAIN: '域名解析暂时失败',
	ETIMEDOUT: '连接超时',
	ECONNABORTED: '连接中止',
	EHOSTUNREACH: '主机不可达',
	EADDRNOTAVAIL: '地址不可用',
	ENETUNREACH: '网络不可达',
	EPROTO: '协议错误',
	EPIPE: '连接已断开',
};

/** n8n 包装错误时会把整条 message 改写为英文通用句的错误码，与 n8n-workflow 的 COMMON_ERRORS 键一致。 */
export const REWRITTEN_ERROR_CODES = [
	'ECONNREFUSED',
	'ECONNRESET',
	'ENOTFOUND',
	'ETIMEDOUT',
	'ERRADDRINUSE',
	'EADDRNOTAVAIL',
	'ECONNABORTED',
	'EHOSTUNREACH',
	'EAI_AGAIN',
	'ENOENT',
	'EISDIR',
	'ENOTDIR',
	'EACCES',
	'EEXIST',
	'EPERM',
	'GETADDRINFO',
];

/** 判断文本是否含会被 n8n 改写的错误码，不区分大小写。 */
const hasRewrittenCode = (text: string): boolean => {
	const upper = text.toUpperCase();
	return REWRITTEN_ERROR_CODES.some((code) => upper.includes(code));
};

/** 返回 message 中按整词出现的对照表错误码，不区分大小写。 */
const findNetworkErrorCode = (message: string): string | undefined =>
	Object.keys(NETWORK_ERROR_REASONS).find((key) => new RegExp(`\\b${key}\\b`, 'i').test(message));

/** 返回网络错误的中文原因，不是网络错误时返回 undefined。 */
const readNetworkErrorReason = (code: unknown, message: string): string | undefined => {
	const upperCode = typeof code === 'string' ? code.toUpperCase() : '';
	const matched = NETWORK_ERROR_REASONS[upperCode] ? upperCode : findNetworkErrorCode(message);
	if (matched === 'ECONNABORTED' && /timeout/i.test(message)) return '请求超时';
	if (matched) return NETWORK_ERROR_REASONS[matched];
	return hasRewrittenCode(upperCode) || hasRewrittenCode(message) ? '网络错误' : undefined;
};

/** 原始错误信息中代理主机名的占位符。 */
const PROXY_HOST_PLACEHOLDER = '<代理主机>';

/** 转义正则表达式中的特殊字符。 */
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 把文本中独立出现的代理主机名替换为占位符，不区分大小写。 */
const maskProxyHost = (text: string, host: string): string =>
	host
		? text.replace(
				new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(host)}(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`, 'gi'),
				PROXY_HOST_PLACEHOLDER,
			)
		: text;

/** 把换取 access_token 时的请求错误转换为带代理提示、原始信息放在 description 中的 Error，未启用代理时原样返回。 */
export const toTokenRequestError = (
	error: unknown,
	credentials: ICredentialDataDecryptedObject,
): unknown => {
	if (!isProxyEnabled(credentials)) return error;
	const { message: rawMessage, code } = (error ?? {}) as { message?: unknown; code?: unknown };
	const original = typeof rawMessage === 'string' ? rawMessage : String(error);
	const proxy = buildProxyOptions(credentials);
	const address = `${proxy?.host}:${proxy?.port}`;
	const hostRewritten = hasRewrittenCode(address);
	const masked = maskProxyHost(original, proxy?.host ?? '');
	const visible = hostRewritten ? masked : original;
	const reason =
		readNetworkErrorReason(code, masked) ?? (hasRewrittenCode(visible) ? '网络错误' : undefined);
	const via = hostRewritten ? '经代理服务器' : `经代理服务器 ${address} `;
	const detail = reason ? `${via}请求失败（${reason}）` : visible;
	return Object.assign(new Error(`${TOKEN_ERROR_PREFIX}：${detail}；${PROXY_HINT}`), {
		description: original,
	});
};
