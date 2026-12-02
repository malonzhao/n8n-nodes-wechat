import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	JsonObject,
	NodeApiError,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { clawBotRequest } from '../../GenericFunctions';
import { describeValue, readText, resolveTarget } from './recipient';

/** 「设置输入状态」中用户参数的显示名。 */
export const TYPING_USER_LABEL = '用户ID(ilink_user_id)';

/** 获取输入状态凭据的接口地址。 */
export const GET_CONFIG_URL = '/ilink/bot/getconfig';

/** 设置输入状态的接口地址。 */
export const SEND_TYPING_URL = '/ilink/bot/sendtyping';

/** 「状态(status)」允许的取值：1 为正在输入，2 为取消输入。 */
export const TYPING_STATUSES = [1, 2];

export const option: INodePropertyOptions = {
	name: '设置输入状态',
	value: 'setTyping',
	action: '设置输入状态',
	description:
		'在本人的微信对话中显示或取消「正在输入」提示；用户在本次绑定后没有给 ClawBot 发过消息时会失败',
};

const properties: INodeProperties[] = [
	{
		displayName: '状态(status)',
		name: 'status',
		type: 'options',
		options: [
			{ name: '正在输入', value: 1 },
			{ name: '取消输入', value: 2 },
		],
		default: 1,
		required: true,
		hint: '「正在输入」在对话中显示输入提示，回复发出后可用「取消输入」去掉',
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: TYPING_USER_LABEL,
				name: 'ilink_user_id',
				type: 'string',
				default: '',
				placeholder: 'xxxxxxxx@im.wechat',
				hint: '显示输入状态的用户；留空时依次取上游唯一 Wechat ClawBot Trigger 收到的消息的 from_user_id、凭证的「扫码用户ID(ilink_user_id)」',
			},
			{
				displayName: '上下文令牌(context_token)',
				name: 'context_token',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				hint: '留空时依次取上游 Wechat ClawBot Trigger 收到的同一用户消息中的上下文令牌、本工作流 Trigger 为该用户缓存的上下文令牌，都没有则不携带',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['setTyping'] } },
	properties,
);

/** 先获取该用户的输入状态凭据，再设置输入状态，输出设置接口的原始响应。 */
export const execute = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> => {
	const rawStatus = ctx.getNodeParameter('status', itemIndex, 1);
	const status = TYPING_STATUSES.find((value) => String(value) === readText(rawStatus));
	if (status === undefined) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「状态(status)」的取值无效：${describeValue(rawStatus)}`,
			{
				itemIndex,
				description: '请选择「正在输入」或「取消输入」，使用表达式时结果须为 1 或 2',
			},
		);
	}
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const target = await resolveTarget(ctx, itemIndex, {
		userId: options.ilink_user_id,
		contextToken: options.context_token,
		userLabel: TYPING_USER_LABEL,
	});
	const configBody: IDataObject = { ilink_user_id: target.userId };
	if (target.contextToken) configBody.context_token = target.contextToken;
	const requestContext = { itemIndex, resource: 'message' };
	const { json: config } = await clawBotRequest(
		ctx,
		{ method: 'POST', url: GET_CONFIG_URL, body: configBody },
		requestContext,
	);
	const typingTicket = readText(config.typing_ticket);
	if (!typingTicket) {
		throw new NodeApiError(ctx.getNode(), config as JsonObject, {
			itemIndex,
			message: '获取输入状态凭据失败：接口没有返回 typing_ticket',
			description: '请让用户先在微信里给 ClawBot 发一条消息再重试',
		});
	}
	return clawBotRequest(
		ctx,
		{
			method: 'POST',
			url: SEND_TYPING_URL,
			body: { ilink_user_id: target.userId, typing_ticket: typingTicket, status },
		},
		requestContext,
	);
};
