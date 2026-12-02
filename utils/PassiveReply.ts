import {
	IDataObject,
	IExecuteFunctions,
	INodeParameters,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';
import WechatCrypto from './WechatCrypto';

/** 上游 Trigger 查找报错中使用的显示文案。 */
export interface TriggerLabels {
	triggerName: string;
}

/** 参数一定存在的上游 Trigger 节点信息。 */
export type UpstreamTrigger = NodeTypeAndVersion & { parameters: INodeParameters };

/** 把上游 Trigger 的原始参数值转为字符串，表达式在当前节点上下文中求值。 */
export const resolveTriggerValue = (
	ctx: IExecuteFunctions,
	value: unknown,
	itemIndex: number,
): string => {
	if (typeof value === 'string' && value.startsWith('=')) {
		return String(ctx.evaluateExpression(value.slice(1), itemIndex) ?? '');
	}
	return String(value ?? '');
};

/** 判断节点类型是否为指定类型名，兼容社区节点的包名前缀。 */
export const isNodeOfType = (type: string, name: string): boolean =>
	type === name || type.endsWith('.' + name);

/** 查找唯一且可读取参数的上游 Trigger，找不到、有多个或读不到参数时抛出 NodeOperationError。 */
export const findUniqueUpstreamTrigger = (
	ctx: IExecuteFunctions,
	typeName: string,
	itemIndex: number,
	labels: TriggerLabels,
): UpstreamTrigger => {
	const { triggerName } = labels;
	const node = ctx.getNode();
	const triggers = ctx
		.getParentNodes(node.name, { includeNodeParameters: true })
		.filter(({ type }) => isNodeOfType(type, typeName));
	if (!triggers.length) {
		throw new NodeOperationError(node, `该操作需要由 ${triggerName} 触发`, {
			itemIndex,
			description: `请把「被动回复」放在以 ${triggerName} 开始的工作流中`,
		});
	}
	if (triggers.length > 1) {
		const names = triggers.map(({ name }) => name).join('、');
		throw new NodeOperationError(node, `上游有多个 ${triggerName}：${names}`, {
			itemIndex,
			description:
				'无法确定使用哪个 Trigger 的「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」，请把「被动回复」拆到各个 Trigger 各自的分支中',
		});
	}
	const [trigger] = triggers;
	if (!trigger.parameters) {
		throw new NodeOperationError(node, `无法读取上游 Trigger ${trigger.name} 的参数`, {
			itemIndex,
			description:
				'当前 n8n 版本无法读取上游 Trigger 的参数，「被动回复」需要从中获取「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」',
		});
	}
	return trigger as UpstreamTrigger;
};

/** 查找被动回复上游 Trigger 时使用的显示文案与默认响应方式。 */
export interface PassiveTriggerOptions extends TriggerLabels {
	platformName: string;
	defaultResponseMode: (trigger: UpstreamTrigger) => string;
}

/** 查找唯一的上游 Trigger 并校验其响应方式为被动回复，不是时抛出 NodeOperationError。 */
export const findPassiveTrigger = (
	ctx: IExecuteFunctions,
	typeName: string,
	itemIndex: number,
	options: PassiveTriggerOptions,
): UpstreamTrigger => {
	const { triggerName, platformName, defaultResponseMode } = options;
	const trigger = findUniqueUpstreamTrigger(ctx, typeName, itemIndex, { triggerName });
	const { responseMode } = trigger.parameters as IDataObject;
	const mode = resolveTriggerValue(ctx, responseMode, itemIndex) || defaultResponseMode(trigger);
	if (mode !== 'passive') {
		throw new NodeOperationError(
			ctx.getNode(),
			`请把 ${trigger.name} 的「响应方式」设为「被动回复」`,
			{
				itemIndex,
				description: `响应方式为「立即返回」时，Trigger 已经应答了${platformName}，无法再发送被动回复`,
			},
		);
	}
	return trigger;
};

/** 返回非第一个 item 的被动回复输出：不应答，只说明原因。 */
export const notRespondedResult = (): IDataObject => ({
	success: false,
	responded: false,
	reason: '被动回复只为第一个 item 应答，本 item 未发送',
});

/** 按操作取值返回构造回复消息字段的函数，没有对应函数时抛出 NodeOperationError。 */
export const getReplyBuilder = <T>(
	ctx: IExecuteFunctions,
	builders: Record<string, T>,
	operation: string,
	itemIndex: number,
): T => {
	const build = builders[operation];
	if (!build) {
		throw new NodeOperationError(ctx.getNode(), `不支持的被动回复类型：${operation}`, {
			itemIndex,
		});
	}
	return build;
};

/** 校验接收方与发送方都已填写，任一为空时抛出 NodeOperationError。 */
export const assertReplyParties = (
	ctx: IExecuteFunctions,
	toUserName: string,
	fromUserName: string,
	itemIndex: number,
): void => {
	if (!toUserName || !fromUserName) {
		throw new NodeOperationError(
			ctx.getNode(),
			'「接收方(ToUserName)」与「发送方(FromUserName)」不能为空',
			{ itemIndex },
		);
	}
};

/** 校验上游 Trigger 的 EncodingAESKey 格式，不合规时抛出带 Trigger 名与解决办法的 NodeOperationError。 */
export const assertTriggerAesKey = (
	ctx: IExecuteFunctions,
	trigger: UpstreamTrigger,
	aesKey: string,
	itemIndex: number,
	description: string,
): void => {
	try {
		WechatCrypto.parseAesKey(aesKey);
	} catch (error) {
		throw new NodeOperationError(ctx.getNode(), `上游 Trigger ${trigger.name} 的${error.message}`, {
			itemIndex,
			description,
		});
	}
};

/** 以 XML 应答本次回调，返回附带成功标记的回复内容。 */
export const sendPassiveReply = (
	ctx: IExecuteFunctions,
	reply: IDataObject,
	body: string,
): IDataObject => {
	ctx.sendResponse({ headers: { 'Content-Type': 'application/xml' }, statusCode: 200, body });
	return { ...reply, success: true, responded: true };
};

/** 把字符串写成元素文本：不含 ]]> 时用单段 CDATA，含 ]]> 时改用实体转义。 */
const writeText = (value: string): string =>
	value.includes(']]>')
		? value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		: `<![CDATA[${value}]]>`;

/** 把一个键值序列化为 XML 元素，数组展开为重复的同名元素，null 与 undefined 不输出。 */
const writeElement = (name: string, value: unknown): string => {
	if (value === null || value === undefined) return '';
	if (Array.isArray(value)) return value.map((entry) => writeElement(name, entry)).join('');
	if (typeof value === 'object') {
		const children = Object.entries(value)
			.map(([key, entry]) => writeElement(key, entry))
			.join('');
		return children ? `<${name}>${children}</${name}>` : `<${name}/>`;
	}
	const text = typeof value === 'string' ? writeText(value) : String(value);
	return `<${name}>${text}</${name}>`;
};

/** 把回复对象生成为以 <xml> 为根节点的明文 XML。 */
export const buildReplyXml = (reply: IDataObject): string => writeElement('xml', reply);
