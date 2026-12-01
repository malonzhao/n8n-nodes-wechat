import { randomBytes } from 'crypto';
import { IDataObject, INodeProperties } from 'n8n-workflow';
import { ResolvedTarget } from './recipient';

/** 「发送消息」接口地址。 */
export const SEND_MESSAGE_URL = '/ilink/bot/sendmessage';

/** bot 发出的消息的 message_type。 */
export const BOT_MESSAGE_TYPE = 2;

/** 已完成消息的 message_state。 */
export const FINISHED_MESSAGE_STATE = 2;

/** 发送类操作中接收方参数的显示名。 */
export const RECIPIENT_LABEL = '接收方(to_user_id)';

/** 发送类操作选项中的接收方参数。 */
export const recipientOption: INodeProperties = {
	displayName: RECIPIENT_LABEL,
	name: 'to_user_id',
	type: 'string',
	default: '',
	placeholder: 'xxxxxxxx@im.wechat',
	hint: '接收消息的用户；留空时依次取上游唯一 Wechat ClawBot Trigger 收到的消息的 from_user_id、凭证的「扫码用户ID(ilink_user_id)」',
};

/** 发送类操作选项中的上下文令牌参数。 */
export const contextTokenOption: INodeProperties = {
	displayName: '上下文令牌(context_token)',
	name: 'context_token',
	type: 'string',
	typeOptions: { password: true },
	default: '',
	hint: '留空时依次取上游 Wechat ClawBot Trigger 收到的同一接收方消息的 context_token、本工作流 Trigger 为该用户缓存的上下文令牌，都没有则不携带；用户在本次绑定后没有给 ClawBot 发过消息时，接口可能返回成功但消息不会送达',
};

/** 发送类操作选项中的运行ID参数。 */
export const runIdOption: INodeProperties = {
	displayName: '运行ID(run_id)',
	name: 'run_id',
	type: 'string',
	default: '',
	placeholder: 'run-1',
	hint: '同一轮回复中的「发送工具调用进度」与「发送文本消息」填写相同的值，使它们关联到同一次运行',
};

/** 生成每条消息各自唯一的 client_id。 */
export const generateClientId = (): string =>
	`n8n-nodes-wechat:${Date.now()}-${randomBytes(4).toString('hex')}`;

/** 构造以 bot 身份发出、只含一个内容项的 sendmessage 请求体，未取得的上下文令牌与运行ID不出现在请求中。 */
export const buildMessageBody = (
	target: ResolvedTarget,
	item: IDataObject,
	runId?: string,
): IDataObject => {
	const msg: IDataObject = {
		from_user_id: '',
		to_user_id: target.userId,
		client_id: generateClientId(),
		message_type: BOT_MESSAGE_TYPE,
		message_state: FINISHED_MESSAGE_STATE,
		item_list: [item],
	};
	if (target.contextToken) msg.context_token = target.contextToken;
	if (runId) msg.run_id = runId;
	return { msg };
};
