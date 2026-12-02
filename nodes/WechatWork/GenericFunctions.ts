import {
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
	Pagination,
	RequestContext,
	RequestOptionsSource,
} from '../../utils/WechatExecutor';

export {
	BINARY_PROPERTY_SUFFIX,
	buildRoutingRequest,
	createHttpClient,
	CUSTOM_API_CALL_KEY,
	isPlainObject,
	parseDispositionFileName,
	pruneEmpty,
	toUploadSource,
} from '../../utils/WechatExecutor';
export type {
	ErrcodeHint,
	ErrcodeSource,
	RequestContext,
	RequestOptionsSource,
} from '../../utils/WechatExecutor';

/** 企业微信服务端接口的基础地址。 */
export const BASE_URL = 'https://qyapi.weixin.qq.com';

/** 自建应用凭证类型名。 */
export const API_CREDENTIAL = 'wechatWorkApi';

/** 消息推送凭证类型名。 */
export const MESSAGE_PUSH_CREDENTIAL = 'wechatWorkMessagePushApi';

/** 触发强制刷新 access_token 并重放一次的 errcode。 */
export const TOKEN_INVALID_ERRCODES = [40014, 42001];

/** 请求来源 IP 不在可信 IP 列表中（60020）的排查提示，业务接口与凭证测试共用。 */
export const TRUSTED_IP_HINT =
	'请求来源 IP 不在可信 IP 列表中：需在企业微信后台为应用配置可信 IP，把 n8n 服务器的出口 IP 加入其中';

/** 常见 errcode 对应的排查提示，只在匹配的凭证类型与资源下生效，同一 errcode 可按来源给出多条。 */
export const ERRCODE_HINTS: ErrcodeHints = {
	93000: {
		credentialType: MESSAGE_PUSH_CREDENTIAL,
		hint: 'key 无效：请在凭证的「消息推送Key(key)」中填写内部群聊「消息推送」Webhook 地址中 key= 后面的 36 位字符，不要填写智能机器人的 BotID、Secret、Token 或 EncodingAESKey；如果 key 无误，请确认该消息推送没有被移出群聊或停用',
	},
	45009: {
		credentialType: MESSAGE_PUSH_CREDENTIAL,
		hint: '接口调用频率超过限制：每个消息推送每分钟最多发送 20 条消息，请降低发送频率后重试',
	},
	48002: [
		{
			resource: 'customer',
			hint: '接口无权限调用：客户联系接口需在凭证的「应用Secret(corpsecret)」中填写「客户联系」Secret，或在企业微信后台把该自建应用配置为客户联系的可调用应用',
		},
		{
			resource: 'generic',
			hint: '接口无权限调用：请确认凭证「应用Secret(corpsecret)」中填写的 Secret 有权调用该接口，例如通讯录接口需使用「通讯录同步」Secret，客户联系接口需使用「客户联系」Secret 或把自建应用设为可调用应用；部分接口还需要在管理后台为应用授权',
		},
	],
	60020: { credentialType: API_CREDENTIAL, hint: TRUSTED_IP_HINT },
	40004: {
		resource: 'media',
		hint: '文件类型不满足要求：请确认文件格式符合「素材类型(type)」所选类型的要求，各类型支持的格式见该参数的选项说明；「上传图片」只支持 JPG、PNG',
	},
	40005: {
		resource: 'media',
		hint: '素材类型不合法：「素材类型(type)」只能为 image、voice、video、file，即图片、语音、视频或文件',
	},
	40006: {
		resource: 'media',
		hint: '文件大小不合法：文件须大于 5 字节，且不超过所选素材类型的上限，各类型的上限见「素材类型(type)」的选项说明',
	},
	40009: {
		resource: 'media',
		hint: '图片大小超出限制：「上传图片」的图片须在 5 字节到 2MB 之间，「上传临时素材」的图片上限见「素材类型(type)」的选项说明，请压缩图片后重试',
	},
	40011: {
		resource: 'media',
		hint: '视频过大：视频不超过 10MB，请压缩后重试',
	},
	40123: {
		resource: 'media',
		hint: '图片无效：图片已损坏或不是有效的图片内容，请确认上传的是完整的 JPG 或 PNG 图片',
	},
	41090: {
		resource: 'media',
		hint: '视频格式不合法：视频须为有效的 MP4 文件且数据没有损坏，请转换格式后重试',
	},
	44001: {
		resource: 'media',
		hint: '上传的文件内容为空：请确认「二进制字段」指定的二进制数据不为空，例如上游节点是否成功读取或下载了文件',
	},
	45001: {
		resource: 'media',
		hint: '文件超过大小上限：请按所选素材类型的上限压缩文件后重试，各类型的上限见「素材类型(type)」的选项说明',
	},
	45007: {
		resource: 'media',
		hint: '语音播放长度超过限制：语音播放长度不超过 60 秒，请截短后重试',
	},
	301016: {
		resource: 'media',
		hint: '语音不符合要求：语音须为 AMR 格式，不超过 2MB 且播放长度不超过 60 秒；不满足要求的音频可把「素材类型(type)」改为文件后上传',
	},
	301017: {
		resource: 'media',
		hint: '语音只支持 AMR 格式：「素材类型(type)」为语音时只接受 AMR，MP3 等其他音频请把「素材类型(type)」改为文件后上传',
	},
};

/** 换取 access_token 时常见 errcode 对应的排查提示，只用于凭证的 preAuthentication。 */
export const TOKEN_ERRCODE_HINTS: Record<number, string> = {
	40013:
		'corpid 无效：请核对凭证的「企业ID(corpid)」，可在企业微信管理后台「我的企业 - 企业信息」中查看「企业ID」',
	40001:
		'Secret 无效：请核对凭证的「应用Secret(corpsecret)」是否与「企业ID(corpid)」属于同一企业，自建应用的 Secret 在管理后台「应用管理 - 应用 - 自建」中打开对应应用查看，重置后旧值失效',
};

/** 资源名到凭证类型的映射，未列出的资源不需要凭证。 */
const RESOURCE_CREDENTIALS: Record<string, string> = {
	messagePush: MESSAGE_PUSH_CREDENTIAL,
	message: API_CREDENTIAL,
	media: API_CREDENTIAL,
	customer: API_CREDENTIAL,
	generic: API_CREDENTIAL,
};

/** 「通用接口 - 调用接口」会自动附加并刷新 access_token 的说明。 */
const GENERIC_API_GUIDE =
	'「通用接口 - 调用接口」使用 Wechat Work API 凭证，会自动附加 access_token，并在过期时刷新后重放请求';

/** 指向「通用接口 - 调用接口」的 Custom API Call 报错信息。 */
const CUSTOM_API_CALL_MESSAGE =
	'Wechat Work 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」';

/** 按选中 Custom API Call 的入口与资源对应的凭证类型构造报错。 */
const customApiCallError: CustomApiCallError = (ctx, resource, operation, itemIndex) => {
	if (operation === undefined) {
		return new NodeOperationError(ctx.getNode(), CUSTOM_API_CALL_MESSAGE, {
			itemIndex,
			description: `${GENERIC_API_GUIDE}；消息推送（原群机器人）接口可在 HTTP Request 节点中选择 Wechat Work Message Push API 凭证调用`,
		});
	}
	const credentialType = RESOURCE_CREDENTIALS[resource];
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

/** 企业微信节点的共用执行器实例。 */
const wechatWork = createWechatExecutor({
	productName: '企业微信',
	baseURL: BASE_URL,
	tokenInvalidErrcodes: TOKEN_INVALID_ERRCODES,
	resourceCredentials: RESOURCE_CREDENTIALS,
	errcodeHints: ERRCODE_HINTS,
	customApiCallError,
	staticAuthCredentials: [MESSAGE_PUSH_CREDENTIAL],
});

/** 接口响应无法解析为 JSON 时的错误信息。 */
export const NON_JSON_RESPONSE_MESSAGE = wechatWork.nonJsonResponseMessage;

/** 返回资源对应的凭证类型。 */
export const getCredentialType = (resource: string): string | undefined =>
	wechatWork.getCredentialType(resource);

/** 返回 errcode 在指定来源下适用的提示，来源不匹配时返回 undefined。 */
export const getErrcodeHint = (errcode: number, source: ErrcodeSource = {}): string | undefined =>
	wechatWork.getErrcodeHint(errcode, source);

/** errcode 存在且不为 0 时抛出 NodeApiError，按来源附上适用的提示。 */
export const assertErrcode = (
	ctx: IExecuteFunctions,
	data: unknown,
	itemIndex?: number,
	source: ErrcodeSource = {},
) => wechatWork.assertErrcode(ctx, data, itemIndex, source);

/** 以指定凭证调用企业微信接口，返回输出 item，errcode 不为 0 时抛错；传入函数时每次发送前重新构造请求选项。 */
export const wechatWorkRequest = async (
	ctx: IExecuteFunctions,
	source: RequestOptionsSource,
	{ credentialType = API_CREDENTIAL, itemIndex, resource }: RequestContext = {},
): Promise<INodeExecutionData> =>
	wechatWork.request(ctx, source, { credentialType, itemIndex, resource });

/** 按 next_cursor 自动翻页直到游标为空，把每页记录逐条转为输出 item，游标重复时报错。 */
export const requestAllPages = async (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	pagination: Pagination,
	{ credentialType = API_CREDENTIAL, itemIndex, resource }: RequestContext & { itemIndex: number },
): Promise<INodeExecutionData[]> =>
	wechatWork.requestAllPages(ctx, options, pagination, { credentialType, itemIndex, resource });

/** 企业微信节点的通用执行器，逐项执行并按 errcode 判定成败。 */
export const executeWechatWork = async (
	ctx: IExecuteFunctions,
	resources: Record<string, unknown>,
): Promise<INodeExecutionData[][]> => wechatWork.execute(ctx, resources);
