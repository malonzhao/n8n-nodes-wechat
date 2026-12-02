import {
	IDataObject,
	IHttpRequestOptions,
	NodeApiError,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';
import { WechatClawBot } from '../../../nodes/WechatClawBot/WechatClawBot.node';
import { cacheContextToken } from '../../../nodes/WechatClawBot/ContextTokenCache';
import {
	readUpstreamMessage,
	resolveTarget,
	upstreamMessageExpression,
} from '../../../nodes/WechatClawBot/actions/message/recipient';
import { splitText } from '../../../nodes/WechatClawBot/actions/message/sendText.operation';
import { createFakeContext, FakeContextOptions } from '../../helpers/fakeExecuteFunctions';

const node = new WechatClawBot();

const CREDENTIAL_ID = 'wechatClawBotApi-id';
const TRIGGER_NAME = 'Wechat ClawBot Trigger';
const TRIGGER_EXPRESSION = `{{ $("${TRIGGER_NAME}").first().json }}`;

/** 上游的 Wechat ClawBot Trigger。 */
const clawBotTrigger = (name: string = TRIGGER_NAME): NodeTypeAndVersion => ({
	name,
	type: 'n8n-nodes-wechat.wechatClawBotTrigger',
	typeVersion: 1,
	disabled: false,
});

/** 上游的定时触发器。 */
const scheduleTrigger: NodeTypeAndVersion = {
	name: 'Schedule Trigger',
	type: 'n8n-nodes-base.scheduleTrigger',
	typeVersion: 1,
	disabled: false,
};

/** Trigger 输出的用户消息。 */
const triggerMessage = (from: string, token: string): IDataObject => ({
	message_id: '7225616052734251018',
	from_user_id: from,
	to_user_id: 'bot@im.bot',
	message_type: 1,
	context_token: token,
	item_list: [{ type: 1, text_item: { text: '今天天气怎么样' } }],
});

/** 「消息」资源的测试上下文参数。 */
interface MessageContextOptions extends FakeContextOptions {
	operation: string;
	credentialUserId?: string;
	cached?: Array<[string, string]>;
}

/** 以「消息」资源构造执行上下文，并挂上带缓存的工作流静态数据。 */
const messageContext = ({
	operation,
	credentialUserId = 'owner@im.wechat',
	cached = [],
	...options
}: MessageContextOptions) => {
	const staticData: IDataObject = {};
	cached.forEach(([user, token], index) =>
		cacheContextToken(staticData, CREDENTIAL_ID, user, token, index + 1),
	);
	const fake = createFakeContext({
		nodeName: 'Wechat ClawBot',
		nodeType: 'n8n-nodes-wechat.wechatClawBot',
		credentials: {
			wechatClawBotApi: {
				bot_token: 'TOKEN',
				baseurl: 'https://ilinkai.weixin.qq.com',
				ilink_user_id: credentialUserId,
				channel_version: '',
				bot_agent: '',
			},
		},
		...options,
		parameters: { resource: 'message', operation, options: {}, ...options.parameters },
	});
	const getWorkflowStaticData = jest.fn(() => staticData);
	Object.assign(fake.ctx, { getWorkflowStaticData });
	return { ...fake, staticData, getWorkflowStaticData };
};

/** 把字符串包装为接口返回的原始字节。 */
const raw = (text: string) => Buffer.from(text, 'utf8');

/** 返回第 n 次请求的选项。 */
const requestAt = (mock: jest.Mock, index: number) =>
	mock.mock.calls[index][1] as IHttpRequestOptions;

/** 返回第 n 次请求体中的 msg。 */
const msgAt = (mock: jest.Mock, index: number) =>
	(requestAt(mock, index).body as IDataObject).msg as IDataObject;

/** 执行节点并返回抛出的错误。 */
const runError = async (ctx: ReturnType<typeof messageContext>['ctx']) => {
	try {
		await node.execute.call(ctx);
	} catch (error) {
		return error as Error & { description?: string };
	}
	throw new Error('预期执行失败');
};

describe('ClawBot 消息：接收方与上下文令牌的取值', () => {
	it('参数填写时直接使用，不读取上游 Trigger 与缓存', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression, getWorkflowStaticData } =
			messageContext({
				operation: 'sendText',
				parameters: {
					text: '明天晴',
					options: { to_user_id: ' user_b@im.wechat ', context_token: 'MANUAL' },
				},
				parentNodes: [clawBotTrigger()],
				expressionValues: { [TRIGGER_EXPRESSION]: triggerMessage('user_a@im.wechat', 'UP') },
				cached: [['user_b@im.wechat', 'CACHED']],
			});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0)).toMatchObject({
			to_user_id: 'user_b@im.wechat',
			context_token: 'MANUAL',
		});
		expect(evaluateExpression).not.toHaveBeenCalled();
		expect(getWorkflowStaticData).not.toHaveBeenCalled();
	});

	it('都留空时取上游唯一 Trigger 消息的 from_user_id 与 context_token，即使缓存中有更早的令牌', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴' },
			parentNodes: [scheduleTrigger, clawBotTrigger()],
			expressionValues: { [TRIGGER_EXPRESSION]: triggerMessage('user_a@im.wechat', 'UP') },
			cached: [['user_a@im.wechat', 'OLD']],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0)).toMatchObject({
			to_user_id: 'user_a@im.wechat',
			context_token: 'UP',
		});
		expect(evaluateExpression).toHaveBeenCalledWith(TRIGGER_EXPRESSION, 0);
	});

	it('接收方与上游消息的发送者不同时，改用缓存中该接收方的令牌', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴', options: { to_user_id: 'user_b@im.wechat' } },
			parentNodes: [clawBotTrigger()],
			expressionValues: { [TRIGGER_EXPRESSION]: triggerMessage('user_a@im.wechat', 'UP') },
			cached: [
				['user_a@im.wechat', 'CACHED_A'],
				['user_b@im.wechat', 'CACHED_B'],
			],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0)).toMatchObject({
			to_user_id: 'user_b@im.wechat',
			context_token: 'CACHED_B',
		});
	});

	it('定时触发时接收方回退到凭证的扫码用户ID，并使用缓存的最近令牌', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression } = messageContext({
			operation: 'sendText',
			parameters: { text: '早上好' },
			credentialUserId: 'user_a@im.wechat',
			parentNodes: [scheduleTrigger],
			cached: [['user_a@im.wechat', 'CACHED_A']],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0)).toMatchObject({
			to_user_id: 'user_a@im.wechat',
			context_token: 'CACHED_A',
		});
		expect(evaluateExpression).not.toHaveBeenCalled();
	});

	it('上游 Trigger 本次没有运行、表达式求值抛错时回退到凭证与缓存，不报错', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression, logger } = messageContext({
			operation: 'sendText',
			parameters: { text: '早上好' },
			credentialUserId: 'user_a@im.wechat',
			parentNodes: [scheduleTrigger, clawBotTrigger()],
			cached: [['user_a@im.wechat', 'CACHED_A']],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(evaluateExpression).toHaveBeenCalledTimes(1);
		expect(evaluateExpression.mock.results[0].type).toBe('throw');
		expect(logger.debug).toHaveBeenCalledTimes(1);
		expect(logger.debug).toHaveBeenCalledWith(
			`Wechat ClawBot 读取上游 Trigger 消息失败，改用凭证与缓存取值：未定义的表达式 ${TRIGGER_EXPRESSION}`,
		);
		expect(msgAt(httpRequestWithAuthentication, 0)).toMatchObject({
			to_user_id: 'user_a@im.wechat',
			context_token: 'CACHED_A',
		});
	});

	it('上游有多个 Wechat ClawBot Trigger 时视为没有，不读取任何一个', async () => {
		const { ctx, httpRequestWithAuthentication, evaluateExpression } = messageContext({
			operation: 'sendText',
			parameters: { text: '早上好' },
			parentNodes: [clawBotTrigger('A'), clawBotTrigger('B')],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(evaluateExpression).not.toHaveBeenCalled();
		expect(msgAt(httpRequestWithAuthentication, 0).to_user_id).toBe('owner@im.wechat');
	});

	it('已停用的 Trigger 不参与查找', () => {
		const disabled = { ...clawBotTrigger('停用的'), disabled: true };
		const { ctx, evaluateExpression } = messageContext({
			operation: 'sendText',
			parentNodes: [disabled, clawBotTrigger()],
			expressionValues: { [TRIGGER_EXPRESSION]: triggerMessage('user_a@im.wechat', 'UP') },
		});
		expect(readUpstreamMessage(ctx, 0)).toMatchObject({ from_user_id: 'user_a@im.wechat' });
		expect(evaluateExpression).toHaveBeenCalledTimes(1);
	});

	it('节点名含引号与花括号时，表达式中的节点名被转义，解析后与原名一致', () => {
		const name = '收消息 "ClawBot" {{x}} \\ 结束';
		const expression = upstreamMessageExpression(name);
		const match = /^\{\{ \$\((.*)\)\.first\(\)\.json \}\}$/.exec(expression);
		expect(match).not.toBeNull();
		const literal = (match as RegExpExecArray)[1];
		expect(literal).not.toMatch(/[{}]/);
		expect(JSON.parse(literal)).toBe(name);
		expect(new Function(`return ${literal}`)()).toBe(name);

		const { ctx, evaluateExpression } = messageContext({
			operation: 'sendText',
			parentNodes: [clawBotTrigger(name)],
			expressionValues: { [expression]: triggerMessage('user_a@im.wechat', 'UP') },
		});
		expect(readUpstreamMessage(ctx, 0)).toMatchObject({ context_token: 'UP' });
		expect(evaluateExpression).toHaveBeenCalledWith(expression, 0);
	});

	it('表达式返回的不是对象时视为没有上游消息', () => {
		const { ctx } = messageContext({
			operation: 'sendText',
			parentNodes: [clawBotTrigger()],
			expressionValues: { [TRIGGER_EXPRESSION]: 'not an object' },
		});
		expect(readUpstreamMessage(ctx, 0)).toBeUndefined();
	});

	it('三者都没有时报错并指明接收方参数与凭证字段，不发请求', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴' },
			credentialUserId: '',
			parentNodes: [scheduleTrigger],
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(
			'无法确定接收方：「接收方(to_user_id)」留空，没有读到上游 Wechat ClawBot Trigger 的消息，凭证也没有填写「扫码用户ID(ilink_user_id)」',
		);
		expect(error.description).toBe(
			'请填写「接收方(to_user_id)」，或在凭证中填写「扫码用户ID(ilink_user_id)」；作为 AI Agent 的工具使用时读不到 Trigger 的消息，请在凭证中填写「扫码用户ID(ilink_user_id)」或在参数中填写接收方',
		);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('「设置输入状态」报错时指明「用户ID(ilink_user_id)」，不发请求', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status: 1 },
			credentialUserId: '',
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('「用户ID(ilink_user_id)」留空，没有读到上游');
		expect(error.message).toContain('扫码用户ID(ilink_user_id)');
		expect(error.description).toContain('作为 AI Agent 的工具使用时读不到 Trigger 的消息');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('没有可用令牌时请求不携带 context_token 字段', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴', options: { context_token: '  ' } },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0)).not.toHaveProperty('context_token');
	});

	it('缓存按凭证隔离，其他凭证缓存的令牌不被使用', async () => {
		const { ctx, staticData } = messageContext({ operation: 'sendText' });
		cacheContextToken(staticData, 'other-credential', 'owner@im.wechat', 'OTHER');
		await expect(
			resolveTarget(ctx, 0, { userId: '', contextToken: '', userLabel: '接收方(to_user_id)' }),
		).resolves.toEqual({ userId: 'owner@im.wechat', contextToken: undefined });
	});
});

describe('ClawBot 消息：发送文本消息', () => {
	it('请求体为 bot 发出的已完成文本消息，原样输出响应且消息 ID 为字符串', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: {
				text: '明天晴',
				options: { to_user_id: 'user_a@im.wechat', context_token: 'CTX' },
			},
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":7225616052734251018}'));
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([
			{ json: { message_id: '7225616052734251018' }, pairedItem: { item: 0 } },
		]);
		const options = requestAt(httpRequestWithAuthentication, 0);
		expect(httpRequestWithAuthentication.mock.calls[0][0]).toBe('wechatClawBotApi');
		expect(options).toMatchObject({ method: 'POST', url: '/ilink/bot/sendmessage' });
		expect((options.body as IDataObject).base_info).toBeDefined();
		const msg = msgAt(httpRequestWithAuthentication, 0);
		expect(msg).toEqual({
			from_user_id: '',
			to_user_id: 'user_a@im.wechat',
			client_id: expect.stringMatching(/^n8n-nodes-wechat:\d+-[0-9a-f]{8}$/),
			message_type: 2,
			message_state: 2,
			item_list: [{ type: 1, text_item: { text: '明天晴' } }],
			context_token: 'CTX',
		});
	});

	it('每条消息的 client_id 各不相同', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: 'a'.repeat(4001) },
			itemParameters: [{}, {}],
			items: [{ json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		const ids = httpRequestWithAuthentication.mock.calls.map(
			(_, index) => msgAt(httpRequestWithAuthentication, index).client_id,
		);
		expect(ids).toHaveLength(4);
		expect(new Set(ids).size).toBe(4);
	});

	it.each([[''], ['   \n ']])(
		'文本为「%s」时报错并指明「文本内容(text)」，不发请求',
		async (text) => {
			const { ctx, httpRequestWithAuthentication } = messageContext({
				operation: 'sendText',
				parameters: { text },
			});
			const error = await runError(ctx);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toContain('「文本内容(text)」');
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it('填写「运行ID(run_id)」时请求带 run_id，未填写时不带', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴' },
			itemParameters: [{ options: { run_id: 'run-1' } }, { options: { run_id: '' } }],
			items: [{ json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0).run_id).toBe('run-1');
		expect(msgAt(httpRequestWithAuthentication, 1)).not.toHaveProperty('run_id');
	});

	it('9000 个字符拆成 4000、4000、1000 三条依次发送，输出 3 项都关联同一输入', async () => {
		const text = `${'a'.repeat(4000)}${'b'.repeat(4000)}${'c'.repeat(1000)}`;
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"message_id":"2"}'))
			.mockResolvedValueOnce(raw('{"message_id":"3"}'));
		const [output] = await node.execute.call(ctx);
		const sent = [0, 1, 2].map(
			(index) =>
				(
					(msgAt(httpRequestWithAuthentication, index).item_list as IDataObject[])[0]
						.text_item as IDataObject
				).text as string,
		);
		expect(sent.map((chunk) => chunk.length)).toEqual([4000, 4000, 1000]);
		expect(sent.join('')).toBe(text);
		expect(output).toEqual([
			{ json: { message_id: '1' }, pairedItem: { item: 0 } },
			{ json: { message_id: '2' }, pairedItem: { item: 0 } },
			{ json: { message_id: '3' }, pairedItem: { item: 0 } },
		]);
	});

	it('emoji 位于第 4000 个字符时完整出现在同一条消息中', () => {
		const text = `${'a'.repeat(3999)}😀${'b'.repeat(10)}`;
		const chunks = splitText(text);
		expect(chunks).toHaveLength(2);
		expect(chunks[0].endsWith('😀')).toBe(true);
		expect(Array.from(chunks[0])).toHaveLength(4000);
		expect(chunks[1]).toBe('b'.repeat(10));
		expect(chunks.join('')).toBe(text);
	});

	it('关闭「自动拆分长文本」时整段原样发送', async () => {
		const text = 'x'.repeat(9000);
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text, options: { splitLongText: false } },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"message_id":"1"}'));
		const [output] = await node.execute.call(ctx);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(msgAt(httpRequestWithAuthentication, 0).item_list).toEqual([
			{ type: 1, text_item: { text } },
		]);
		expect(output).toHaveLength(1);
	});

	it('ret 不为 0 时抛出 NodeApiError，信息含 ret 与 errmsg', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: '明天晴' },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw('{"ret":-2,"errmsg":"invalid param"}'));
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-2');
		expect(error.message).toContain('invalid param');
	});

	it('拆分发送中某一段失败时整个 item 失败，之后的段不再发送', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: 'a'.repeat(9000) },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"ret":-14,"errmsg":"session timeout"}'));
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});

	it('拆分发送中第 2 段起失败时，说明中补充已发出的条数并保留原排查提示', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: 'a'.repeat(9000) },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"message_id":"2"}'))
			.mockResolvedValueOnce(raw('{"ret":-14,"errmsg":"session timeout"}'));
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-14');
		expect(error.description).toBe(
			'已发出前 2 条（共 3 条），这些消息不能撤回；令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」',
		);
	});

	it('第 2 段失败且原错误没有说明时，说明只写已发出的条数', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: 'a'.repeat(4001) },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"ret":-1,"errmsg":"system error"}'));
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.description).toBe('已发出前 1 条（共 2 条），这些消息不能撤回');
	});

	it('第 1 段就失败时不补充已发出的条数', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			parameters: { text: 'a'.repeat(9000) },
		});
		httpRequestWithAuthentication.mockResolvedValueOnce(
			raw('{"ret":-14,"errmsg":"session timeout"}'),
		);
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.description).not.toContain('已发出');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('开启「出错时继续」时拆分发送中途失败，失败项的说明带已发出的条数', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			itemParameters: [{ text: 'a'.repeat(4001) }, { text: '二' }],
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"ret":-2,"errmsg":"invalid param"}'))
			.mockResolvedValueOnce(raw('{"message_id":"3"}'));
		const [output] = await node.execute.call(ctx);
		expect(output).toHaveLength(2);
		expect(output[0].json.error).toContain('ret=-2');
		expect(output[0].json.description).toMatch(/^已发出前 1 条（共 2 条），这些消息不能撤回；/);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[1]).toEqual({ json: { message_id: '3' }, pairedItem: { item: 1 } });
	});

	it('多个 item 逐项读取参数并发送，输出带 pairedItem', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			itemParameters: [{ text: '一' }, { text: '二' }, { text: '三' }],
			items: [{ json: {} }, { json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"message_id":"2"}'))
			.mockResolvedValueOnce(raw('{"message_id":"3"}'));
		const [output] = await node.execute.call(ctx);
		const texts = [0, 1, 2].map(
			(index) =>
				(
					(msgAt(httpRequestWithAuthentication, index).item_list as IDataObject[])[0]
						.text_item as IDataObject
				).text,
		);
		expect(texts).toEqual(['一', '二', '三']);
		expect(output).toEqual([
			{ json: { message_id: '1' }, pairedItem: { item: 0 } },
			{ json: { message_id: '2' }, pairedItem: { item: 1 } },
			{ json: { message_id: '3' }, pairedItem: { item: 2 } },
		]);
	});

	it('开启「出错时继续」时失败项输出错误信息，其余照常', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendText',
			itemParameters: [{ text: '一' }, { text: '' }, { text: '三' }, { text: '四' }],
			items: [{ json: {} }, { json: {} }, { json: {} }, { json: {} }],
			continueOnFail: true,
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"message_id":"1"}'))
			.mockResolvedValueOnce(raw('{"ret":-2,"errmsg":"invalid param"}'))
			.mockResolvedValueOnce(raw('{"message_id":"4"}'));
		const [output] = await node.execute.call(ctx);
		expect(output).toHaveLength(4);
		expect(output[0]).toEqual({ json: { message_id: '1' }, pairedItem: { item: 0 } });
		expect(output[1].json.error).toContain('文本内容(text)');
		expect(output[1].pairedItem).toEqual({ item: 1 });
		expect(output[2].json.error).toContain('ret=-2');
		expect(output[2].json.description).toEqual(expect.any(String));
		expect(output[2].pairedItem).toEqual({ item: 2 });
		expect(output[3]).toEqual({ json: { message_id: '4' }, pairedItem: { item: 3 } });
	});
});

describe('ClawBot 消息：设置输入状态', () => {
	it('先以用户ID 与上下文令牌获取输入状态凭据，再以 status 1 设置，输出设置接口的原始响应', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status: 1, options: { context_token: 'CTX' } },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"ret":0,"typing_ticket":"TICKET"}'))
			.mockResolvedValueOnce(raw('{"ret":0}'));
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([{ json: { ret: 0 }, pairedItem: { item: 0 } }]);
		const config = requestAt(httpRequestWithAuthentication, 0);
		expect(config).toMatchObject({
			method: 'POST',
			url: '/ilink/bot/getconfig',
			body: { ilink_user_id: 'owner@im.wechat', context_token: 'CTX' },
		});
		const typing = requestAt(httpRequestWithAuthentication, 1);
		expect(typing).toMatchObject({
			method: 'POST',
			url: '/ilink/bot/sendtyping',
			body: { ilink_user_id: 'owner@im.wechat', typing_ticket: 'TICKET', status: 1 },
		});
	});

	it('「取消输入」时设置接口的 status 为 2，没有令牌时获取凭据的请求不带 context_token', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status: 2, options: { ilink_user_id: 'user_b@im.wechat' } },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"ret":0,"typing_ticket":"TICKET"}'))
			.mockResolvedValueOnce(raw('{"ret":0}'));
		await node.execute.call(ctx);
		const configBody = requestAt(httpRequestWithAuthentication, 0).body as IDataObject;
		expect(configBody.ilink_user_id).toBe('user_b@im.wechat');
		expect(configBody).not.toHaveProperty('context_token');
		expect(requestAt(httpRequestWithAuthentication, 1).body).toMatchObject({
			ilink_user_id: 'user_b@im.wechat',
			status: 2,
		});
	});

	it('获取凭据返回 ret -4 时报错，信息含 ret 与 errmsg，不调用设置接口', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status: 1 },
		});
		httpRequestWithAuthentication.mockResolvedValueOnce(
			raw('{"ret":-4,"errmsg":"GetTypingTicket rpc failed"}'),
		);
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-4');
		expect(error.message).toContain('GetTypingTicket rpc failed');
		expect(error.description).toContain('先在微信里给 ClawBot 发一条消息');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('获取凭据成功但没有返回 typing_ticket 时报错，不调用设置接口', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status: 1 },
		});
		httpRequestWithAuthentication.mockResolvedValueOnce(raw('{"ret":0}'));
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('typing_ticket');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('多个 item 逐项获取凭据并设置，输出带 pairedItem', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			itemParameters: [{ status: 1 }, { status: 2 }],
			items: [{ json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"ret":0,"typing_ticket":"T1"}'))
			.mockResolvedValueOnce(raw('{"ret":0}'))
			.mockResolvedValueOnce(raw('{"ret":0,"typing_ticket":"T2"}'))
			.mockResolvedValueOnce(raw('{"ret":0}'));
		const [output] = await node.execute.call(ctx);
		const urls = httpRequestWithAuthentication.mock.calls.map(
			(_, index) => requestAt(httpRequestWithAuthentication, index).url,
		);
		expect(urls).toEqual([
			'/ilink/bot/getconfig',
			'/ilink/bot/sendtyping',
			'/ilink/bot/getconfig',
			'/ilink/bot/sendtyping',
		]);
		expect(requestAt(httpRequestWithAuthentication, 1).body).toMatchObject({
			typing_ticket: 'T1',
			status: 1,
		});
		expect(requestAt(httpRequestWithAuthentication, 3).body).toMatchObject({
			typing_ticket: 'T2',
			status: 2,
		});
		expect(output).toEqual([
			{ json: { ret: 0 }, pairedItem: { item: 0 } },
			{ json: { ret: 0 }, pairedItem: { item: 1 } },
		]);
	});
	it.each([
		['1', 1],
		[' 2 ', 2],
	])('「状态(status)」为字符串「%s」时转换为 %s', async (status, expected) => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'setTyping',
			parameters: { status },
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw('{"ret":0,"typing_ticket":"TICKET"}'))
			.mockResolvedValueOnce(raw('{"ret":0}'));
		await node.execute.call(ctx);
		expect((requestAt(httpRequestWithAuthentication, 1).body as IDataObject).status).toBe(expected);
	});

	it.each([[0], [3], ['abc'], [''], [1.5]])(
		'「状态(status)」为 %p 时报错并带上收到的值，不发请求',
		async (status) => {
			const { ctx, httpRequestWithAuthentication } = messageContext({
				operation: 'setTyping',
				parameters: { status },
			});
			const error = await runError(ctx);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(`「状态(status)」的取值无效：${JSON.stringify(status)}`);
			expect(error.description).toBe(
				'请选择「正在输入」或「取消输入」，使用表达式时结果须为 1 或 2',
			);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it('「正在输入」「取消输入」对应的取值分别为 1、2', () => {
		const property = node.description.properties.find(
			(entry) =>
				entry.name === 'status' &&
				(entry.displayOptions?.show?.operation as string[] | undefined)?.includes('setTyping'),
		);
		expect(
			(property?.options as Array<{ name: string; value: unknown }>).map(({ name, value }) => [
				name,
				value,
			]),
		).toEqual([
			['正在输入', 1],
			['取消输入', 2],
		]);
	});
});

describe('ClawBot 消息：发送工具调用进度', () => {
	it('「开始」只发送一个 type 11 的项，带工具名称、工具调用ID 与运行ID', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: {
				progressType: 'start',
				tool_name: '天气查询',
				options: { tool_call_id: 'call_1', run_id: 'run-1', context_token: 'CTX' },
			},
		});
		httpRequestWithAuthentication.mockResolvedValue(raw(''));
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([{ json: {}, pairedItem: { item: 0 } }]);
		expect(requestAt(httpRequestWithAuthentication, 0)).toMatchObject({
			method: 'POST',
			url: '/ilink/bot/sendmessage',
		});
		expect(msgAt(httpRequestWithAuthentication, 0)).toEqual({
			from_user_id: '',
			to_user_id: 'owner@im.wechat',
			client_id: expect.stringMatching(/^n8n-nodes-wechat:/),
			message_type: 2,
			message_state: 2,
			context_token: 'CTX',
			run_id: 'run-1',
			item_list: [
				{
					type: 11,
					create_time_ms: expect.any(Number),
					is_completed: false,
					tool_call_start_item: { tool_name: '天气查询', tool_call_id: 'call_1' },
				},
			],
		});
	});

	it.each([
		['completed', 'completed'],
		['failed', 'failed'],
		['blocked', 'blocked'],
	])('「结束」且调用结果为 %s 时发送 type 12 的项，status 为 %s', async (status, expected) => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { progressType: 'end', tool_name: '天气查询', status },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw(''));
		await node.execute.call(ctx);
		expect(msgAt(httpRequestWithAuthentication, 0).item_list).toEqual([
			{
				type: 12,
				create_time_ms: expect.any(Number),
				is_completed: true,
				tool_call_result_item: { tool_name: '天气查询', status: expected },
			},
		]);
	});

	it('未填写的 tool_call_id 与 run_id 不出现在请求中', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: {
				progressType: 'start',
				tool_name: '天气查询',
				options: { tool_call_id: '', run_id: ' ' },
			},
		});
		httpRequestWithAuthentication.mockResolvedValue(raw(''));
		await node.execute.call(ctx);
		const msg = msgAt(httpRequestWithAuthentication, 0);
		expect(msg).not.toHaveProperty('run_id');
		expect((msg.item_list as IDataObject[])[0].tool_call_start_item).toEqual({
			tool_name: '天气查询',
		});
	});

	it('开始、结束与文本回复填写相同的运行ID 时三个请求的 run_id 相同', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { tool_name: '天气查询', text: '明天晴', options: { run_id: 'run-9' } },
			itemParameters: [
				{ progressType: 'start' },
				{ progressType: 'end', status: 'completed' },
				{ operation: 'sendText' },
			],
			items: [{ json: {} }, { json: {} }, { json: {} }],
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(raw(''))
			.mockResolvedValueOnce(raw(''))
			.mockResolvedValueOnce(raw('{"message_id":"1"}'));
		await node.execute.call(ctx);
		const runIds = [0, 1, 2].map((index) => msgAt(httpRequestWithAuthentication, index).run_id);
		expect(runIds).toEqual(['run-9', 'run-9', 'run-9']);
	});

	it('工具名称为空时报错并指明「工具名称(tool_name)」，不发请求', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { progressType: 'start', tool_name: '  ' },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('「工具名称(tool_name)」');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('ret 不为 0 时抛出 NodeApiError', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { progressType: 'start', tool_name: '天气查询' },
		});
		httpRequestWithAuthentication.mockResolvedValue(
			raw('{"errcode":-14,"errmsg":"session timeout"}'),
		);
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('errcode=-14');
	});

	it('「进度类型」取值无效时报错并带上收到的值，不发请求', async () => {
		const { ctx, httpRequestWithAuthentication } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { progressType: 'middle', tool_name: '天气查询' },
		});
		const error = await runError(ctx);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「进度类型」的取值无效："middle"');
		expect(error.description).toBe('请选择「开始」或「结束」，使用表达式时结果须为 start 或 end');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it.each([['success'], [''], [1]])(
		'「结束」时「调用结果(status)」为 %p 报错并带上收到的值，不发请求',
		async (status) => {
			const { ctx, httpRequestWithAuthentication } = messageContext({
				operation: 'sendToolCallProgress',
				parameters: { progressType: 'end', tool_name: '天气查询', status },
			});
			const error = await runError(ctx);
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(`「调用结果(status)」的取值无效：${JSON.stringify(status)}`);
			expect(error.description).toBe(
				'请选择「成功」「失败」或「已阻止」，使用表达式时结果须为 completed、failed 或 blocked',
			);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it('「开始」时不校验也不读取「调用结果(status)」', async () => {
		const { ctx, httpRequestWithAuthentication, getNodeParameter } = messageContext({
			operation: 'sendToolCallProgress',
			parameters: { progressType: 'start', tool_name: '天气查询', status: 'success' },
		});
		httpRequestWithAuthentication.mockResolvedValue(raw(''));
		await node.execute.call(ctx);
		expect(getNodeParameter.mock.calls.map(([name]) => name)).not.toContain('status');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('「进度类型」与「调用结果(status)」的选项对应的取值', () => {
		const optionsOf = (name: string) =>
			(
				node.description.properties.find(
					(entry) =>
						entry.name === name &&
						(entry.displayOptions?.show?.operation as string[] | undefined)?.includes(
							'sendToolCallProgress',
						),
				)?.options as Array<{ name: string; value: unknown }>
			).map((option) => [option.name, option.value]);
		expect(optionsOf('progressType')).toEqual([
			['开始', 'start'],
			['结束', 'end'],
		]);
		expect(optionsOf('status')).toEqual([
			['成功', 'completed'],
			['失败', 'failed'],
			['已阻止', 'blocked'],
		]);
	});
});
