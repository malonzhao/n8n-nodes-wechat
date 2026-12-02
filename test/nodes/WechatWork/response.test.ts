import {
	IDataObject,
	INodeExecutionData,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';
import { xml2js } from 'xml-js';
import { WechatWork } from '../../../nodes/WechatWork/WechatWork.node';
import { cdata } from '../../../nodes/WechatWork/actions/response';
import { createFakeContext } from '../../helpers/fakeExecuteFunctions';
import { AES_KEY, wecomDecrypt, wecomSign } from '../../helpers/wecomCrypto';

const node = new WechatWork();
const TOKEN = 'QDG6eK';
const CORP_ID = 'ww123';

const triggerNode = (parameters: IDataObject, type = 'n8n-nodes-wechat.wechatWorkTrigger') =>
	({
		name: '我的回调',
		type,
		typeVersion: 1,
		disabled: false,
		parameters: { token: TOKEN, aesKey: AES_KEY, ...parameters },
	}) as NodeTypeAndVersion;

const passiveTrigger = triggerNode({ responseMode: 'passive' });

const run = (
	operation: string,
	parameters: IDataObject,
	options: {
		parentNodes?: NodeTypeAndVersion[];
		items?: INodeExecutionData[];
		continueOnFail?: boolean;
		expressionValues?: Record<string, unknown>;
	} = {},
) => {
	const fake = createFakeContext({
		parameters: {
			resource: 'response',
			operation,
			toUserName: 'zhangsan',
			fromUserName: CORP_ID,
			...parameters,
		},
		parentNodes: options.parentNodes ?? [passiveTrigger],
		items: options.items,
		continueOnFail: options.continueOnFail,
		expressionValues: options.expressionValues,
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

/** 解析 sendResponse 的加密 XML，校验签名后解密为明文对象。 */
const decryptResponse = (sendResponse: jest.Mock) => {
	expect(sendResponse).toHaveBeenCalledTimes(1);
	const [{ body, statusCode, headers }] = sendResponse.mock.calls[0];
	expect(statusCode).toBe(200);
	expect(headers).toEqual({ 'Content-Type': 'application/xml' });
	const outer = (xml2js(body, { compact: true }) as any).xml;
	const encrypt = outer.Encrypt._cdata;
	const timestamp = outer.TimeStamp._text;
	const nonce = outer.Nonce._cdata;
	expect(outer.MsgSignature._cdata).toBe(
		wecomSign(TOKEN, String(timestamp), String(nonce), encrypt),
	);
	const { message, receiveId } = wecomDecrypt(encrypt);
	return { plaintext: message, receiveId, xml: (xml2js(message, { compact: true }) as any).xml };
};

describe('被动回复', () => {
	it('回复文本：加密 XML 解密后 MsgType 与内容正确，receiveid 为 FromUserName，输出含成功标识', async () => {
		const { execute, sendResponse } = run('respondText', { replyContent: '已收到 <b>&' });
		const [output] = await execute();
		const { xml, receiveId } = decryptResponse(sendResponse);
		expect(receiveId).toBe(CORP_ID);
		expect(xml.ToUserName._cdata).toBe('zhangsan');
		expect(xml.FromUserName._cdata).toBe(CORP_ID);
		expect(xml.MsgType._cdata).toBe('text');
		expect(xml.Content._cdata).toBe('已收到 <b>&');
		expect(Number(xml.CreateTime._text)).toBeGreaterThan(0);
		expect(output).toHaveLength(1);
		expect(output[0].json).toMatchObject({
			ToUserName: 'zhangsan',
			FromUserName: CORP_ID,
			MsgType: 'text',
			Content: '已收到 <b>&',
			success: true,
			responded: true,
		});
	});

	it('文本中包含 ]]> 时解密后内容不变', async () => {
		const { execute, sendResponse } = run('respondText', { replyContent: 'a]]>b]]>c' });
		await execute();
		const { xml } = decryptResponse(sendResponse);
		expect(xml.Content._cdata).toBeUndefined();
		expect(xml.Content._text).toBe('a]]>b]]>c');
		expect(cdata('plain')).toEqual({ _cdata: 'plain' });
	});

	it.each([
		['respondImage', 'image', 'Image'],
		['respondVoice', 'voice', 'Voice'],
	])('%s：MsgType 为 %s，MediaId 位于 %s 下', async (operation, msgType, field) => {
		const { execute, sendResponse } = run(operation, { mediaId: 'MEDIA_1' });
		await execute();
		const { xml } = decryptResponse(sendResponse);
		expect(xml.MsgType._cdata).toBe(msgType);
		expect(xml[field].MediaId._cdata).toBe('MEDIA_1');
	});

	it('回复视频：Video 下包含 MediaId、Title、Description', async () => {
		const { execute, sendResponse } = run('respondVideo', {
			mediaId: 'MEDIA_V',
			videoTitle: '标题',
			videoDescription: '描述',
		});
		await execute();
		const { xml } = decryptResponse(sendResponse);
		expect(xml.MsgType._cdata).toBe('video');
		expect(xml.Video).toEqual({
			MediaId: { _cdata: 'MEDIA_V' },
			Title: { _cdata: '标题' },
			Description: { _cdata: '描述' },
		});
	});

	it('回复图文：两篇文章时 ArticleCount 为 2，Articles 依次包含两篇文章', async () => {
		const { execute, sendResponse } = run('respondNews', {
			newsArticles: {
				article: [
					{ title: '第一篇', description: '描述一', picUrl: 'https://a/1.png', url: 'https://a/1' },
					{ title: '第二篇', url: 'https://a/2' },
				],
			},
		});
		const [output] = await execute();
		const { xml } = decryptResponse(sendResponse);
		expect(xml.MsgType._cdata).toBe('news');
		expect(xml.ArticleCount._text).toBe('2');
		expect(xml.Articles.item.map((item: any) => [item.Title._cdata, item.Url._cdata])).toEqual([
			['第一篇', 'https://a/1'],
			['第二篇', 'https://a/2'],
		]);
		expect(xml.Articles.item[0].PicUrl._cdata).toBe('https://a/1.png');
		expect(output[0].json.ArticleCount).toBe(2);
	});

	it('回复图文：文章数量为 0 时报错且不应答', async () => {
		const { execute, sendResponse } = run('respondNews', { newsArticles: {} });
		await expect(execute()).rejects.toThrow(
			'「文章列表(Articles)」需要 1 到 8 篇文章，当前为 0 篇',
		);
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('没有上游 Trigger：报错说明需要由 Wechat Work Trigger 触发', async () => {
		const other = {
			name: 'Wechat Work Trigger',
			type: 'n8n-nodes-base.webhook',
			typeVersion: 1,
			disabled: false,
			parameters: {},
		} as NodeTypeAndVersion;
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [other] },
		);
		await expect(execute()).rejects.toThrow('该操作需要由 Wechat Work Trigger 触发');
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it.each([
		['响应方式为 immediate', { responseMode: 'immediate' }],
		['未设置响应方式（默认立即返回）', {}],
	])('Trigger 为立即返回（%s）：报错提示把响应方式设为被动回复', async (_, parameters) => {
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [triggerNode(parameters)] },
		);
		await expect(execute()).rejects.toThrow('请把 我的回调 的「响应方式」设为「被动回复」');
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('按节点类型而不是显示名查找 Trigger：未带包名前缀的类型同样匹配', async () => {
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [triggerNode({ responseMode: 'passive' }, 'wechatWorkTrigger')] },
		);
		await execute();
		expect(sendResponse).toHaveBeenCalledTimes(1);
	});

	it('多个输入：3 个 item 只调用一次 sendResponse，其余 item 输出未发送标记', async () => {
		const items = [{ json: {} }, { json: {} }, { json: {} }];
		const { execute, sendResponse } = run('respondText', { replyContent: '已收到' }, { items });
		const [output] = await execute();
		expect(sendResponse).toHaveBeenCalledTimes(1);
		expect(output).toHaveLength(3);
		expect(output[0].json).toMatchObject({ success: true, responded: true, Content: '已收到' });
		for (const index of [1, 2]) {
			expect(output[index]).toEqual({
				json: {
					success: false,
					responded: false,
					reason: '被动回复只为第一个 item 应答，本 item 未发送',
				},
				pairedItem: { item: index },
			});
		}
	});

	it('上游 Trigger 的 EncodingAESKey 无效时报错且不应答', async () => {
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [triggerNode({ responseMode: 'passive', aesKey: 'short' })] },
		);
		await expect(execute()).rejects.toThrow(
			'上游 Trigger 我的回调 的「消息加解密密钥(EncodingAESKey)」无效',
		);
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('上游有多个 Wechat Work Trigger 时报错，说明无法确定密钥并提示拆分分支', async () => {
		const second = { ...triggerNode({ responseMode: 'passive' }), name: '另一个回调' };
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [passiveTrigger, second] },
		);
		const error = await execute().catch((e) => e);
		expect(error.message).toContain('上游有多个 Wechat Work Trigger');
		expect(error.message).toContain('我的回调');
		expect(error.message).toContain('另一个回调');
		expect(error.description).toContain('无法确定使用哪个 Trigger');
		expect(error.description).toContain('分支');
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('找到 Trigger 但读不到其参数时单独报错，不提示修改响应方式', async () => {
		const noParameters = { ...passiveTrigger, parameters: undefined } as NodeTypeAndVersion;
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{ parentNodes: [noParameters] },
		);
		const error = await execute().catch((e) => e);
		expect(error.message).toContain('无法读取上游 Trigger 我的回调 的参数');
		expect(error.description).toContain('当前 n8n 版本无法读取上游 Trigger 的参数');
		expect(error.message).not.toContain('响应方式');
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('上游 Trigger 的 Token 与 EncodingAESKey 为表达式时先求值再加密', async () => {
		const trigger = triggerNode({
			responseMode: 'passive',
			token: '={{$env.WECOM_TOKEN}}',
			aesKey: '={{$env.WECOM_AES_KEY}}',
		});
		const { execute, sendResponse, evaluateExpression } = run(
			'respondText',
			{ replyContent: '已收到' },
			{
				parentNodes: [trigger],
				expressionValues: {
					'{{$env.WECOM_TOKEN}}': TOKEN,
					'{{$env.WECOM_AES_KEY}}': AES_KEY,
				},
			},
		);
		await execute();
		expect(evaluateExpression).toHaveBeenCalledWith('{{$env.WECOM_TOKEN}}', 0);
		expect(evaluateExpression).toHaveBeenCalledWith('{{$env.WECOM_AES_KEY}}', 0);
		const { xml } = decryptResponse(sendResponse);
		expect(xml.Content._cdata).toBe('已收到');
	});

	it('上游 Trigger 的响应方式为表达式且求值为被动回复时照常应答', async () => {
		const { execute, sendResponse, evaluateExpression } = run(
			'respondText',
			{ replyContent: '已收到' },
			{
				parentNodes: [triggerNode({ responseMode: '={{ $vars.replyMode }}' })],
				expressionValues: { '{{ $vars.replyMode }}': 'passive' },
			},
		);
		const [output] = await execute();
		expect(evaluateExpression).toHaveBeenCalledWith('{{ $vars.replyMode }}', 0);
		const { xml } = decryptResponse(sendResponse);
		expect(xml.Content._cdata).toBe('已收到');
		expect(output[0].json).toMatchObject({ success: true, responded: true });
	});

	it.each([
		['立即返回', 'immediate'],
		['空串', ''],
	])('上游 Trigger 的响应方式为表达式且求值为%s时报错提示设为被动回复', async (_, evaluated) => {
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{
				parentNodes: [triggerNode({ responseMode: '={{ $vars.replyMode }}' })],
				expressionValues: { '{{ $vars.replyMode }}': evaluated },
			},
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('请把 我的回调 的「响应方式」设为「被动回复」');
		expect(error.context.itemIndex).toBe(0);
		expect(sendResponse).not.toHaveBeenCalled();
	});

	it('上游 Trigger 的 EncodingAESKey 求值后无效时报错指出 Trigger 名称并给出排查提示', async () => {
		const { execute, sendResponse } = run(
			'respondText',
			{ replyContent: 'x' },
			{
				parentNodes: [triggerNode({ responseMode: 'passive', aesKey: '={{ $vars.wecomAesKey }}' })],
				expressionValues: { '{{ $vars.wecomAesKey }}': 'short' },
			},
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('我的回调');
		expect(error.message).toContain('「消息加解密密钥(EncodingAESKey)」无效');
		expect(error.description).toContain('「消息加解密密钥(EncodingAESKey)」');
		expect(error.description).toContain('企业微信');
		expect(error.context.itemIndex).toBe(0);
		expect(sendResponse).not.toHaveBeenCalled();
	});
});
