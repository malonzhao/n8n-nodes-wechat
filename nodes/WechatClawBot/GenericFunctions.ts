import { randomBytes } from 'crypto';
import {
	FunctionsBase,
	ICredentialDataDecryptedObject,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	NodeOperationError,
} from 'n8n-workflow';
import {
	createWechatExecutor,
	CustomApiCallError,
	ErrcodeHints,
	ErrcodeSource,
	isPlainObject,
	RequestContext,
	RequestOptionsSource,
	WechatExecutorProtocol,
} from '../../utils/WechatExecutor';

export { CUSTOM_API_CALL_KEY, isPlainObject, pruneEmpty } from '../../utils/WechatExecutor';
export type {
	ErrcodeHint,
	ErrcodeSource,
	RequestContext,
	RequestOptionsSource,
} from '../../utils/WechatExecutor';

/** iLink Bot 接口的默认基础地址，登录接口固定使用该地址。 */
export const DEFAULT_BASE_URL = 'https://ilinkai.weixin.qq.com';

/** 请求头 iLink-App-Id 的取值。 */
export const ILINK_APP_ID = 'bot';

/** 凭证未填写插件版本时声明的 channel_version。 */
export const DEFAULT_CHANNEL_VERSION = '2.4.10/n8n-nodes-wechat';

/** 凭证未填写 Bot 标识时声明的 bot_agent。 */
export const DEFAULT_BOT_AGENT = 'n8n-nodes-wechat/1';

/** ClawBot 凭证类型名。 */
export const CREDENTIAL_TYPE = 'wechatClawBotApi';

/** 响应中需要以字符串无损输出的 uint64 消息 ID 字段名。 */
const LOSSLESS_ID_KEYS = new Set(['message_id', 'msg_id', 'svr_id']);

/** 版本号开头的「主.次.修订」格式，允许 v 或 V 前缀。 */
const VERSION_PATTERN = /^[vV]?(\d+)\.(\d+)\.(\d+)/;

/** 从指定位置开始匹配不带小数与指数部分的 JSON 整数。 */
const INTEGER_PATTERN = /-?\d+(?![\d.eE])/y;

/** JSON 允许的空白字符。 */
const JSON_WHITESPACE = new Set([' ', '\t', '\n', '\r']);

/** 读取凭证中的文本设置，留空或只含空白时返回默认值。 */
const readSetting = (value: unknown, fallback: string): string =>
	typeof value === 'string' && value.trim() ? value.trim() : fallback;

/** 把版本号开头的「主.次.修订」编码为 iLink-App-ClientVersion，无法识别时返回 0。 */
export const encodeClientVersion = (channelVersion: string): string => {
	const match = VERSION_PATTERN.exec(channelVersion.trim());
	if (!match) return '0';
	const [major, minor, patch] = match.slice(1).map((part) => Number(part) & 0xff);
	return String((major << 16) | (minor << 8) | patch);
};

/** 生成请求头 X-WECHAT-UIN：随机 uint32 的十进制字符串再做 base64。 */
const randomWechatUin = (): string =>
	Buffer.from(String(randomBytes(4).readUInt32BE(0)), 'utf8').toString('base64');

/** 生成 iLink 公共请求头，传入凭证时追加鉴权类型与随机 UIN，Authorization 由凭证注入。 */
export const buildIlinkHeaders = (credentials?: ICredentialDataDecryptedObject): IDataObject => {
	const channelVersion = readSetting(credentials?.channel_version, DEFAULT_CHANNEL_VERSION);
	const headers: IDataObject = {
		'iLink-App-Id': ILINK_APP_ID,
		'iLink-App-ClientVersion': encodeClientVersion(channelVersion),
	};
	if (!credentials) return headers;
	return {
		...headers,
		AuthorizationType: 'ilink_bot_token',
		'X-WECHAT-UIN': randomWechatUin(),
	};
};

/** 在请求体中合并 base_info 的 channel_version 与 bot_agent，凭证留空时用默认值。 */
export const withBaseInfo = (
	body: IDataObject,
	credentials?: ICredentialDataDecryptedObject,
): IDataObject => ({
	...body,
	base_info: {
		...(isPlainObject(body.base_info) ? (body.base_info as IDataObject) : {}),
		channel_version: readSetting(credentials?.channel_version, DEFAULT_CHANNEL_VERSION),
		bot_agent: readSetting(credentials?.bot_agent, DEFAULT_BOT_AGENT),
	},
});

/** 返回从指定位置起第一个非空白字符的下标。 */
const skipWhitespace = (text: string, index: number): number => {
	let i = index;
	while (i < text.length && JSON_WHITESPACE.has(text[i])) i++;
	return i;
};

/** 返回从开引号起整个 JSON 字符串结束后的下标。 */
const stringTokenEnd = (text: string, start: number): number => {
	let i = start + 1;
	while (i < text.length) {
		if (text[i] === '\\') i += 2;
		else if (text[i] === '"') return i + 1;
		else i++;
	}
	return text.length;
};

/** 把带引号的 JSON 字符串片段解码为键名，含转义时按 JSON 解码，非法时返回空串。 */
const decodeKey = (token: string): string => {
	if (!token.includes('\\')) return token.slice(1, -1);
	try {
		return String(JSON.parse(token));
	} catch {
		return '';
	}
};

/** 解析 JSON 文本，把 message_id、msg_id、svr_id 的整数值保留为原样的十进制字符串。 */
export const parseIlinkJson = (text: string): IDataObject => {
	const chunks: string[] = [];
	let copied = 0;
	let i = 0;
	while (i < text.length) {
		if (text[i] !== '"') {
			i++;
			continue;
		}
		const end = stringTokenEnd(text, i);
		const colon = skipWhitespace(text, end);
		if (text[colon] !== ':' || !LOSSLESS_ID_KEYS.has(decodeKey(text.slice(i, end)))) {
			i = end;
			continue;
		}
		const valueStart = skipWhitespace(text, colon + 1);
		INTEGER_PATTERN.lastIndex = valueStart;
		const match = INTEGER_PATTERN.exec(text);
		if (!match) {
			i = end;
			continue;
		}
		chunks.push(text.slice(copied, valueStart), `"${match[0]}"`);
		copied = valueStart + match[0].length;
		i = copied;
	}
	chunks.push(text.slice(copied));
	return JSON.parse(chunks.join('')) as IDataObject;
};

/** 读取响应中存在的数值字段，不存在时返回 undefined。 */
const readCode = (data: IDataObject, field: string): number | undefined => {
	const value = data[field];
	return value === undefined || value === null ? undefined : Number(value);
};

/** 读取 iLink 响应的错误码：优先取不为 0 的 ret，其次取不为 0 的 errcode，都没有时返回 undefined。 */
export const readIlinkErrcode = (data: unknown): number | undefined => {
	if (!isPlainObject(data)) return undefined;
	const ret = readCode(data as IDataObject, 'ret');
	if (ret !== undefined && ret !== 0) return ret;
	const errcode = readCode(data as IDataObject, 'errcode');
	if (errcode !== undefined && errcode !== 0) return errcode;
	return undefined;
};

/** 列出响应中存在的 ret 与 errcode，用于错误信息。 */
export const describeIlinkError = (data: unknown): string => {
	if (!isPlainObject(data)) return '';
	return ['ret', 'errcode']
		.filter((field) => data[field] !== undefined && data[field] !== null)
		.map((field) => `${field}=${data[field]}`)
		.join('，');
};

/** 由已读取的凭证得出接口地址，留空时用默认地址，并去掉末尾的斜杠。 */
export const baseURLFromCredentials = (credentials: ICredentialDataDecryptedObject): string =>
	readSetting(credentials.baseurl, DEFAULT_BASE_URL).replace(/\/+$/, '');

/** 读取凭证中的接口地址，留空时用默认地址，并去掉末尾的斜杠。 */
export const resolveBaseURL = async (
	ctx: Pick<FunctionsBase, 'getCredentials'>,
	credentialType: string = CREDENTIAL_TYPE,
): Promise<string> => baseURLFromCredentials(await ctx.getCredentials(credentialType));

/** 为使用凭证的请求补上 iLink 请求头，并在请求体中合并 base_info。 */
const prepareRequest = async (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	credentialType: string,
): Promise<IHttpRequestOptions> => {
	const credentials = await ctx.getCredentials(credentialType);
	const prepared: IHttpRequestOptions = {
		...options,
		headers: { ...(options.headers ?? {}), ...buildIlinkHeaders(credentials) },
	};
	if (isPlainObject(options.body)) {
		prepared.body = withBaseInfo(options.body as IDataObject, credentials);
	} else if (options.body === undefined && options.method === 'POST') {
		prepared.body = withBaseInfo({}, credentials);
	}
	return prepared;
};

/** iLink Bot 接口的协议扩展：读取凭证中的地址、补齐公共元数据、无损解析消息 ID 并按 ret 与 errcode 判定。 */
const ILINK_PROTOCOL: WechatExecutorProtocol = {
	resolveBaseURL,
	prepareRequest,
	parseBody: parseIlinkJson,
	readErrcode: readIlinkErrcode,
	describeError: describeIlinkError,
};

/** 常见错误码对应的排查提示。 */
export const ERRCODE_HINTS: ErrcodeHints = {
	[-14]: {
		hint: '令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」',
	},
	[-2]: {
		hint: '请求参数缺失或无效：请检查「接收方(to_user_id)」「用户ID(ilink_user_id)」是否填写；如果是在主动发送，请让用户先在微信里给 ClawBot 发一条消息再重试',
	},
	[-4]: {
		hint: '无法获取输入状态凭据：请让用户先在微信里给 ClawBot 发一条消息再重试',
	},
};

/** 资源名到凭证类型的映射，未列出的资源不需要凭证。 */
const RESOURCE_CREDENTIALS: Record<string, string> = {
	message: CREDENTIAL_TYPE,
};

/** 选中 Custom API Call 时的报错，ClawBot 接口无法通过 HTTP Request 节点调用。 */
const customApiCallError: CustomApiCallError = (ctx, _resource, _operation, itemIndex) =>
	new NodeOperationError(ctx.getNode(), 'Wechat ClawBot 节点不支持 Custom API Call', {
		itemIndex,
		description:
			'ClawBot 接口需要额外的请求头与 base_info，HTTP Request 节点无法补齐，请使用本节点提供的操作',
	});

/** ClawBot 节点的共用执行器实例。 */
const clawBot = createWechatExecutor({
	productName: 'ClawBot',
	baseURL: DEFAULT_BASE_URL,
	tokenInvalidErrcodes: [],
	resourceCredentials: RESOURCE_CREDENTIALS,
	errcodeHints: ERRCODE_HINTS,
	customApiCallError,
	staticAuthCredentials: [CREDENTIAL_TYPE],
	protocol: ILINK_PROTOCOL,
});

/** 接口响应无法解析为 JSON 时的错误信息。 */
export const NON_JSON_RESPONSE_MESSAGE = clawBot.nonJsonResponseMessage;

/** 返回资源对应的凭证类型。 */
export const getCredentialType = (resource: string): string | undefined =>
	clawBot.getCredentialType(resource);

/** 返回错误码在指定来源下适用的提示，来源不匹配时返回 undefined。 */
export const getErrcodeHint = (errcode: number, source: ErrcodeSource = {}): string | undefined =>
	clawBot.getErrcodeHint(errcode, source);

/** ret 或 errcode 存在且不为 0 时抛出 NodeApiError，按来源附上适用的提示。 */
export const assertErrcode = (
	ctx: IExecuteFunctions,
	data: unknown,
	itemIndex?: number,
	source: ErrcodeSource = {},
) => clawBot.assertErrcode(ctx, data, itemIndex, source);

/** 以 ClawBot 凭证调用 iLink Bot 接口，返回输出 item，ret 或 errcode 不为 0 时抛错；传入函数时每次发送前重新构造请求选项。 */
export const clawBotRequest = async (
	ctx: IExecuteFunctions,
	source: RequestOptionsSource,
	{ credentialType = CREDENTIAL_TYPE, itemIndex, resource }: RequestContext = {},
): Promise<INodeExecutionData> =>
	clawBot.request(ctx, source, { credentialType, itemIndex, resource });

/** ClawBot 节点的通用执行器，逐项执行并按 ret 与 errcode 判定成败。 */
export const executeClawBot = async (
	ctx: IExecuteFunctions,
	resources: Record<string, unknown>,
): Promise<INodeExecutionData[][]> => clawBot.execute(ctx, resources);
