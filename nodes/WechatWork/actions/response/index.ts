import { IDataObject, IExecuteFunctions, INodeProperties, NodeOperationError } from 'n8n-workflow';
import { obj2xml } from '../../../../utils/Helpers';
import WechatCrypto from '../../../../utils/WechatCrypto';
import { OperationExecute } from '../../WechatWork.type';
import * as respondText from './respondText.operation';
import * as respondImage from './respondImage.operation';
import * as respondVoice from './respondVoice.operation';
import * as respondVideo from './respondVideo.operation';
import * as respondNews from './respondNews.operation';

export { respondText, respondImage, respondVoice, respondVideo, respondNews };

/** Wechat Work Trigger 的节点类型名，不含包名前缀。 */
export const TRIGGER_NODE_TYPE = 'wechatWorkTrigger';

/** 各被动回复操作构造消息字段的函数。 */
const BUILDERS: Record<string, (ctx: IExecuteFunctions, itemIndex: number) => IDataObject> = {
	respondText: respondText.build,
	respondImage: respondImage.build,
	respondVoice: respondVoice.build,
	respondVideo: respondVideo.build,
	respondNews: respondNews.build,
};

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'respondText',
		displayOptions: { show: { resource: ['response'] } },
		options: [
			respondText.option,
			respondImage.option,
			respondVoice.option,
			respondVideo.option,
			respondNews.option,
		],
	},
	{
		displayName: '接收方(ToUserName)',
		name: 'toUserName',
		type: 'string',
		default: '={{$json.fromusername}}',
		required: true,
		displayOptions: { show: { resource: ['response'] } },
		hint: '成员 UserID，默认取回调数据中的 fromusername',
	},
	{
		displayName: '发送方(FromUserName)',
		name: 'fromUserName',
		type: 'string',
		default: '={{$json.tousername}}',
		required: true,
		displayOptions: { show: { resource: ['response'] } },
		hint: '企业 CorpID，默认取回调数据中的 tousername，同时用作加密的 receiveid',
	},
	...respondText.description,
	...respondImage.description,
	...respondVoice.description,
	...respondVideo.description,
	...respondNews.description,
];

/** 判断节点类型是否为 Wechat Work Trigger，兼容社区节点的包名前缀。 */
export const isWechatWorkTrigger = (type: string) =>
	type === TRIGGER_NODE_TYPE || type.endsWith(`.${TRIGGER_NODE_TYPE}`);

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
const toXmlTree = (value: unknown): unknown => {
	if (Array.isArray(value)) return value.map(toXmlTree);
	if (typeof value === 'string') return cdata(value);
	if (value !== null && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toXmlTree(v)]));
	}
	return value;
};

/** 把上游 Trigger 的原始参数值转为字符串，表达式在当前节点上下文中求值。 */
const resolveTriggerValue = (ctx: IExecuteFunctions, value: unknown, itemIndex: number): string => {
	if (typeof value === 'string' && value.startsWith('=')) {
		return String(ctx.evaluateExpression(value.slice(1), itemIndex) ?? '');
	}
	return String(value ?? '');
};

/** 查找唯一的上游 Wechat Work Trigger 并校验其响应方式为被动回复，返回 Token 与 EncodingAESKey。 */
const getTriggerSettings = (ctx: IExecuteFunctions, itemIndex: number) => {
	const node = ctx.getNode();
	const triggers = ctx
		.getParentNodes(node.name, { includeNodeParameters: true })
		.filter(({ type }) => isWechatWorkTrigger(type));
	if (!triggers.length) {
		throw new NodeOperationError(node, '该操作需要由 Wechat Work Trigger 触发', {
			itemIndex,
			description: '请把「被动回复」放在以 Wechat Work Trigger 开始的工作流中',
		});
	}
	if (triggers.length > 1) {
		const names = triggers.map(({ name }) => name).join('、');
		throw new NodeOperationError(node, `上游有多个 Wechat Work Trigger：${names}`, {
			itemIndex,
			description:
				'无法确定使用哪个 Trigger 的 Token 与 EncodingAESKey，请把「被动回复」拆到各个 Trigger 各自的分支中',
		});
	}
	const [trigger] = triggers;
	if (!trigger.parameters) {
		throw new NodeOperationError(node, `无法读取上游 Trigger ${trigger.name} 的参数`, {
			itemIndex,
			description:
				'当前 n8n 版本无法读取上游 Trigger 的参数，被动回复需要从中获取 Token 与 EncodingAESKey',
		});
	}
	const { token, aesKey, responseMode = 'immediate' } = trigger.parameters as IDataObject;
	if (responseMode !== 'passive') {
		throw new NodeOperationError(node, `请把 ${trigger.name} 的「响应方式」设为「被动回复」`, {
			itemIndex,
			description: '响应方式为「立即返回」时，Trigger 已经应答了企业微信，无法再发送被动回复',
		});
	}
	return {
		token: resolveTriggerValue(ctx, token, itemIndex),
		aesKey: resolveTriggerValue(ctx, aesKey, itemIndex),
	};
};

/** 被动回复的执行函数：只为第一个 item 生成加密 XML 并应答本次回调。 */
export const execute: OperationExecute = async (ctx, itemIndex) => {
	const { token, aesKey } = getTriggerSettings(ctx, itemIndex);
	if (itemIndex > 0) {
		return {
			success: false,
			responded: false,
			reason: '被动回复只为第一个 item 应答，本 item 未发送',
		};
	}
	const node = ctx.getNode();
	const operation = ctx.getNodeParameter('operation', itemIndex) as string;
	const build = BUILDERS[operation];
	if (!build) {
		throw new NodeOperationError(node, `不支持的被动回复类型：${operation}`, { itemIndex });
	}
	const toUserName = ctx.getNodeParameter('toUserName', itemIndex) as string;
	const fromUserName = ctx.getNodeParameter('fromUserName', itemIndex) as string;
	if (!toUserName || !fromUserName) {
		throw new NodeOperationError(node, '接收方(ToUserName)与发送方(FromUserName)不能为空', {
			itemIndex,
		});
	}
	try {
		WechatCrypto.parseAesKey(aesKey);
	} catch (error) {
		throw new NodeOperationError(node, `上游 Trigger 的 ${error.message}`, { itemIndex });
	}
	const reply: IDataObject = {
		ToUserName: toUserName,
		FromUserName: fromUserName,
		CreateTime: Math.floor(Date.now() / 1000),
		...build(ctx, itemIndex),
	};
	const plaintext = obj2xml({ xml: toXmlTree(reply) });
	const encrypted = WechatCrypto.encryptResponse(plaintext, aesKey, token, fromUserName);
	ctx.sendResponse({
		headers: { 'Content-Type': 'application/xml' },
		statusCode: 200,
		body: obj2xml({ xml: encrypted }),
	});
	return { ...reply, success: true, responded: true };
};
