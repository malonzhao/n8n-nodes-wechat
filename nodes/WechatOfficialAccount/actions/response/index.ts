import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	NodeOperationError,
} from 'n8n-workflow';
import { getNodeParameters, obj2xml } from '../../../../utils/Helpers';
import {
	buildReplyXml,
	findUniqueUpstreamTrigger,
	resolveTriggerValue,
} from '../../../../utils/PassiveReply';
import WechatCrypto from '../../../../utils/WechatCrypto';
import { OFFICIAL_ACCOUNT_CREDENTIAL } from '../../GenericFunctions';
import { OperationExecute } from '../../WechatOfficialAccount.type';
import * as respondText from './respondText.operation';
import * as respondImage from './respondImage.operation';
import * as respondVoice from './respondVoice.operation';
import * as respondVideo from './respondVideo.operation';
import * as respondMusic from './respondMusic.operation';
import * as respondNews from './respondNews.operation';

export { respondText, respondImage, respondVoice, respondVideo, respondMusic, respondNews };

/** Wechat OfficialAccount Trigger 的节点类型名，不含包名前缀。 */
export const TRIGGER_NODE_TYPE = 'wechatOfficialAccountTrigger';

/** 各被动回复操作构造消息类型与消息体的函数。 */
const BUILDERS: Record<string, (ctx: IExecuteFunctions, itemIndex: number) => IDataObject> = {
	respondText: respondText.build,
	respondImage: respondImage.build,
	respondVoice: respondVoice.build,
	respondVideo: respondVideo.build,
	respondMusic: respondMusic.build,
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
			respondMusic.option,
			respondNews.option,
		],
	},
	...respondText.description,
	...respondImage.description,
	...respondVoice.description,
	...respondVideo.description,
	...respondMusic.description,
	...respondNews.description,
];

const patchNodeParameters = (data: IDataObject): IDataObject => {
	const { ToUserName, FromUserName, CreateTime, MsgType, MediaId, Title, Description } = data;
	const common = {
		ToUserName,
		FromUserName,
		CreateTime,
		MsgType: (MsgType as string).toLowerCase(),
	};
	switch (MsgType) {
		case 'image':
			return { ...common, Image: { MediaId } };
		case 'voice':
			return { ...common, Voice: { MediaId } };
		case 'video':
			return { ...common, Video: { MediaId, Title, Description } };
		case 'music': {
			const { MusicUrl, HQMusicUrl, ThumbMediaId } = data;
			return { ...common, Music: { Title, Description, MusicUrl, HQMusicUrl, ThumbMediaId } };
		}
		case 'news': {
			const { ArticleCount, Articles } = data;
			return { ...common, ArticleCount, Articles };
		}
		default: {
			const { Content = `未知消息类型：${MsgType}` } = data;
			return { ...common, Content };
		}
	}
};

/** v1 执行路径的被动回复：按第 0 个输入 item 应答 Trigger 回调并输出回复参数。 */
export const legacyExecute = async (ctx: IExecuteFunctions): Promise<INodeExecutionData[][]> => {
	const node = ctx.getNode();
	const triggerNodeName = 'Wechat OfficialAccount Trigger';
	const triggerNode = ctx
		.getParentNodes(node.name, { includeNodeParameters: true })
		.find(({ name }) => name === triggerNodeName);
	if (!triggerNode) throw new NodeOperationError(node, `该工作流需由${triggerNodeName}触发`);
	const nodeParameters = patchNodeParameters(getNodeParameters(ctx));
	let body = obj2xml({ xml: nodeParameters }).replace(/&amp;/g, '&');
	const { encryptType, token, aesKey } = triggerNode.parameters as IDataObject;
	if (encryptType === 'ciphertext') {
		const { appid } = await ctx.getCredentials('wechatOfficialAccountApi');
		body = obj2xml({
			xml: WechatCrypto.encryptResponse(body, aesKey as string, token as string, appid as string),
		});
	}
	ctx.sendResponse({ headers: { 'Content-Type': 'application/xml' }, statusCode: 200, body });
	return [ctx.helpers.returnJsonArray({ ...nodeParameters, success: true })];
};

/** 查找唯一的上游 Wechat OfficialAccount Trigger 并校验其响应方式为被动回复，返回求值后的加解密设置。 */
const getTriggerSettings = (ctx: IExecuteFunctions, itemIndex: number) => {
	const trigger = findUniqueUpstreamTrigger(ctx, TRIGGER_NODE_TYPE, itemIndex, {
		triggerName: 'Wechat OfficialAccount Trigger',
	});
	const { token, encryptType, aesKey, responseMode } = trigger.parameters as IDataObject;
	const mode =
		resolveTriggerValue(ctx, responseMode, itemIndex) ||
		(trigger.typeVersion < 2 ? 'passive' : 'immediate');
	if (mode !== 'passive') {
		throw new NodeOperationError(
			ctx.getNode(),
			`请把 ${trigger.name} 的「响应方式」设为「被动回复」`,
			{
				itemIndex,
				description: '响应方式为「立即返回」时，Trigger 已经应答了微信，无法再发送被动回复',
			},
		);
	}
	return {
		trigger,
		token: resolveTriggerValue(ctx, token, itemIndex),
		encryptType: resolveTriggerValue(ctx, encryptType, itemIndex) || 'plaintext',
		aesKey: resolveTriggerValue(ctx, aesKey, itemIndex),
	};
};

/** v2 执行路径的被动回复：只为第一个 item 生成明文或加密 XML 并应答本次回调。 */
export const execute: OperationExecute = async (ctx, itemIndex) => {
	const { trigger, token, encryptType, aesKey } = getTriggerSettings(ctx, itemIndex);
	if (itemIndex > 0) {
		return {
			success: false,
			responded: false,
			reason: '被动回复只为第一个 item 应答，本 item 未发送',
		};
	}
	const node = ctx.getNode();
	const operation = ctx.getNodeParameter('operation', itemIndex, '') as string;
	const build = BUILDERS[operation];
	if (!build) {
		throw new NodeOperationError(node, `不支持的被动回复类型：${operation}`, { itemIndex });
	}
	const toUserName = ctx.getNodeParameter('ToUserName', itemIndex, '') as string;
	const fromUserName = ctx.getNodeParameter('FromUserName', itemIndex, '') as string;
	if (!toUserName || !fromUserName) {
		throw new NodeOperationError(node, '「接收方(ToUserName)」与「发送方(FromUserName)」不能为空', {
			itemIndex,
		});
	}
	const reply: IDataObject = {
		ToUserName: toUserName,
		FromUserName: fromUserName,
		CreateTime: Math.floor(Date.now() / 1000),
		...build(ctx, itemIndex),
	};
	let body = buildReplyXml(reply);
	if (encryptType === 'compatible' || encryptType === 'ciphertext') {
		try {
			WechatCrypto.parseAesKey(aesKey);
		} catch (error) {
			throw new NodeOperationError(node, `上游 Trigger ${trigger.name} 的${error.message}`, {
				itemIndex,
				description:
					'请在 Trigger 的「消息加解密密钥(EncodingAESKey)」中填写与微信开发者平台「消息与事件推送」一致的值',
			});
		}
		const { appid } = await ctx.getCredentials(OFFICIAL_ACCOUNT_CREDENTIAL);
		body = obj2xml({ xml: WechatCrypto.encryptResponse(body, aesKey, token, appid as string) });
	}
	ctx.sendResponse({ headers: { 'Content-Type': 'application/xml' }, statusCode: 200, body });
	return { ...reply, success: true, responded: true };
};
