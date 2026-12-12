import { IDataObject, NodeOperationError, NodeTypeAndVersion } from 'n8n-workflow';
import { xml2js } from 'xml-js';
import {
	assertReplyParties,
	assertTriggerAesKey,
	buildReplyXml,
	findPassiveTrigger,
	findUniqueUpstreamTrigger,
	getReplyBuilder,
	isNodeOfType,
	notRespondedResult,
	resolveTriggerValue,
	sendPassiveReply,
	UpstreamTrigger,
} from '../../utils/PassiveReply';
import { createFakeContext } from '../helpers/fakeExecuteFunctions';

const TYPE = 'wechatWeComTrigger';
const LABELS = { triggerName: 'Wechat WeCom Trigger' };

/** 构造上游节点信息。 */
const parent = (
	name: string,
	type = `n8n-nodes-wechat.${TYPE}`,
	parameters: NodeTypeAndVersion['parameters'] = { token: 't' },
): NodeTypeAndVersion => ({ name, type, typeVersion: 1, disabled: false, parameters });

/** 调用 findUniqueUpstreamTrigger 并返回抛出的错误。 */
const catchError = (parentNodes: NodeTypeAndVersion[], itemIndex = 0) => {
	const { ctx } = createFakeContext({ parentNodes });
	try {
		findUniqueUpstreamTrigger(ctx, TYPE, itemIndex, LABELS);
	} catch (error) {
		return error as NodeOperationError;
	}
	throw new Error('未抛出错误');
};

describe('被动回复：判断节点类型（isNodeOfType）', () => {
	it.each([TYPE, `n8n-nodes-wechat.${TYPE}`, `@scope/n8n-nodes-wechat.${TYPE}`, `CUSTOM.${TYPE}`])(
		'%s 视为匹配',
		(type) => {
			expect(isNodeOfType(type, TYPE)).toBe(true);
		},
	);

	it.each([
		`${TYPE}X`,
		`n8n-nodes-wechat.${TYPE}X`,
		`x${TYPE}`,
		'n8n-nodes-base.webhook',
		'n8n-nodes-wechat.weComTrigger',
	])('%s 视为不匹配', (type) => {
		expect(isNodeOfType(type, TYPE)).toBe(false);
	});
});

describe('被动回复：查找唯一的上游 Trigger（findUniqueUpstreamTrigger）', () => {
	it('唯一的上游 Trigger 返回该节点，并以 includeNodeParameters 查询当前节点的上游', () => {
		const trigger = parent('企业微信回调', `@scope/n8n-nodes-wechat.${TYPE}`);
		const { ctx, getParentNodes } = createFakeContext({
			nodeName: '被动回复',
			parentNodes: [parent('Webhook', 'n8n-nodes-base.webhook'), trigger],
		});
		expect(findUniqueUpstreamTrigger(ctx, TYPE, 0, LABELS)).toBe(trigger);
		expect(getParentNodes).toHaveBeenCalledWith('被动回复', { includeNodeParameters: true });
	});

	it('没有匹配的上游 Trigger 时报错并带 itemIndex', () => {
		const error = catchError(
			[parent('Webhook', 'n8n-nodes-base.webhook'), parent('X', `${TYPE}X`)],
			2,
		);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('该操作需要由 Wechat WeCom Trigger 触发');
		expect(error.description).toBe('请把「被动回复」放在以 Wechat WeCom Trigger 开始的工作流中');
		expect(error.context.itemIndex).toBe(2);
	});

	it('有多个上游 Trigger 时报错列出名称并带 itemIndex', () => {
		const error = catchError([parent('回调 A'), parent('回调 B', TYPE)], 1);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('上游有多个 Wechat WeCom Trigger：回调 A、回调 B');
		expect(error.description).toBe(
			'无法确定使用哪个 Trigger 的「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」，请把「被动回复」拆到各个 Trigger 各自的分支中',
		);
		expect(error.context.itemIndex).toBe(1);
	});

	it('上游 Trigger 缺少参数时报错并带 itemIndex', () => {
		const error = catchError([{ name: '回调', type: TYPE, typeVersion: 1, disabled: false }], 3);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('无法读取上游 Trigger 回调 的参数');
		expect(error.description).toBe(
			'当前 n8n 版本无法读取上游 Trigger 的参数，「被动回复」需要从中获取「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」',
		);
		expect(error.context.itemIndex).toBe(3);
	});

	it('报错文案按 triggerName 生成', () => {
		const { ctx } = createFakeContext({ parentNodes: [] });
		expect(() =>
			findUniqueUpstreamTrigger(ctx, 'wechatOfficialAccountTrigger', 0, {
				triggerName: 'Wechat OfficialAccount Trigger',
			}),
		).toThrow('该操作需要由 Wechat OfficialAccount Trigger 触发');
	});
});

describe('被动回复：读取上游 Trigger 的参数值（resolveTriggerValue）', () => {
	it('以 = 开头的值按当前 item 求值表达式', () => {
		const { ctx, evaluateExpression } = createFakeContext({
			expressionValues: { '{{ $vars.token }}': 'secret' },
		});
		expect(resolveTriggerValue(ctx, '={{ $vars.token }}', 2)).toBe('secret');
		expect(evaluateExpression).toHaveBeenCalledWith('{{ $vars.token }}', 2);
	});

	it('表达式求值为 undefined 时返回空串', () => {
		const { ctx } = createFakeContext({ expressionValues: { '{{ $vars.none }}': undefined } });
		expect(resolveTriggerValue(ctx, '={{ $vars.none }}', 0)).toBe('');
	});

	it('普通值原样转为字符串，不调用表达式求值', () => {
		const { ctx, evaluateExpression } = createFakeContext();
		expect(resolveTriggerValue(ctx, 'plain', 0)).toBe('plain');
		expect(resolveTriggerValue(ctx, 42, 0)).toBe('42');
		expect(resolveTriggerValue(ctx, undefined, 0)).toBe('');
		expect(evaluateExpression).not.toHaveBeenCalled();
	});
});

describe('被动回复：生成回复 XML（buildReplyXml）', () => {
	it('字符串原样写入 CDATA，数值不包 CDATA', () => {
		expect(buildReplyXml({ Content: 'a < b & c > d', CreateTime: 1700000000 })).toBe(
			'<xml><Content><![CDATA[a < b & c > d]]></Content><CreateTime>1700000000</CreateTime></xml>',
		);
	});

	it('内容含 ]]> 时改用实体转义，不使用 CDATA', () => {
		expect(buildReplyXml({ Content: 'x]]>y' })).toBe('<xml><Content>x]]&gt;y</Content></xml>');
	});

	it('内容含 ]]> 时按 &、<、> 转义，字面量 &amp; 变为 &amp;amp;，解析回来文本一致', () => {
		const content = 'a < b & c > d &amp; e ]]> f\n第二行';
		const xml = buildReplyXml({ Content: content });
		expect(xml).toBe(
			'<xml><Content>a &lt; b &amp; c &gt; d &amp;amp; e ]]&gt; f\n第二行</Content></xml>',
		);
		const parsed = (xml2js(xml, { compact: true }) as any).xml.Content;
		expect(parsed._cdata).toBeUndefined();
		expect(parsed._text).toBe(content);
	});

	it('内容不含 ]]> 时字面量 &amp; 原样写入单段 CDATA', () => {
		const xml = buildReplyXml({ Content: 'a &amp; b' });
		expect(xml).toBe('<xml><Content><![CDATA[a &amp; b]]></Content></xml>');
		expect((xml2js(xml, { compact: true }) as any).xml.Content._cdata).toBe('a &amp; b');
	});

	it('数值与布尔原样写入，空字符串写成空 CDATA，null 与 undefined 不输出', () => {
		expect(
			buildReplyXml({ A: 0, B: 1.5, C: true, D: '', E: null, F: undefined } as IDataObject),
		).toBe('<xml><A>0</A><B>1.5</B><C>true</C><D><![CDATA[]]></D></xml>');
	});

	it('嵌套对象中的字符串同样按是否含 ]]> 选择写法', () => {
		expect(buildReplyXml({ Music: { Title: 't]]>', Description: 'd' }, ArticleCount: 2 })).toBe(
			'<xml><Music><Title>t]]&gt;</Title><Description><![CDATA[d]]></Description></Music>' +
				'<ArticleCount>2</ArticleCount></xml>',
		);
	});

	it('数组展开为重复的同名元素', () => {
		expect(buildReplyXml({ item: ['a', 1, { Title: 'b' }] })).toBe(
			'<xml><item><![CDATA[a]]></item><item>1</item><item><Title><![CDATA[b]]></Title></item></xml>',
		);
	});

	it('嵌套对象与数组按层级展开', () => {
		expect(
			buildReplyXml({
				Image: { MediaId: 'm1' },
				Articles: { item: [{ Title: 't1' }, { Title: 't2' }] },
			}),
		).toBe(
			'<xml><Image><MediaId><![CDATA[m1]]></MediaId></Image>' +
				'<Articles><item><Title><![CDATA[t1]]></Title></item>' +
				'<item><Title><![CDATA[t2]]></Title></item></Articles></xml>',
		);
	});
});

/** findPassiveTrigger 的显示文案与默认响应方式。 */
const PASSIVE_OPTIONS = {
	triggerName: 'Wechat WeCom Trigger',
	platformName: '企业微信',
	defaultResponseMode: () => 'immediate',
};

/** 构造指定响应方式与版本的上游 Trigger。 */
const passiveParent = (
	parameters: NodeTypeAndVersion['parameters'],
	typeVersion = 1,
): NodeTypeAndVersion => ({
	name: '回调',
	type: `n8n-nodes-wechat.${TYPE}`,
	typeVersion,
	disabled: false,
	parameters,
});

/** 执行函数并返回抛出的 NodeOperationError。 */
const catchThrown = (fn: () => unknown) => {
	try {
		fn();
	} catch (error) {
		return error as NodeOperationError;
	}
	throw new Error('未抛出错误');
};

describe('被动回复：查找响应方式为被动回复的上游 Trigger（findPassiveTrigger）', () => {
	it('响应方式为被动回复时返回该 Trigger', () => {
		const trigger = passiveParent({ responseMode: 'passive' });
		const { ctx } = createFakeContext({ parentNodes: [trigger] });
		expect(findPassiveTrigger(ctx, TYPE, 0, PASSIVE_OPTIONS)).toBe(trigger);
	});

	it('响应方式为表达式时按当前 item 求值', () => {
		const trigger = passiveParent({ responseMode: '={{ $vars.mode }}' });
		const { ctx, evaluateExpression } = createFakeContext({
			parentNodes: [trigger],
			expressionValues: { '{{ $vars.mode }}': 'passive' },
		});
		expect(findPassiveTrigger(ctx, TYPE, 3, PASSIVE_OPTIONS)).toBe(trigger);
		expect(evaluateExpression).toHaveBeenCalledWith('{{ $vars.mode }}', 3);
	});

	it('响应方式为空时取 defaultResponseMode 按 Trigger 给出的默认值', () => {
		const defaultResponseMode = jest.fn(({ typeVersion }: UpstreamTrigger) =>
			typeVersion < 2 ? 'passive' : 'immediate',
		);
		const v1 = passiveParent({ token: 't' }, 1);
		const { ctx } = createFakeContext({ parentNodes: [v1] });
		expect(findPassiveTrigger(ctx, TYPE, 0, { ...PASSIVE_OPTIONS, defaultResponseMode })).toBe(v1);
		expect(defaultResponseMode).toHaveBeenCalledWith(v1);

		const v2 = createFakeContext({ parentNodes: [passiveParent({ token: 't' }, 2)] });
		const error = catchThrown(() =>
			findPassiveTrigger(v2.ctx, TYPE, 0, { ...PASSIVE_OPTIONS, defaultResponseMode }),
		);
		expect(error.message).toBe('请把 回调 的「响应方式」设为「被动回复」');
	});

	it('响应方式为立即返回时报错，说明中带平台名称与 itemIndex', () => {
		const { ctx } = createFakeContext({
			parentNodes: [passiveParent({ responseMode: 'immediate' })],
		});
		const error = catchThrown(() => findPassiveTrigger(ctx, TYPE, 2, PASSIVE_OPTIONS));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('请把 回调 的「响应方式」设为「被动回复」');
		expect(error.description).toBe(
			'响应方式为「立即返回」时，Trigger 已经应答了企业微信，无法再发送被动回复',
		);
		expect(error.context.itemIndex).toBe(2);
	});

	it('找不到上游 Trigger 时沿用 findUniqueUpstreamTrigger 的报错', () => {
		const { ctx } = createFakeContext({ parentNodes: [] });
		const error = catchThrown(() => findPassiveTrigger(ctx, TYPE, 0, PASSIVE_OPTIONS));
		expect(error.message).toBe('该操作需要由 Wechat WeCom Trigger 触发');
	});
});

describe('被动回复：非第一个 item 的输出（notRespondedResult）', () => {
	it('输出未应答标记与原因，每次返回新对象', () => {
		const first = notRespondedResult();
		expect(first).toEqual({
			success: false,
			responded: false,
			reason: '被动回复只为第一个 item 应答，本 item 未发送',
		});
		expect(notRespondedResult()).not.toBe(first);
	});
});

describe('被动回复：按操作取回复构造函数（getReplyBuilder）', () => {
	it('有对应函数时返回该函数', () => {
		const { ctx } = createFakeContext();
		const build = jest.fn();
		expect(getReplyBuilder(ctx, { respondText: build }, 'respondText', 0)).toBe(build);
	});

	it('没有对应函数时报错并带 itemIndex', () => {
		const { ctx } = createFakeContext();
		const error = catchThrown(() => getReplyBuilder(ctx, {}, 'respondUnknown', 1));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('不支持的被动回复类型：respondUnknown');
		expect(error.context.itemIndex).toBe(1);
	});
});

describe('被动回复：校验接收方与发送方（assertReplyParties）', () => {
	it('两者都已填写时不报错', () => {
		const { ctx } = createFakeContext();
		expect(() => assertReplyParties(ctx, 'to', 'from', 0)).not.toThrow();
	});

	it.each([
		['', 'from'],
		['to', ''],
	])('ToUserName=%j、FromUserName=%j 时报错并带 itemIndex', (to, from) => {
		const { ctx } = createFakeContext();
		const error = catchThrown(() => assertReplyParties(ctx, to, from, 0));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「接收方(ToUserName)」与「发送方(FromUserName)」不能为空');
		expect(error.context.itemIndex).toBe(0);
	});
});

describe('被动回复：校验上游 Trigger 的 EncodingAESKey（assertTriggerAesKey）', () => {
	const trigger = passiveParent({}) as UpstreamTrigger;

	it('43 个字符的密钥不报错', () => {
		const { ctx } = createFakeContext();
		expect(() => assertTriggerAesKey(ctx, trigger, 'a'.repeat(43), 0, '说明')).not.toThrow();
	});

	it('密钥不合规时报错，信息带 Trigger 名，说明取调用方传入的文案', () => {
		const { ctx } = createFakeContext();
		const error = catchThrown(() => assertTriggerAesKey(ctx, trigger, 'short', 1, '请重新填写'));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message.startsWith('上游 Trigger 回调 的')).toBe(true);
		expect(error.description).toBe('请重新填写');
		expect(error.context.itemIndex).toBe(1);
	});
});

describe('被动回复：应答回调（sendPassiveReply）', () => {
	it('以 XML 应答并输出带成功标记的回复内容', () => {
		const { ctx, sendResponse } = createFakeContext();
		const reply: IDataObject = { ToUserName: 'to', MsgType: 'text' };
		expect(sendPassiveReply(ctx, reply, '<xml/>')).toEqual({
			ToUserName: 'to',
			MsgType: 'text',
			success: true,
			responded: true,
		});
		expect(sendResponse).toHaveBeenCalledWith({
			headers: { 'Content-Type': 'application/xml' },
			statusCode: 200,
			body: '<xml/>',
		});
	});
});
