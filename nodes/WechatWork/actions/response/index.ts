import { IDataObject, IExecuteFunctions, INodeProperties, NodeOperationError } from 'n8n-workflow';
import { obj2xml } from '../../../../utils/Helpers';
import {
	buildReplyXml,
	findUniqueUpstreamTrigger,
	isNodeOfType,
	resolveTriggerValue,
} from '../../../../utils/PassiveReply';
import WechatCrypto from '../../../../utils/WechatCrypto';
import { OperationExecute } from '../../WechatWork.type';
import * as respondText from './respondText.operation';
import * as respondImage from './respondImage.operation';
import * as respondVoice from './respondVoice.operation';
import * as respondVideo from './respondVideo.operation';
import * as respondNews from './respondNews.operation';

export { respondText, respondImage, respondVoice, respondVideo, respondNews };
export { cdata } from '../../../../utils/PassiveReply';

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
		hint: '成员的 UserID，默认取 Trigger 输出中的 fromusername',
	},
	{
		displayName: '发送方(FromUserName)',
		name: 'fromUserName',
		type: 'string',
		default: '={{$json.tousername}}',
		required: true,
		displayOptions: { show: { resource: ['response'] } },
		hint: '与凭证中的「企业ID(corpid)」相同，默认取 Trigger 输出中的 tousername，同时用作加密的 receiveid',
	},
	...respondText.description,
	...respondImage.description,
	...respondVoice.description,
	...respondVideo.description,
	...respondNews.description,
];

/** 判断节点类型是否为 Wechat Work Trigger，兼容社区节点的包名前缀。 */
export const isWechatWorkTrigger = (type: string) => isNodeOfType(type, TRIGGER_NODE_TYPE);

/** 查找唯一的上游 Wechat Work Trigger 并校验其响应方式为被动回复，返回 Trigger 节点与求值后的 Token、EncodingAESKey。 */
const getTriggerSettings = (ctx: IExecuteFunctions, itemIndex: number) => {
	const node = ctx.getNode();
	const trigger = findUniqueUpstreamTrigger(ctx, TRIGGER_NODE_TYPE, itemIndex, {
		triggerName: 'Wechat Work Trigger',
	});
	const { token, aesKey, responseMode } = trigger.parameters as IDataObject;
	const mode = resolveTriggerValue(ctx, responseMode, itemIndex) || 'immediate';
	if (mode !== 'passive') {
		throw new NodeOperationError(node, `请把 ${trigger.name} 的「响应方式」设为「被动回复」`, {
			itemIndex,
			description: '响应方式为「立即返回」时，Trigger 已经应答了企业微信，无法再发送被动回复',
		});
	}
	return {
		trigger,
		token: resolveTriggerValue(ctx, token, itemIndex),
		aesKey: resolveTriggerValue(ctx, aesKey, itemIndex),
	};
};

/** 被动回复的执行函数：只为第一个 item 生成加密 XML 并应答本次回调。 */
export const execute: OperationExecute = async (ctx, itemIndex) => {
	const { trigger, token, aesKey } = getTriggerSettings(ctx, itemIndex);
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
		throw new NodeOperationError(node, '「接收方(ToUserName)」与「发送方(FromUserName)」不能为空', {
			itemIndex,
		});
	}
	try {
		WechatCrypto.parseAesKey(aesKey);
	} catch (error) {
		throw new NodeOperationError(node, `上游 Trigger ${trigger.name} 的${error.message}`, {
			itemIndex,
			description:
				'请在 Trigger 的「消息加解密密钥(EncodingAESKey)」中填写与企业微信后台自建应用「接收消息」-「设置API接收」一致的值',
		});
	}
	const reply: IDataObject = {
		ToUserName: toUserName,
		FromUserName: fromUserName,
		CreateTime: Math.floor(Date.now() / 1000),
		...build(ctx, itemIndex),
	};
	const plaintext = buildReplyXml(reply);
	const encrypted = WechatCrypto.encryptResponse(plaintext, aesKey, token, fromUserName);
	ctx.sendResponse({
		headers: { 'Content-Type': 'application/xml' },
		statusCode: 200,
		body: obj2xml({ xml: encrypted }),
	});
	return { ...reply, success: true, responded: true };
};
