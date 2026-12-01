import {
	IDataObject,
	IExecuteFunctions,
	INodeParameters,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';

/** 上游 Trigger 查找报错中使用的显示文案。 */
export interface TriggerLabels {
	triggerName: string;
}

/** 参数一定存在的上游 Trigger 节点信息。 */
export type UpstreamTrigger = NodeTypeAndVersion & { parameters: INodeParameters };

/** 把字符串拆成 xml-js 的 CDATA 片段，避免内容中的 ]]> 提前结束 CDATA。 */
export const cdata = (value: string): { _cdata: string | string[] } => {
	const parts = value.split(']]>');
	if (parts.length === 1) return { _cdata: value };
	return {
		_cdata: parts.map(
			(part, index) => `${index > 0 ? '>' : ''}${part}${index < parts.length - 1 ? ']]' : ''}`,
		),
	};
};

/** 把回复对象转换为 xml-js 结构：字符串包为 CDATA，数值保持原样。 */
export const toXmlTree = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(toXmlTree);
	if (typeof value === 'string') return cdata(value);
	if (value !== null && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toXmlTree(v)]));
	}
	return value;
};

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
