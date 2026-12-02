import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	NodeApiError,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { clawBotRequest } from '../../GenericFunctions';
import {
	buildMessageBody,
	contextTokenOption,
	RECIPIENT_LABEL,
	recipientOption,
	runIdOption,
	SEND_MESSAGE_URL,
} from './outbound';
import { readText, resolveTarget } from './recipient';

/** 每条文本消息最多包含的字符数。 */
export const TEXT_CHUNK_LIMIT = 4000;

/** 文本项的 type。 */
export const TEXT_ITEM_TYPE = 1;

export const option: INodePropertyOptions = {
	name: '发送文本消息',
	value: 'sendText',
	action: '发送文本消息',
	description:
		'只支持与扫码绑定的本人私聊；超过 4000 个字符时默认拆成多条依次发送，每条消息输出一项',
};

const properties: INodeProperties[] = [
	{
		displayName: '文本内容(text)',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		placeholder: '明天晴，最高气温 25 摄氏度',
		hint: '要发送的文本，可以用表达式引用上游节点的输出，例如 AI Agent 的回复',
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			recipientOption,
			contextTokenOption,
			runIdOption,
			{
				displayName: '自动拆分长文本',
				name: 'splitLongText',
				type: 'boolean',
				default: true,
				description: 'Whether to split text longer than 4000 characters into multiple messages',
				hint: '开启时超过 4000 个字符的文本按顺序拆成多条发送，每条不超过 4000 个字符；某条发送失败时，已发出的消息不能撤回',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['sendText'] } },
	properties,
);

/** 按 Unicode 码点把文本切成每段不超过 limit 个字符的列表，不拆开同一个字符。 */
export const splitText = (text: string, limit: number = TEXT_CHUNK_LIMIT): string[] => {
	const chars = Array.from(text);
	const chunks: string[] = [];
	for (let start = 0; start < chars.length; start += limit) {
		chunks.push(chars.slice(start, start + limit).join(''));
	}
	return chunks;
};

/** 向接收方依次发送文本消息，每条消息输出一个原始响应。 */
export const execute = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> => {
	const text = String(ctx.getNodeParameter('text', itemIndex, '') ?? '');
	if (!text.trim()) {
		throw new NodeOperationError(ctx.getNode(), '「文本内容(text)」不能为空', {
			itemIndex,
			description: '请填写要发送的文本，使用表达式时确认其结果不为空',
		});
	}
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const target = await resolveTarget(ctx, itemIndex, {
		userId: options.to_user_id,
		contextToken: options.context_token,
		userLabel: RECIPIENT_LABEL,
	});
	const runId = readText(options.run_id);
	const chunks = options.splitLongText === false ? [text] : splitText(text);
	const outputs: INodeExecutionData[] = [];
	for (const [index, chunk] of chunks.entries()) {
		const body = buildMessageBody(
			target,
			{ type: TEXT_ITEM_TYPE, text_item: { text: chunk } },
			runId,
		);
		try {
			outputs.push(
				await clawBotRequest(
					ctx,
					{ method: 'POST', url: SEND_MESSAGE_URL, body },
					{ itemIndex, resource: 'message' },
				),
			);
		} catch (error) {
			const failure =
				error instanceof NodeApiError || error instanceof NodeOperationError
					? error
					: new NodeOperationError(ctx.getNode(), error as Error, { itemIndex });
			if (index > 0) {
				const sent = `已发出前 ${index} 条（共 ${chunks.length} 条），这些消息不能撤回`;
				failure.description = failure.description ? `${sent}；${failure.description}` : sent;
			}
			throw failure;
		}
	}
	return outputs;
};
