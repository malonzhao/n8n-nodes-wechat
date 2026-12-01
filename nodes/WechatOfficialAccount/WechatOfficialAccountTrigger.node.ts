import {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';
import WechatCrypto from '../../utils/WechatCrypto';
import { xml2obj } from '../../utils/Helpers';
import { parseCallbackXml } from '../../utils/CallbackParser';

/** Trigger 使用的公众号凭证名称。 */
const CREDENTIAL = 'wechatOfficialAccountApi';

/** 回调 URL 中公众号附带的签名与加密参数。 */
interface CallbackQuery {
	signature: string;
	timestamp: string;
	nonce: string;
	echostr: string;
	encrypt_type: string;
	msg_signature: string;
}

/** 读取 query 中的字符串参数，缺失或不是字符串时返回空字符串。 */
const readQuery = (query: unknown): CallbackQuery => {
	const source = (query ?? {}) as Record<string, unknown>;
	const pick = (key: string) => (typeof source[key] === 'string' ? (source[key] as string) : '');
	return {
		signature: pick('signature'),
		timestamp: pick('timestamp'),
		nonce: pick('nonce'),
		echostr: pick('echostr'),
		encrypt_type: pick('encrypt_type'),
		msg_signature: pick('msg_signature'),
	};
};

/** 以 403 空响应体拒绝请求，不触发工作流。 */
const reject = (ctx: IWebhookFunctions, reason: string): IWebhookResponseData => {
	ctx.logger.warn(`Wechat OfficialAccount Trigger 拒绝回调请求：${reason}`);
	ctx.getResponseObject().status(403).end();
	return { noWebhookResponse: true };
};

/** 解密密文，密钥无效或解密失败时抛出带原因的错误。 */
const decryptOrThrow = (ctx: IWebhookFunctions, text: string, aesKey: string) => {
	try {
		return WechatCrypto.decryptMessage(text, aesKey);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), `回调解密失败：${error.message}`, {
			description:
				'请确认节点的「消息加解密密钥(EncodingAESKey)」与微信开发者平台「消息与事件推送」中的 EncodingAESKey 一致',
		});
	}
};

/** 解析回调 XML，失败时抛出带原因的错误。 */
const parseOrThrow = (ctx: IWebhookFunctions, xml: string): IDataObject => {
	try {
		return parseCallbackXml(xml);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), `回调内容解析失败：${error.message}`);
	}
};

/** 从 n8n 预解析的请求体中取根节点下的 Encrypt，不是非空字符串时返回空字符串。 */
const readEncrypt = (body: unknown): string => {
	const root = (body as IDataObject | undefined)?.xml;
	if (root === null || typeof root !== 'object' || Array.isArray(root)) return '';
	const encrypt = (root as IDataObject).encrypt;
	return typeof encrypt === 'string' ? encrypt : '';
};

/** 判断 n8n 是否已把请求体预解析为以 xml 为根的对象。 */
const hasXmlRoot = (body: unknown): boolean => {
	const root = (body as IDataObject | undefined)?.xml;
	return root !== null && typeof root === 'object' && !Array.isArray(root);
};

/** 判断请求体是否为 JSON 格式。 */
const isJsonBody = (contentType: unknown, raw: string): boolean =>
	(typeof contentType === 'string' && contentType.toLowerCase().includes('json')) ||
	raw.trimStart().startsWith('{');

/** 校验 Token 与 EncodingAESKey 的格式，返回第一个不合规的原因，全部合规时返回 undefined。 */
export const validateOfficialAccountConfig = (
	token: unknown,
	encryptType: unknown,
	aesKey: unknown,
): string | undefined => {
	if (typeof token !== 'string' || !/^[A-Za-z0-9]{3,32}$/.test(token)) {
		const rule = '「令牌(Token)」只能是 3–32 位英文字母或数字';
		if (token === undefined || token === null || token === '') return `${rule}，当前为空`;
		if (typeof token !== 'string') return `${rule}，当前不是文本`;
		if (/\s/.test(token)) return `${rule}，当前包含空格或换行`;
		if (token.length < 3 || token.length > 32) {
			return `${rule}，当前为 ${token.length} 个字符`;
		}
		return `${rule}，当前包含英文字母与数字以外的字符`;
	}
	if (encryptType !== 'compatible' && encryptType !== 'ciphertext') return undefined;
	try {
		WechatCrypto.parseAesKey(aesKey as string);
	} catch (error) {
		return error.message;
	}
	return undefined;
};

/** v1 的 webhook 处理流程。 */
async function webhookV1(this: IWebhookFunctions): Promise<IWebhookResponseData> {
	const { method, query, body } = this.getRequestObject();
	const { signature, timestamp, nonce, echostr, encrypt_type, msg_signature } = query as {
		signature: string;
		timestamp: string;
		nonce: string;
		echostr: string;
		encrypt_type: string;
		msg_signature: string;
	};
	const token = this.getNodeParameter('token') as string;
	const encryptType = this.getNodeParameter('encryptType') as string;
	if (!signature || !timestamp || !nonce) {
		throw new NodeOperationError(this.getNode(), '签名参数缺失');
	}
	if (!WechatCrypto.checkSignature(signature, token, timestamp, nonce)) {
		throw new NodeOperationError(this.getNode(), '签名或参数无效');
	}
	if (method === 'GET' && !encrypt_type && !!echostr) {
		this.getResponseObject().send(echostr);
		return { noWebhookResponse: true };
	}
	const { encrypt } = body.xml;
	if (encryptType !== 'ciphertext') {
		if (encrypt) delete body.xml.encrypt;
		return { workflowData: [this.helpers.returnJsonArray(body.xml)] };
	}
	if (encrypt_type !== 'aes') {
		throw new NodeOperationError(
			this.getNode(),
			'节点的「消息加解密方式」与微信开发者平台「消息与事件推送」中配置的不一致',
		);
	}
	if (!WechatCrypto.checkSignature(msg_signature, token, timestamp, nonce, encrypt)) {
		throw new NodeOperationError(this.getNode(), '加密签名无效');
	}
	const aesKey = this.getNodeParameter('aesKey', 0) as string;
	if (!aesKey)
		throw new NodeOperationError(this.getNode(), '「消息加解密密钥(EncodingAESKey)」缺失');
	try {
		const obj = xml2obj(WechatCrypto.decrypt(encrypt, aesKey)).xml;
		const data = Object.keys(obj).reduce(
			(p, c) => ({ ...p, [c.toLowerCase()]: Object.values(obj[c])[0] }),
			{},
		);
		return { workflowData: [this.helpers.returnJsonArray(data)] };
	} catch (error) {
		throw new NodeOperationError(this.getNode(), error.message);
	}
}

/** v2 处理 GET 请求的服务器配置验证。 */
const verifyUrl = (ctx: IWebhookFunctions, query: CallbackQuery): IWebhookResponseData => {
	const { signature, timestamp, nonce, echostr } = query;
	const token = ctx.getNodeParameter('token') as string;
	if (!signature || !timestamp || !nonce) {
		return reject(
			ctx,
			'URL 验证请求缺少 signature、timestamp 或 nonce，请确认请求来自微信开发者平台「消息与事件推送」的 URL 验证',
		);
	}
	if (!echostr) {
		return reject(
			ctx,
			'URL 验证请求缺少 echostr，请确认请求来自微信开发者平台「消息与事件推送」的 URL 验证',
		);
	}
	if (!WechatCrypto.checkSignature(signature, token, timestamp, nonce)) {
		return reject(
			ctx,
			'URL 验证签名错误，请确认节点的「令牌(Token)」与微信开发者平台「消息与事件推送」中的 Token 一致',
		);
	}
	ctx.getResponseObject().status(200).type('text/plain').send(echostr);
	return { noWebhookResponse: true };
};

/** v2 的 webhook 处理流程。 */
async function webhookV2(this: IWebhookFunctions): Promise<IWebhookResponseData> {
	const request = this.getRequestObject();
	const response = this.getResponseObject();
	const query = readQuery(request.query);
	if (request.method === 'GET') return verifyUrl(this, query);

	const token = this.getNodeParameter('token') as string;
	const encryptType = this.getNodeParameter('encryptType', 'plaintext') as string;
	const rawBody = request.rawBody as unknown;
	const raw = Buffer.isBuffer(rawBody)
		? rawBody.toString('utf8')
		: typeof rawBody === 'string'
			? rawBody
			: '';
	if (!raw) {
		return reject(this, '无法读取原始请求体，请确认 n8n 前的反向代理或中间件没有改写或丢弃请求体');
	}
	if (isJsonBody(request.headers?.['content-type'], raw)) {
		return reject(
			this,
			'请求体是 JSON 格式，请在微信开发者平台「消息与事件推送」中把数据格式改为 XML',
		);
	}
	if (!hasXmlRoot(request.body)) {
		return reject(
			this,
			'请求体不是以 <xml> 为根节点的 XML，请确认请求来自微信开发者平台「消息与事件推送」中配置的 URL，且数据格式为 XML',
		);
	}
	const encrypted = query.encrypt_type === 'aes';
	const expectEncrypted = encryptType === 'compatible' || encryptType === 'ciphertext';
	if (encrypted && !expectEncrypted) {
		return reject(
			this,
			'请求带有 encrypt_type=aes，微信开发者平台「消息与事件推送」已开启兼容模式或安全模式，请把节点的「消息加解密方式」改为对应模式',
		);
	}
	if (!encrypted && expectEncrypted) {
		return reject(
			this,
			'请求没有 encrypt_type=aes，微信开发者平台「消息与事件推送」中是明文模式，请把节点的「消息加解密方式」改为明文模式',
		);
	}

	let data: IDataObject;
	if (!expectEncrypted) {
		const { signature, timestamp, nonce } = query;
		if (!signature || !timestamp || !nonce) {
			return reject(
				this,
				'消息请求缺少 signature、timestamp 或 nonce，请确认请求来自微信开发者平台「消息与事件推送」中配置的 URL',
			);
		}
		if (!WechatCrypto.checkSignature(signature, token, timestamp, nonce)) {
			return reject(
				this,
				'消息签名 signature 错误，请确认节点的「令牌(Token)」与微信开发者平台「消息与事件推送」中的 Token 一致',
			);
		}
		data = parseOrThrow(this, raw);
	} else {
		const { msg_signature, timestamp, nonce } = query;
		if (!msg_signature || !timestamp || !nonce) {
			return reject(
				this,
				'消息请求缺少 msg_signature、timestamp 或 nonce，请确认请求来自微信开发者平台「消息与事件推送」中配置的 URL',
			);
		}
		const encrypt = readEncrypt(request.body);
		if (!encrypt) {
			return reject(
				this,
				'请求体缺少 Encrypt，请确认微信开发者平台「消息与事件推送」中的消息加解密方式为兼容模式或安全模式，且数据格式为 XML',
			);
		}
		if (!WechatCrypto.checkSignature(msg_signature, token, timestamp, nonce, encrypt)) {
			return reject(
				this,
				'消息签名 msg_signature 错误，请确认节点的「令牌(Token)」与微信开发者平台「消息与事件推送」中的 Token 一致',
			);
		}
		const aesKey = this.getNodeParameter('aesKey', '') as string;
		const { message, receiveId } = decryptOrThrow(this, encrypt, aesKey);
		const { appid } = await this.getCredentials(CREDENTIAL);
		if (receiveId !== appid) {
			return reject(
				this,
				`消息中的 AppID ${receiveId} 与凭证「开发者ID(appid)」中的 ${String(appid)} 不一致，请为 Trigger 选择当前公众号的凭证`,
			);
		}
		data = parseOrThrow(this, message);
	}

	const workflowData = [this.helpers.returnJsonArray(data)];
	if (this.getNodeParameter('responseMode', 'immediate') === 'passive') return { workflowData };
	response.status(200).send('');
	return { noWebhookResponse: true, workflowData };
}

export class WechatOfficialAccountTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat OfficialAccount Trigger',
		name: 'wechatOfficialAccountTrigger',
		icon: 'file:WechatOfficialAccount.svg',
		group: ['trigger'],
		version: [1, 2],
		subtitle:
			'={{($parameter["encryptType"] === "ciphertext" ? "安全模式" : $parameter["encryptType"] === "compatible" ? "兼容模式" : "明文模式") + ($parameter["responseMode"] === undefined ? "" : $parameter["responseMode"] === "passive" ? " · 被动回复" : " · 立即返回")}}',
		description: '接收微信公众号推送的消息与事件回调并触发工作流',
		activationMessage:
			'把生产环境 Webhook URL 填写到微信开发者平台「我的业务 - 公众号 - 消息与事件推送」的 URL 中，Token、EncodingAESKey 与消息加解密方式须与节点的「令牌(Token)」「消息加解密密钥(EncodingAESKey)」「消息加解密方式」一致，数据格式选择 XML。换用新的 Trigger 后 URL 会变化，需要更新 URL 并重新验证',
		defaults: { name: 'Wechat OfficialAccount Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: CREDENTIAL, required: true }],
		properties: [
			{
				displayName: '令牌(Token)',
				name: 'token',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				required: true,
				hint: '与微信开发者平台「消息与事件推送」中的 Token 一致，只能是 3–32 位英文字母或数字',
			},
			{
				displayName: '消息加解密方式',
				name: 'encryptType',
				type: 'options',
				options: [
					{ name: '明文模式', value: 'plaintext' },
					{ name: '兼容模式', value: 'compatible' },
					{ name: '安全模式', value: 'ciphertext' },
				],
				default: 'plaintext',
				hint: '与微信开发者平台「消息与事件推送」中的消息加解密方式一致，兼容模式与安全模式还需填写「消息加解密密钥(EncodingAESKey)」',
			},
			{
				displayName: '消息加解密密钥(EncodingAESKey)',
				name: 'aesKey',
				type: 'string',
				typeOptions: { password: true },
				displayOptions: {
					show: {
						'@version': [1],
						encryptType: ['compatible', 'ciphertext'],
					},
				},
				default: '',
				hint: '与微信开发者平台「消息与事件推送」中的 EncodingAESKey 一致，固定为 43 个字符',
			},
			{
				displayName: '消息加解密密钥(EncodingAESKey)',
				name: 'aesKey',
				type: 'string',
				typeOptions: { password: true },
				displayOptions: {
					show: {
						'@version': [2],
						encryptType: ['compatible', 'ciphertext'],
					},
				},
				default: '',
				required: true,
				hint: '与微信开发者平台「消息与事件推送」中的 EncodingAESKey 一致，固定为 43 个字符',
			},
			{
				displayName: '响应方式',
				name: 'responseMode',
				type: 'options',
				default: 'immediate',
				displayOptions: {
					show: {
						'@version': [2],
					},
				},
				options: [
					{
						name: '立即返回',
						value: 'immediate',
						description: '验签解密成功后立即以空响应应答微信，再执行工作流',
					},
					{
						name: '被动回复',
						value: 'passive',
						description: '等待工作流中的「被动回复」操作生成应答，需在 5 秒内完成',
					},
				],
			},
		],
		webhooks: [
			{
				name: 'setup',
				httpMethod: 'GET',
				path: 'official-account',
				responseMode: 'onReceived',
			},
			{
				name: 'default',
				httpMethod: 'POST',
				path: 'official-account',
				responseMode:
					'={{$parameter["responseMode"] === "immediate" ? "onReceived" : "responseNode"}}',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return false;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				if (this.getNode().typeVersion < 2) return true;
				const reason = validateOfficialAccountConfig(
					this.getNodeParameter('token'),
					this.getNodeParameter('encryptType', 'plaintext'),
					this.getNodeParameter('aesKey', ''),
				);
				if (reason) {
					throw new NodeOperationError(
						this.getNode(),
						`Wechat OfficialAccount Trigger 配置无效：${reason}`,
						{
							description:
								'请从微信开发者平台「消息与事件推送」中重新复制 Token 与 EncodingAESKey，填入「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」',
						},
					);
				}
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		if (this.getNode().typeVersion < 2) return webhookV1.call(this);
		return webhookV2.call(this);
	}
}
