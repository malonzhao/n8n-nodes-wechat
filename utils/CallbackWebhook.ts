import {
	IDataObject,
	IHookFunctions,
	IWebhookFunctions,
	IWebhookResponseData,
	NodeOperationError,
	WebhookSetupMethodNames,
} from 'n8n-workflow';
import WechatCrypto from './WechatCrypto';

/** 回调 Trigger 校验配置时使用的显示文案。 */
export interface CallbackConfigLabels {
	triggerName: string;
	description: string;
}

/** 回调 Trigger 只有 default 一组的 webhookMethods。 */
export interface CallbackWebhookMethods {
	default: Record<WebhookSetupMethodNames, (this: IHookFunctions) => Promise<boolean>>;
}

/** 按 keys 读取 query 中的字符串参数，缺失或不是字符串时取空字符串。 */
export const readQueryStrings = <K extends string>(
	query: unknown,
	keys: readonly K[],
): Record<K, string> => {
	const source = (query ?? {}) as Record<string, unknown>;
	const pick = (key: string) => (typeof source[key] === 'string' ? (source[key] as string) : '');
	return keys.reduce((result, key) => ({ ...result, [key]: pick(key) }), {} as Record<K, string>);
};

/** 以 403 空响应体拒绝回调请求并记录警告日志，不触发工作流。 */
export const rejectCallback = (
	ctx: IWebhookFunctions,
	triggerName: string,
	reason: string,
): IWebhookResponseData => {
	ctx.logger.warn(`${triggerName} 拒绝回调请求：${reason}`);
	ctx.getResponseObject().status(403).end();
	return { noWebhookResponse: true };
};

/** 解密回调密文，密钥无效或解密失败时抛出带原因与解决办法的 NodeOperationError。 */
export const decryptCallback = (
	ctx: IWebhookFunctions,
	text: string,
	aesKey: string,
	description: string,
) => {
	try {
		return WechatCrypto.decryptMessage(text, aesKey);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), `回调解密失败：${error.message}`, {
			description,
		});
	}
};

/** 以回调内容触发工作流：被动回复时等待「被动回复」应答，否则先以空响应应答。 */
export const completeCallback = (
	ctx: IWebhookFunctions,
	data: IDataObject,
): IWebhookResponseData => {
	const workflowData = [ctx.helpers.returnJsonArray(data)];
	if (ctx.getNodeParameter('responseMode', 'immediate') === 'passive') return { workflowData };
	ctx.getResponseObject().status(200).send('');
	return { noWebhookResponse: true, workflowData };
};

/** 生成回调 Trigger 的 webhookMethods：激活时按 validate 返回的原因拒绝无效配置。 */
export const createCallbackWebhookMethods = (
	validate: (ctx: IHookFunctions) => string | undefined,
	labels: CallbackConfigLabels,
): CallbackWebhookMethods => ({
	default: {
		async checkExists(this: IHookFunctions): Promise<boolean> {
			return false;
		},
		async create(this: IHookFunctions): Promise<boolean> {
			const reason = validate(this);
			if (reason) {
				throw new NodeOperationError(this.getNode(), `${labels.triggerName} 配置无效：${reason}`, {
					description: labels.description,
				});
			}
			return true;
		},
		async delete(this: IHookFunctions): Promise<boolean> {
			return true;
		},
	},
});
