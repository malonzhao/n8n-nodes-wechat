import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	NodeOperationError,
} from 'n8n-workflow';
import HttpRequest from '../../utils/HttpRequest';
import { buildUploadOptions, getNodeParameters } from '../../utils/Helpers';
import {
	buildRoutingRequest,
	createWechatExecutor,
	CustomApiCallError,
	ErrcodeHints,
	ErrcodeSource,
	isPlainObject,
	RequestContext,
	RequestOptionsSource,
} from '../../utils/WechatExecutor';
import {
	IWechatOfficialAccount,
	Operation,
	RequestBuilder,
	Resource,
} from './WechatOfficialAccount.type';

/** 微信公众号服务端接口的基础地址。 */
export const BASE_URL = 'https://api.weixin.qq.com';

/** 公众号凭证类型名。 */
export const OFFICIAL_ACCOUNT_CREDENTIAL = 'wechatOfficialAccountApi';

/** 触发刷新 access_token 并重放一次的 errcode。 */
export const TOKEN_INVALID_ERRCODES = [40001, 40014, 42001];

/** 素材管理上传文件超过大小上限时的排查提示。 */
const MATERIAL_SIZE_HINT =
	'文件超过大小上限：请压缩文件后重试，语音不超过 2MB，视频不超过 10MB，缩略图不超过 64KB，「上传图文消息图片」须小于 1MB';

/** 素材管理上传的二进制数据为空时的排查提示。 */
const MATERIAL_EMPTY_HINT =
	'上传的文件内容为空：请确认「二进制字段」指定的二进制数据不为空，例如上游节点是否成功读取或下载了文件';

/** 调用来源 IP 不在白名单中（40164）的排查提示，换取 access_token 与业务接口共用。 */
export const IP_WHITELIST_HINT =
	'调用来源 IP 不在白名单中：请在公众号后台的 IP 白名单中加入出口 IP，未启用代理时为 n8n 服务器的出口 IP，启用代理时为代理服务器的出口 IP，保存后重试';

/** 常见 errcode 对应的排查提示，未限定资源的条目对所有资源生效。 */
export const ERRCODE_HINTS: ErrcodeHints = {
	40164: { hint: IP_WHITELIST_HINT },
	48001: {
		hint: '接口未授权：公众号未完成微信认证，或未获得该接口的权限；请在公众号后台的接口权限中确认该接口已开通，部分接口仅对已认证的服务号开放',
	},
	43004: {
		hint: '接收者未关注公众号：请确认该 OpenID 对应的用户已关注当前公众号，且 OpenID 是在当前公众号下获取的',
	},
	45015: {
		hint: '超过客服消息回复时限：只能在用户最近一次与公众号互动后的 48 小时内发送客服消息，互动包括发送消息、点击菜单、关注公众号、扫描带参数二维码等；超过时限请改用模板消息',
	},
	45009: {
		hint: '接口调用超过频率限制：该接口的调用次数已达上限，请降低调用频率或等额度重置后重试，可在公众号后台的接口权限中查看各接口的调用额度',
	},
	40004: {
		resource: 'material',
		hint: '素材类型不被接口支持：请检查「素材类型(type)」，「上传临时素材」不支持图文，只能选择图片、语音、视频或缩略图',
	},
	40005: {
		resource: 'material',
		hint: '文件格式不受支持：请按所选素材类型支持的格式转换文件，或改选与文件相符的「素材类型(type)」；「上传图文消息图片」只支持 jpg、png',
	},
	40006: { resource: 'material', hint: MATERIAL_SIZE_HINT },
	45001: { resource: 'material', hint: MATERIAL_SIZE_HINT },
	40009: {
		resource: 'material',
		hint: '图片过大：请压缩图片后重试，「上传图文消息图片」须小于 1MB',
	},
	40010: {
		resource: 'material',
		hint: '语音过大：语音文件不超过 2MB，请压缩或截短后重试',
	},
	40011: {
		resource: 'material',
		hint: '视频过大：视频文件不超过 10MB，请压缩后重试',
	},
	40012: {
		resource: 'material',
		hint: '缩略图过大：缩略图不超过 64KB，请压缩后重试',
	},
	40113: {
		resource: 'material',
		hint: '文件类型不受支持：请核对文件格式是否在该操作支持的范围内，以及文件名的扩展名是否与文件内容一致',
	},
	40137: {
		resource: 'material',
		hint: '不是有效图片或图片格式不受支持：请确认上传的是图片文件；「上传图文消息图片」只支持 jpg、png，其他操作支持的图片格式见「素材类型(type)」的选项说明',
	},
	41005: { resource: 'material', hint: MATERIAL_EMPTY_HINT },
	44001: { resource: 'material', hint: MATERIAL_EMPTY_HINT },
	45007: {
		resource: 'material',
		hint: '语音播放长度超过限制：语音播放长度不超过 60 秒，请截短后重试',
	},
};

/** 换取 access_token 时常见 errcode 对应的排查提示，只用于凭证的 preAuthentication。 */
export const TOKEN_ERRCODE_HINTS: Record<number, string> = {
	40013:
		'AppID 无效：请核对凭证的「开发者ID(appid)」，应填写公众号的 AppID，可在微信开发者平台「我的业务」中选择对应公众号，于「基础信息」中查看',
	40125:
		'AppSecret 无效：请核对凭证的「开发者密码(secret)」是否为该公众号当前的 AppSecret，可在微信开发者平台「我的业务」中选择对应公众号，于「基础信息 - 开发密钥」中重置获取，重置后旧值失效',
	40164: IP_WHITELIST_HINT,
};

/** 资源名到凭证类型的映射，未列出的资源不需要凭证。 */
const RESOURCE_CREDENTIALS: Record<string, string> = {
	comment: OFFICIAL_ACCOUNT_CREDENTIAL,
	customerService: OFFICIAL_ACCOUNT_CREDENTIAL,
	draft: OFFICIAL_ACCOUNT_CREDENTIAL,
	generic: OFFICIAL_ACCOUNT_CREDENTIAL,
	material: OFFICIAL_ACCOUNT_CREDENTIAL,
	menu: OFFICIAL_ACCOUNT_CREDENTIAL,
	publish: OFFICIAL_ACCOUNT_CREDENTIAL,
	template: OFFICIAL_ACCOUNT_CREDENTIAL,
	user: OFFICIAL_ACCOUNT_CREDENTIAL,
};

/** 「通用接口 - 调用接口」会自动附加并刷新 access_token 的说明。 */
const GENERIC_API_GUIDE =
	'「通用接口 - 调用接口」使用 Wechat OfficialAccount API 凭证，会自动附加 access_token，并在失效时刷新后重放请求';

/** 指向「通用接口 - 调用接口」的 Custom API Call 报错信息。 */
const CUSTOM_API_CALL_MESSAGE =
	'Wechat OfficialAccount 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」';

/** 按选中 Custom API Call 的入口与资源构造报错。 */
const customApiCallError: CustomApiCallError = (ctx, resource, operation, itemIndex) => {
	if (operation === undefined) {
		return new NodeOperationError(ctx.getNode(), CUSTOM_API_CALL_MESSAGE, {
			itemIndex,
			description: GENERIC_API_GUIDE,
		});
	}
	if (resource === 'response') {
		return new NodeOperationError(ctx.getNode(), '被动回复不支持 Custom API Call', {
			itemIndex,
			description: '被动回复只能应答 Wechat OfficialAccount Trigger 的回调，请选择具体的回复类型',
		});
	}
	return new NodeOperationError(ctx.getNode(), CUSTOM_API_CALL_MESSAGE, {
		itemIndex,
		description: `HTTP Request 节点只在 HTTP 401 时刷新凭证，而公众号 access_token 失效时返回的是 HTTP 200 加 errcode（如 40001、42001），所以在 HTTP Request 节点中使用 Wechat OfficialAccount API 凭证时，access_token 失效后不会自动刷新；${GENERIC_API_GUIDE}`,
	});
};

/** 公众号节点 v2 的共用执行器实例。 */
const officialAccount = createWechatExecutor({
	productName: '微信公众号',
	baseURL: BASE_URL,
	tokenInvalidErrcodes: TOKEN_INVALID_ERRCODES,
	resourceCredentials: RESOURCE_CREDENTIALS,
	errcodeHints: ERRCODE_HINTS,
	customApiCallError,
	staticAuthCredentials: [],
});

/** 接口响应无法解析为 JSON 时的错误信息。 */
export const NON_JSON_RESPONSE_MESSAGE = officialAccount.nonJsonResponseMessage;

/** 返回 errcode 在指定来源下适用的提示，没有登记时返回 undefined。 */
export const getErrcodeHint = (errcode: number, source: ErrcodeSource = {}): string | undefined =>
	officialAccount.getErrcodeHint(errcode, source);

/** 以公众号凭证调用接口，返回输出 item，errcode 不为 0 时抛错；传入函数时每次发送前重新构造请求选项。 */
export const officialAccountRequest = async (
	ctx: IExecuteFunctions,
	source: RequestOptionsSource,
	{ credentialType = OFFICIAL_ACCOUNT_CREDENTIAL, itemIndex, resource }: RequestContext = {},
): Promise<INodeExecutionData> =>
	officialAccount.request(ctx, source, { credentialType, itemIndex, resource });

/** 公众号节点 v2 的执行入口，逐项执行并按 errcode 判定成败。 */
export const executeOfficialAccount = async (
	ctx: IExecuteFunctions,
	resources: Record<string, unknown>,
): Promise<INodeExecutionData[][]> => officialAccount.execute(ctx, resources);

/** 把整数或整数字符串转换为数值，undefined 与空串返回 undefined，其他值抛出指出字段的 NodeOperationError。 */
export const toInteger = (
	ctx: IExecuteFunctions,
	value: unknown,
	fieldLabel: string,
	itemIndex: number,
): number | undefined => {
	if (value === undefined || value === '') return undefined;
	const text = typeof value === 'string' ? value.trim() : value;
	const parsed =
		typeof text === 'number'
			? text
			: typeof text === 'string' && /^-?\d+$/.test(text)
				? Number(text)
				: NaN;
	if (Number.isSafeInteger(parsed)) return parsed;
	throw new NodeOperationError(ctx.getNode(), `「${fieldLabel}」必须是整数：${String(value)}`, {
		itemIndex,
		description: `请把「${fieldLabel}」填写为整数，例如 123，不要包含小数点、字母或其他字符`,
	});
};

/** 返回把 labels 中列出且已填写的字段按 toInteger 转为数值后的新对象，labels 为字段名到「参数显示名(接口字段名)」的映射。 */
export const toIntegerFields = (
	ctx: IExecuteFunctions,
	params: IDataObject,
	labels: Record<string, string>,
	itemIndex: number,
): IDataObject => {
	const result = { ...params };
	for (const [key, label] of Object.entries(labels)) {
		if (result[key] !== undefined) result[key] = toInteger(ctx, result[key], label, itemIndex);
	}
	return result;
};

/** 返回按 routing 取参后用 toIntegerFields 转换请求体数值字段的 RequestBuilder，指定 bodyKey 时只转换请求体中该对象字段内的字段。 */
export const integerFieldsRequest =
	(operation: Operation, labels: Record<string, string>, bodyKey?: string): RequestBuilder =>
	(ctx, itemIndex) => {
		const options = buildRoutingRequest(ctx, operation, itemIndex);
		const body = options.body as IDataObject;
		if (bodyKey === undefined) {
			return { ...options, body: toIntegerFields(ctx, body, labels, itemIndex) };
		}
		if (!isPlainObject(body[bodyKey])) return options;
		const nested = toIntegerFields(ctx, body[bodyKey] as IDataObject, labels, itemIndex);
		return { ...options, body: { ...body, [bodyKey]: nested } };
	};

/** 创建 v1 执行路径使用的请求客户端，token 剩余不足 5 分钟时先刷新。 */
export const createHttpClient = async (ctx: IExecuteFunctions, credentialType: string = '') => {
	const credentials = await ctx.getCredentials(credentialType);
	const { baseURL, expiresAt } = credentials as { baseURL: string; expiresAt: number };
	const httpClient = HttpRequest.create(
		{ baseURL, returnFullResponse: true, json: true, encoding: 'arraybuffer' },
		credentialType,
	);
	if (expiresAt - 300 * 1000 < Date.now()) {
		await httpClient.preAuthentication(ctx, credentials, {
			method: 'GET',
			url: '/cgi-bin/get_api_domain_ip',
		});
	}
	return httpClient;
};

/** 公众号节点 v1 的执行入口，只按第 0 个输入 item 发起一次请求且不判定 errcode。 */
export const executeV1 = async (
	ctx: IExecuteFunctions,
	resources: Record<string, unknown>,
): Promise<INodeExecutionData[][]> => {
	const resource = ctx.getNodeParameter<IWechatOfficialAccount>('resource', 0) as string;
	const operation = ctx.getNodeParameter('operation', 0);
	const OA = { resource, operation } as IWechatOfficialAccount;
	const resourceProps = resources[OA.resource] as Resource;
	type OpType = keyof typeof resourceProps;
	const operationProps = resourceProps[OA.operation as OpType] as unknown as Operation;
	const execute = operationProps?.legacyExecute || resourceProps?.legacyExecute;
	if (execute)
		return [ctx.helpers.returnJsonArray((await execute(ctx)) as unknown as IDataObject[])];
	let requestOptions = operationProps.option.routing!.request as IHttpRequestOptions;
	if (!requestOptions) throw new NodeOperationError(ctx.getNode(), `未找到${operation}请求配置`);
	const nodeParameters = getNodeParameters(ctx);
	let { qs = {}, body = {} } = requestOptions;
	qs = Object.keys(qs).reduce((p, c) => ({ ...p, [c]: nodeParameters[c] }), {});
	body = Object.keys(body as object).reduce((p, c) => ({ ...p, [c]: nodeParameters[c] }), {});
	requestOptions = { ...requestOptions, qs, body } as IHttpRequestOptions;
	const fileFieldNames = Object.keys(body).filter((key) => key.endsWith('BINARY_PROPERTY_NAME'));
	if (fileFieldNames.length) requestOptions = await buildUploadOptions(ctx, requestOptions);
	const httpClient = await createHttpClient(ctx, 'wechatOfficialAccountApi');
	try {
		const { headers, body } = await httpClient.request(ctx, requestOptions);
		const res = { json: {}, binary: {} };
		const contentDisposition = headers['content-disposition'] || '';
		if (contentDisposition && contentDisposition.includes('attachment')) {
			let mimeType = headers['content-type'] as string | undefined;
			mimeType = mimeType ? mimeType.split(';').find((value) => value.includes('/')) : undefined;
			const match = /(?<=filename=").*\b/.exec(contentDisposition as string);
			const fileName = match !== null ? match[0] : '';
			const data = await ctx.helpers.prepareBinaryData(body, fileName, mimeType);
			res.binary = { data };
		} else {
			res.json = JSON.parse(body.toString('utf8'));
		}
		return [ctx.helpers.returnJsonArray(res)];
	} catch (err) {
		throw new NodeOperationError(ctx.getNode(), err);
	}
};
