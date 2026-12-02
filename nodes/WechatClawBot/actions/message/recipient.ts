import { IDataObject, IExecuteFunctions, NodeOperationError } from 'n8n-workflow';
import { isNodeOfType } from '../../../../utils/PassiveReply';
import { readContextToken } from '../../ContextTokenCache';
import { CREDENTIAL_TYPE } from '../../GenericFunctions';

/** Wechat ClawBot Trigger 的节点类型名。 */
export const TRIGGER_TYPE = 'wechatClawBotTrigger';

/** 凭证中扫码用户ID字段的显示名。 */
export const CREDENTIAL_USER_LABEL = '扫码用户ID(ilink_user_id)';

/** 解析接收方与上下文令牌所需的参数取值与接收方参数显示名。 */
export interface TargetInput {
	userId: unknown;
	contextToken: unknown;
	userLabel: string;
}

/** 最终确定的接收方与上下文令牌，没有可用令牌时 contextToken 为 undefined。 */
export interface ResolvedTarget {
	userId: string;
	contextToken?: string;
}

/** 把参数取值整理为去掉首尾空白的字符串。 */
export const readText = (value: unknown): string =>
	typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

/** 把参数取值格式化为错误信息中展示的文本。 */
export const describeValue = (value: unknown): string => JSON.stringify(value) ?? String(value);

/** 生成按节点名引用上游节点输出的表达式，节点名作为转义后的字符串字面量嵌入。 */
export const upstreamMessageExpression = (nodeName: string): string => {
	const literal = JSON.stringify(nodeName).replace(
		/[{}]/g,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
	);
	return `{{ $(${literal}).first().json }}`;
};

/** 读取上游唯一的 Wechat ClawBot Trigger 在本次执行中输出的消息，没有、不唯一或无法读取时返回 undefined。 */
export const readUpstreamMessage = (
	ctx: IExecuteFunctions,
	itemIndex: number,
): IDataObject | undefined => {
	const triggers = ctx
		.getParentNodes(ctx.getNode().name)
		.filter(({ type, disabled }) => !disabled && isNodeOfType(type, TRIGGER_TYPE));
	if (triggers.length !== 1) return undefined;
	let message: unknown;
	try {
		message = ctx.evaluateExpression(upstreamMessageExpression(triggers[0].name), itemIndex);
	} catch (error) {
		ctx.logger.debug(
			`Wechat ClawBot 读取上游 Trigger 消息失败，改用凭证与缓存取值：${(error as Error).message}`,
		);
		return undefined;
	}
	return typeof message === 'object' && message !== null && !Array.isArray(message)
		? (message as IDataObject)
		: undefined;
};

/** 按参数、上游 Trigger 消息、凭证扫码用户ID 的顺序确定接收方，再按参数、上游消息、工作流缓存的顺序确定上下文令牌。 */
export const resolveTarget = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
	{ userId, contextToken, userLabel }: TargetInput,
): Promise<ResolvedTarget> => {
	let upstream: IDataObject | undefined | null = null;
	const upstreamMessage = () => {
		if (upstream === null) upstream = readUpstreamMessage(ctx, itemIndex);
		return upstream;
	};

	let recipient = readText(userId);
	if (!recipient) recipient = readText(upstreamMessage()?.from_user_id);
	if (!recipient) {
		const credentials = await ctx.getCredentials(CREDENTIAL_TYPE);
		recipient = readText(credentials.ilink_user_id);
	}
	if (!recipient) {
		throw new NodeOperationError(
			ctx.getNode(),
			`无法确定接收方：「${userLabel}」留空，没有读到上游 Wechat ClawBot Trigger 的消息，凭证也没有填写「${CREDENTIAL_USER_LABEL}」`,
			{
				itemIndex,
				description: `请填写「${userLabel}」，或在凭证中填写「${CREDENTIAL_USER_LABEL}」；作为 AI Agent 的工具使用时读不到 Trigger 的消息，请在凭证中填写「${CREDENTIAL_USER_LABEL}」或在参数中填写接收方`,
			},
		);
	}

	const manualToken = readText(contextToken);
	if (manualToken) return { userId: recipient, contextToken: manualToken };
	const message = upstreamMessage();
	const upstreamToken = readText(message?.context_token);
	if (upstreamToken && readText(message?.from_user_id) === recipient) {
		return { userId: recipient, contextToken: upstreamToken };
	}
	const credentialId = String(ctx.getNode().credentials?.[CREDENTIAL_TYPE]?.id ?? '');
	const cached = readContextToken(ctx.getWorkflowStaticData('global'), credentialId, recipient);
	return { userId: recipient, contextToken: cached?.context_token };
};
