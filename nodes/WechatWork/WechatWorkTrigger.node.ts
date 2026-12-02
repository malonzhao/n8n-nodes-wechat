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
import { parseCallbackXml } from '../../utils/CallbackParser';
import WechatCrypto from '../../utils/WechatCrypto';
import { API_CREDENTIAL } from './GenericFunctions';

/** 回调 URL 中企业微信附带的签名参数。 */
interface CallbackQuery {
	msg_signature: string;
	timestamp: string;
	nonce: string;
	echostr: string;
}

/** 读取 query 中的字符串参数，缺失或不是字符串时返回空字符串。 */
const readQuery = (query: unknown): CallbackQuery => {
	const source = (query ?? {}) as Record<string, unknown>;
	const pick = (key: string) => (typeof source[key] === 'string' ? (source[key] as string) : '');
	return {
		msg_signature: pick('msg_signature'),
		timestamp: pick('timestamp'),
		nonce: pick('nonce'),
		echostr: pick('echostr'),
	};
};

/** 以 403 空响应体拒绝请求，不触发工作流。 */
const reject = (ctx: IWebhookFunctions, reason: string): IWebhookResponseData => {
	ctx.logger.warn(`Wechat Work Trigger 拒绝回调请求：${reason}`);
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
				'请确认节点的「消息加解密密钥(EncodingAESKey)」与企业微信后台自建应用「接收消息」-「设置API接收」中的 EncodingAESKey 一致',
		});
	}
};

/** 选择了 Wechat Work API 凭证时比对 corpid 与 receiveId，返回不一致的原因。 */
const checkReceiveId = async (
	ctx: IWebhookFunctions,
	receiveId: string,
): Promise<string | undefined> => {
	if (!ctx.getNode().credentials?.[API_CREDENTIAL]) return undefined;
	const { corpid } = await ctx.getCredentials(API_CREDENTIAL);
	if (receiveId === corpid) return undefined;
	return `receiveid ${receiveId} 与凭证「企业ID(corpid)」中的 ${corpid} 不一致`;
};

/** 校验 Token 与 EncodingAESKey 的格式，返回第一个不合规的原因，全部合规时返回 undefined。 */
export const validateCallbackConfig = (token: unknown, aesKey: unknown): string | undefined => {
	if (typeof token !== 'string' || !token) return '「令牌(Token)」不能为空';
	if (/\s/.test(token)) return '「令牌(Token)」不能包含空格或换行';
	try {
		WechatCrypto.parseAesKey(aesKey as string);
	} catch (error) {
		return error.message;
	}
	return undefined;
};

export class WechatWorkTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat Work Trigger',
		name: 'wechatWorkTrigger',
		icon: 'file:WechatWork.svg',
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["responseMode"] === "passive" ? "被动回复" : "立即返回"}}',
		description:
			'接收企业微信自建应用推送的消息与事件回调并触发工作流，不支持智能机器人 API 模式的回调',
		activationMessage:
			'把生产环境 Webhook URL 填写到企业微信后台自建应用「接收消息」-「设置API接收」的 URL 中，Token 与 EncodingAESKey 须与节点的「令牌(Token)」「消息加解密密钥(EncodingAESKey)」一致',
		defaults: { name: 'Wechat Work Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'wechatWorkApi', required: false }],
		properties: [
			{
				displayName: '令牌(Token)',
				name: 'token',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				required: true,
				hint: '与企业微信后台自建应用「接收消息」-「设置API接收」中的 Token 一致，由英文字母或数字组成，最长 32 位',
			},
			{
				displayName: '消息加解密密钥(EncodingAESKey)',
				name: 'aesKey',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				required: true,
				hint: '与企业微信后台自建应用「接收消息」-「设置API接收」中的 EncodingAESKey 一致，固定为 43 个字符',
			},
			{
				displayName: '响应方式',
				name: 'responseMode',
				type: 'options',
				default: 'immediate',
				options: [
					{
						name: '立即返回',
						value: 'immediate',
						description: '验签解密成功后立即以空响应应答企业微信，再执行工作流',
					},
					{
						name: '被动回复',
						value: 'passive',
						description: '等待工作流中的「被动回复」操作生成加密消息作为应答，需在 5 秒内完成',
					},
				],
			},
		],
		webhooks: [
			{
				name: 'setup',
				httpMethod: 'GET',
				path: 'wechat-work',
				responseMode: 'onReceived',
			},
			{
				name: 'default',
				httpMethod: 'POST',
				path: 'wechat-work',
				responseMode:
					'={{$parameter["responseMode"] === "passive" ? "responseNode" : "onReceived"}}',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				return false;
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const reason = validateCallbackConfig(
					this.getNodeParameter('token'),
					this.getNodeParameter('aesKey'),
				);
				if (reason) {
					throw new NodeOperationError(this.getNode(), `Wechat Work Trigger 配置无效：${reason}`, {
						description:
							'请从企业微信后台自建应用「接收消息」-「设置API接收」中重新复制 Token 与 EncodingAESKey，填入「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」',
					});
				}
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const response = this.getResponseObject();
		const { msg_signature, timestamp, nonce, echostr } = readQuery(request.query);
		const token = this.getNodeParameter('token') as string;
		const aesKey = this.getNodeParameter('aesKey') as string;
		if (!msg_signature || !timestamp || !nonce) return reject(this, '缺少签名参数');

		if (request.method === 'GET') {
			if (!echostr) return reject(this, '缺少 echostr');
			if (!WechatCrypto.checkSignature(msg_signature, token, timestamp, nonce, echostr)) {
				return reject(this, 'URL 验证签名错误');
			}
			const { message, receiveId } = decryptOrThrow(this, echostr, aesKey);
			const mismatch = await checkReceiveId(this, receiveId);
			if (mismatch) return reject(this, mismatch);
			response.status(200).type('text/plain').send(message);
			return { noWebhookResponse: true };
		}

		const body = (request.body ?? {}) as IDataObject;
		const encrypt = (body.xml as IDataObject | undefined)?.encrypt;
		if (typeof encrypt !== 'string' || !encrypt) return reject(this, '请求体缺少 Encrypt');
		if (!WechatCrypto.checkSignature(msg_signature, token, timestamp, nonce, encrypt)) {
			return reject(this, '消息签名错误');
		}
		const { message, receiveId } = decryptOrThrow(this, encrypt, aesKey);
		const mismatch = await checkReceiveId(this, receiveId);
		if (mismatch) return reject(this, mismatch);
		let data: IDataObject;
		try {
			data = parseCallbackXml(message);
		} catch (error) {
			throw new NodeOperationError(this.getNode(), `回调明文解析失败：${error.message}`);
		}
		const workflowData = [this.helpers.returnJsonArray(data)];
		if (this.getNodeParameter('responseMode', 'immediate') === 'passive') return { workflowData };
		response.status(200).send('');
		return { noWebhookResponse: true, workflowData };
	}
}
