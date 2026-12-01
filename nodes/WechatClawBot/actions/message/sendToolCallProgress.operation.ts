import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import {
	buildMessageBody,
	contextTokenOption,
	RECIPIENT_LABEL,
	recipientOption,
	runIdOption,
	SEND_MESSAGE_URL,
} from './outbound';
import { describeValue, readText, resolveTarget } from './recipient';

/** 工具调用开始项的 type。 */
export const TOOL_CALL_START_TYPE = 11;

/** 工具调用结束项的 type。 */
export const TOOL_CALL_RESULT_TYPE = 12;

/** 「进度类型」允许的取值。 */
export const PROGRESS_TYPES = ['start', 'end'];

/** 「调用结果(status)」允许的取值。 */
export const TOOL_CALL_STATUSES = ['completed', 'failed', 'blocked'];

export const option: INodePropertyOptions = {
	name: '发送工具调用进度',
	value: 'sendToolCallProgress',
	action: '发送工具调用进度',
	description:
		'只支持与扫码绑定的本人私聊；与同一轮回复的文本消息填写相同的「运行ID(run_id)」时，进度会与该回复一起显示',
};

const properties: INodeProperties[] = [
	{
		displayName: '进度类型',
		name: 'progressType',
		type: 'options',
		options: [
			{ name: '开始', value: 'start' },
			{ name: '结束', value: 'end' },
		],
		default: 'start',
		required: true,
		hint: '调用工具前发送「开始」，工具返回后发送「结束」并选择调用结果',
	},
	{
		displayName: '工具名称(tool_name)',
		name: 'tool_name',
		type: 'string',
		default: '',
		required: true,
		placeholder: '天气查询',
		hint: '在微信中显示的工具名称',
	},
	{
		displayName: '调用结果(status)',
		name: 'status',
		type: 'options',
		options: [
			{ name: '成功', value: 'completed' },
			{ name: '失败', value: 'failed' },
			{ name: '已阻止', value: 'blocked' },
		],
		default: 'completed',
		required: true,
		displayOptions: { show: { progressType: ['end'] } },
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: '工具调用ID(tool_call_id)',
				name: 'tool_call_id',
				type: 'string',
				default: '',
				placeholder: 'call_1',
				hint: '同一次工具调用的「开始」与「结束」填写相同的值，用于区分同名工具的多次调用',
			},
			runIdOption,
			recipientOption,
			contextTokenOption,
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['sendToolCallProgress'] } },
	properties,
);

/** 按进度类型构造工具调用开始或结束消息的 sendmessage 请求。 */
export const buildRequest = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<IHttpRequestOptions> => {
	const toolName = readText(ctx.getNodeParameter('tool_name', itemIndex, ''));
	if (!toolName) {
		throw new NodeOperationError(ctx.getNode(), '「工具名称(tool_name)」不能为空', {
			itemIndex,
			description: '请填写在微信中显示的工具名称',
		});
	}
	const rawProgressType = ctx.getNodeParameter('progressType', itemIndex, 'start');
	const progressType = readText(rawProgressType);
	if (!PROGRESS_TYPES.includes(progressType)) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「进度类型」的取值无效：${describeValue(rawProgressType)}`,
			{ itemIndex, description: '请选择「开始」或「结束」，使用表达式时结果须为 start 或 end' },
		);
	}
	let status = '';
	if (progressType === 'end') {
		const rawStatus = ctx.getNodeParameter('status', itemIndex, 'completed');
		status = readText(rawStatus);
		if (!TOOL_CALL_STATUSES.includes(status)) {
			throw new NodeOperationError(
				ctx.getNode(),
				`「调用结果(status)」的取值无效：${describeValue(rawStatus)}`,
				{
					itemIndex,
					description:
						'请选择「成功」「失败」或「已阻止」，使用表达式时结果须为 completed、failed 或 blocked',
				},
			);
		}
	}
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const target = await resolveTarget(ctx, itemIndex, {
		userId: options.to_user_id,
		contextToken: options.context_token,
		userLabel: RECIPIENT_LABEL,
	});
	const tool: IDataObject = { tool_name: toolName };
	const toolCallId = readText(options.tool_call_id);
	if (toolCallId) tool.tool_call_id = toolCallId;
	const item: IDataObject =
		progressType === 'end'
			? {
					type: TOOL_CALL_RESULT_TYPE,
					create_time_ms: Date.now(),
					is_completed: true,
					tool_call_result_item: { ...tool, status },
				}
			: {
					type: TOOL_CALL_START_TYPE,
					create_time_ms: Date.now(),
					is_completed: false,
					tool_call_start_item: tool,
				};
	return {
		method: 'POST',
		url: SEND_MESSAGE_URL,
		body: buildMessageBody(target, item, readText(options.run_id)),
	};
};
