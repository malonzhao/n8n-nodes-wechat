import { IDataObject, INodeExecutionData, NodeTypeAndVersion } from 'n8n-workflow';
import { xml2js } from 'xml-js';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import * as respondImage from '../../../nodes/WechatOfficialAccount/actions/response/respondImage.operation';
import * as respondMusic from '../../../nodes/WechatOfficialAccount/actions/response/respondMusic.operation';
import * as respondNews from '../../../nodes/WechatOfficialAccount/actions/response/respondNews.operation';
import * as respondText from '../../../nodes/WechatOfficialAccount/actions/response/respondText.operation';
import * as respondVideo from '../../../nodes/WechatOfficialAccount/actions/response/respondVideo.operation';
import * as respondVoice from '../../../nodes/WechatOfficialAccount/actions/response/respondVoice.operation';
import { buildReplyXml } from '../../../utils/PassiveReply';
import { createFakeContext } from '../../helpers/fakeExecuteFunctions';
import { AES_KEY, wechatWeComDecrypt, wechatWeComSign } from '../../helpers/wechatWeComCrypto';

const TOKEN = 'tk123';
const APP_ID = 'wx1';
const NOW = 1700000000;

/** 公众号节点 v2 的凭证。 */
const credentials = {
	wechatOfficialAccountApi: {
		baseURL: 'https://api.weixin.qq.com',
		appid: APP_ID,
		secret: 's1',
		sessionToken: 'T',
		expiresAt: Date.now() + 3600 * 1000,
	},
};

/** 构造上游 Wechat OfficialAccount Trigger 节点。 */
const triggerNode = (
	parameters: IDataObject,
	{ name = 'Wechat OfficialAccount Trigger', typeVersion = 2 } = {},
) =>
	({
		name,
		type: 'n8n-nodes-wechat.wechatOfficialAccountTrigger',
		typeVersion,
		disabled: false,
		parameters: { token: TOKEN, aesKey: AES_KEY, encryptType: 'plaintext', ...parameters },
	}) as NodeTypeAndVersion;

/** 响应方式为被动回复的 v2 明文 Trigger。 */
const passiveTrigger = triggerNode({ responseMode: 'passive' });

/** 构造公众号节点的伪造上下文与执行函数。 */
const run = (
	operation: string,
	parameters: IDataObject,
	options: {
		typeVersion?: number;
		parentNodes?: NodeTypeAndVersion[];
		items?: INodeExecutionData[];
		expressionValues?: Record<string, unknown>;
	} = {},
) => {
	const fake = createFakeContext({
		typeVersion: options.typeVersion ?? 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials,
		parameters: {
			resource: 'response',
			operation,
			ToUserName: 'oUser1',
			FromUserName: 'gh_abc',
			...parameters,
		},
		parentNodes: options.parentNodes ?? [passiveTrigger],
		items: options.items,
		expressionValues: options.expressionValues,
	});
	return { ...fake, execute: () => new WechatOfficialAccount().execute.call(fake.ctx) };
};

/** 构造只用于调用 build 的伪造上下文。 */
const buildContext = (parameters: IDataObject) => createFakeContext({ parameters }).ctx;

/** 执行并断言抛出指定消息与 itemIndex 的错误，且没有应答。 */
const expectRejection = async (
	fake: ReturnType<typeof run>,
	message: string | RegExp,
	itemIndex = 0,
) => {
	const error = await fake.execute().then(
		() => undefined,
		(e: unknown) => e as { message: string; context: IDataObject },
	);
	expect(error).toBeDefined();
	expect(error!.message).toMatch(message);
	expect(error!.context.itemIndex).toBe(itemIndex);
	expect(fake.sendResponse).not.toHaveBeenCalled();
	return error!;
};

/** 读取唯一一次应答的 body。 */
const responseBody = (sendResponse: jest.Mock): string => {
	expect(sendResponse).toHaveBeenCalledTimes(1);
	const [{ body, statusCode, headers }] = sendResponse.mock.calls[0];
	expect(statusCode).toBe(200);
	expect(headers).toEqual({ 'Content-Type': 'application/xml' });
	return body as string;
};

/** 把 XML 解析为 xml-js compact 结构中的 xml 根节点。 */
const parseXml = (xml: string) => (xml2js(xml, { compact: true }) as any).xml;

/** 合并 xml-js 解析出的 CDATA 片段。 */
const cdataText = (node: { _cdata: string | string[] }) =>
	Array.isArray(node._cdata) ? node._cdata.join('') : node._cdata;

/** 校验加密应答的签名并解密，返回明文与 receiveId。 */
const decryptResponse = (sendResponse: jest.Mock) => {
	const outer = parseXml(responseBody(sendResponse));
	const encrypt = outer.Encrypt._cdata;
	const timestamp = String(outer.TimeStamp._text);
	const nonce = String(outer.Nonce._cdata);
	expect(outer.MsgSignature._cdata).toBe(wechatWeComSign(TOKEN, timestamp, nonce, encrypt));
	return wechatWeComDecrypt(encrypt);
};

describe('公众号被动回复：build', () => {
	it('回复文本消息：返回 text 与内容，内容为空时被剔除', () => {
		expect(respondText.build(buildContext({ Content: '已收到' }), 0)).toEqual({
			MsgType: 'text',
			Content: '已收到',
		});
		expect(respondText.build(buildContext({ Content: '' }), 0)).toEqual({ MsgType: 'text' });
	});

	it('回复图片消息：MediaId 放在 Image 中，为空时整个 Image 被剔除', () => {
		expect(respondImage.build(buildContext({ MediaId: 'm1' }), 0)).toEqual({
			MsgType: 'image',
			Image: { MediaId: 'm1' },
		});
		expect(respondImage.build(buildContext({ MediaId: '' }), 0)).toEqual({ MsgType: 'image' });
	});

	it('回复语音消息：MediaId 放在 Voice 中', () => {
		expect(respondVoice.build(buildContext({ MediaId: 'm2' }), 0)).toEqual({
			MsgType: 'voice',
			Voice: { MediaId: 'm2' },
		});
	});

	it('回复视频消息：剔除空的标题与描述', () => {
		expect(
			respondVideo.build(buildContext({ MediaId: 'm3', Title: '视频', Description: '' }), 0),
		).toEqual({ MsgType: 'video', Video: { MediaId: 'm3', Title: '视频' } });
	});

	it('回复音乐消息：字段放在 Music 中，剔除空字段', () => {
		expect(
			respondMusic.build(
				buildContext({
					Title: '歌',
					Description: '',
					MusicUrl: 'https://m/1.mp3',
					HQMusicUrl: '',
					ThumbMediaId: 't1',
				}),
				0,
			),
		).toEqual({
			MsgType: 'music',
			Music: { Title: '歌', MusicUrl: 'https://m/1.mp3', ThumbMediaId: 't1' },
		});
	});

	it('回复图文消息：两篇文章时 ArticleCount 为 2，剔除文章中的空字段', () => {
		expect(
			respondNews.build(
				buildContext({
					Articles: {
						item: [
							{ Title: '一', Description: '', PicUrl: 'https://p/1.png', Url: 'https://u/1' },
							{ Title: '二', Description: '描述二', PicUrl: '', Url: '' },
						],
					},
				}),
				0,
			),
		).toEqual({
			MsgType: 'news',
			ArticleCount: 2,
			Articles: {
				item: [
					{ Title: '一', PicUrl: 'https://p/1.png', Url: 'https://u/1' },
					{ Title: '二', Description: '描述二' },
				],
			},
		});
	});

	it('回复图文消息：丢弃剔除后为空的文章，ArticleCount 取剩余数量', () => {
		expect(
			respondNews.build(
				buildContext({
					Articles: {
						item: [
							{ Title: '', Description: '', PicUrl: '', Url: '' },
							{ Title: '保留', Description: '', PicUrl: '', Url: '' },
						],
					},
				}),
				0,
			),
		).toEqual({ MsgType: 'news', ArticleCount: 1, Articles: { item: [{ Title: '保留' }] } });
	});

	it('回复图文消息：Articles 缺失或结构不符时按空列表处理', () => {
		const expected = { MsgType: 'news', ArticleCount: 0 };
		expect(respondNews.build(buildContext({}), 0)).toEqual(expected);
		expect(
			respondNews.build(buildContext({ Articles: [{ Title: 'x', Description: '' }] }), 0),
		).toEqual(expected);
	});

	it('不读取只供 v1 使用的隐藏参数', () => {
		const ctx = buildContext({ Content: '你好', CreateTime: 1, MsgType: 'TEXT', ArticleCount: 9 });
		expect(respondText.build(ctx, 0)).toEqual({ MsgType: 'text', Content: '你好' });
		expect(respondNews.build(ctx, 0)).toEqual({ MsgType: 'news', ArticleCount: 0 });
	});
});

describe('公众号 v2 被动回复：前置条件', () => {
	it('Trigger 改名为「公众号消息」后仍能找到并应答', async () => {
		const fake = run(
			'respondText',
			{ Content: '已收到' },
			{ parentNodes: [triggerNode({ responseMode: 'passive' }, { name: '公众号消息' })] },
		);
		const [output] = await fake.execute();
		expect(responseBody(fake.sendResponse)).toContain('<Content><![CDATA[已收到]]></Content>');
		expect(output[0].json).toMatchObject({ success: true, responded: true });
	});

	it('没有上游 Trigger 时报错', async () => {
		await expectRejection(
			run('respondText', { Content: 'x' }, { parentNodes: [] }),
			'该操作需要由 Wechat OfficialAccount Trigger 触发',
		);
	});

	it('有两个上游 Trigger 时报错并列出两个名称', async () => {
		const error = await expectRejection(
			run(
				'respondText',
				{ Content: 'x' },
				{
					parentNodes: [
						triggerNode({ responseMode: 'passive' }, { name: '甲' }),
						triggerNode({ responseMode: 'passive' }, { name: '乙' }),
					],
				},
			),
			'上游有多个 Wechat OfficialAccount Trigger：甲、乙',
		);
		expect((error as unknown as { description: string }).description).toContain(
			'拆到各个 Trigger 各自的分支中',
		);
	});

	it('v2 Trigger 显式为立即返回时报错', async () => {
		const error = await expectRejection(
			run(
				'respondText',
				{ Content: 'x' },
				{ parentNodes: [triggerNode({ responseMode: 'immediate' })] },
			),
			'请把 Wechat OfficialAccount Trigger 的「响应方式」设为「被动回复」',
		);
		expect((error as unknown as { description: string }).description).toContain('立即返回');
	});

	it('v2 Trigger 缺省响应方式时视为立即返回并报错', async () => {
		await expectRejection(
			run('respondText', { Content: 'x' }, { parentNodes: [triggerNode({})] }),
			'「响应方式」设为「被动回复」',
		);
	});

	it('上游为 v1 Trigger（无响应方式）时按被动回复正常应答', async () => {
		const fake = run(
			'respondText',
			{ Content: '你好' },
			{ parentNodes: [triggerNode({}, { typeVersion: 1 })] },
		);
		const [output] = await fake.execute();
		expect(responseBody(fake.sendResponse)).toContain('<Content><![CDATA[你好]]></Content>');
		expect(output[0].json).toMatchObject({ success: true, responded: true });
	});

	it('Trigger 参数为表达式时先求值再使用', async () => {
		const fake = run(
			'respondText',
			{ Content: '你好' },
			{
				parentNodes: [
					triggerNode({
						token: '={{ $vars.tk }}',
						aesKey: '={{ $vars.key }}',
						encryptType: '={{ $vars.mode }}',
						responseMode: '={{ $vars.reply }}',
					}),
				],
				expressionValues: {
					'{{ $vars.tk }}': TOKEN,
					'{{ $vars.key }}': AES_KEY,
					'{{ $vars.mode }}': 'ciphertext',
					'{{ $vars.reply }}': 'passive',
				},
			},
		);
		await fake.execute();
		const { message, receiveId } = decryptResponse(fake.sendResponse);
		expect(receiveId).toBe(APP_ID);
		expect(cdataText(parseXml(message).Content)).toBe('你好');
	});

	it('第二个 item 上 Trigger 配置错误时报错带 itemIndex 1', async () => {
		const fake = run(
			'respondText',
			{ Content: 'x' },
			{
				parentNodes: [passiveTrigger],
				items: [{ json: {} }, { json: {} }],
			},
		);
		fake.getParentNodes.mockImplementationOnce(() => [passiveTrigger]).mockImplementation(() => []);
		const error = await fake.execute().catch((e: { context: IDataObject }) => e);
		expect((error as { context: IDataObject }).context.itemIndex).toBe(1);
		expect(fake.sendResponse).toHaveBeenCalledTimes(1);
	});

	it('安全模式下 Trigger 的 EncodingAESKey 非法时报错', async () => {
		const error = await expectRejection(
			run(
				'respondText',
				{ Content: 'x' },
				{
					parentNodes: [
						triggerNode({ responseMode: 'passive', encryptType: 'ciphertext', aesKey: 'short' }),
					],
				},
			),
			'上游 Trigger Wechat OfficialAccount Trigger 的「消息加解密密钥(EncodingAESKey)」无效',
		);
		expect((error as unknown as { description: string }).description).toContain(
			'消息加解密密钥(EncodingAESKey)',
		);
	});

	it('接收方(ToUserName)为空时报错', async () => {
		await expectRejection(
			run('respondText', { Content: 'x', ToUserName: '' }),
			'「接收方(ToUserName)」与「发送方(FromUserName)」不能为空',
		);
	});
});

describe('公众号 v2 被动回复：应答', () => {
	beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW * 1000));
	afterEach(() => jest.restoreAllMocks());

	it('3 个 item 只应答一次，输出 3 个 item 且后两个标明未发送', async () => {
		const fake = run(
			'respondText',
			{ Content: '你好' },
			{ items: [{ json: { n: 1 } }, { json: { n: 2 } }, { json: { n: 3 } }] },
		);
		const [output] = await fake.execute();
		expect(fake.sendResponse).toHaveBeenCalledTimes(1);
		expect(output).toHaveLength(3);
		expect(output.map(({ pairedItem }) => pairedItem)).toEqual([
			{ item: 0 },
			{ item: 1 },
			{ item: 2 },
		]);
		expect(output[0].json).toMatchObject({ success: true, responded: true });
		for (const { json } of output.slice(1)) {
			expect(json).toEqual({
				success: false,
				responded: false,
				reason: '被动回复只为第一个 item 应答，本 item 未发送',
			});
		}
	});

	it('明文模式以明文 XML 应答，输出含回复内容与成功标识', async () => {
		const fake = run('respondText', { Content: '已收到' });
		const [output] = await fake.execute();
		const reply = {
			ToUserName: 'oUser1',
			FromUserName: 'gh_abc',
			CreateTime: NOW,
			MsgType: 'text',
			Content: '已收到',
		};
		expect(responseBody(fake.sendResponse)).toBe(buildReplyXml(reply));
		expect(output).toEqual([
			{ json: { ...reply, success: true, responded: true }, pairedItem: { item: 0 } },
		]);
	});

	it.each(['ciphertext', 'compatible'])(
		'%s 模式应答加密 XML，解密后与明文一致且 receiveId 为凭证 AppID',
		async (encryptType) => {
			const fake = run(
				'respondText',
				{ Content: '已收到' },
				{ parentNodes: [triggerNode({ responseMode: 'passive', encryptType })] },
			);
			const [output] = await fake.execute();
			const outer = parseXml(fake.sendResponse.mock.calls[0][0].body);
			expect(Object.keys(outer).sort()).toEqual(['Encrypt', 'MsgSignature', 'Nonce', 'TimeStamp']);
			const { message, receiveId } = decryptResponse(fake.sendResponse);
			expect(receiveId).toBe(APP_ID);
			expect(message).toBe(
				buildReplyXml({
					ToUserName: 'oUser1',
					FromUserName: 'gh_abc',
					CreateTime: NOW,
					MsgType: 'text',
					Content: '已收到',
				}),
			);
			expect(output[0].json).toMatchObject({ Content: '已收到', success: true, responded: true });
		},
	);

	it('内容含 ]]> 时 Content 不使用 CDATA，解析后的两行文本与填写的一致', async () => {
		const content = 'a < b ]]> c & d\n第二行 ]]> e';
		const fake = run('respondText', { Content: content });
		await fake.execute();
		const body = responseBody(fake.sendResponse);
		expect(body).toContain('<Content>a &lt; b ]]&gt; c &amp; d\n第二行 ]]&gt; e</Content>');
		const xml = parseXml(body);
		expect(xml.Content._cdata).toBeUndefined();
		expect(xml.Content._text).toBe(content);
	});

	it('安全模式下内容含 ]]> 时解密后的 Content 不使用 CDATA，文本与填写的一致', async () => {
		const content = '前]]>中]]>后\n第二行';
		const fake = run(
			'respondText',
			{ Content: content },
			{ parentNodes: [triggerNode({ responseMode: 'passive', encryptType: 'ciphertext' })] },
		);
		await fake.execute();
		const { message } = decryptResponse(fake.sendResponse);
		const xml = parseXml(message);
		expect(xml.Content._cdata).toBeUndefined();
		expect(xml.Content._text).toBe(content);
	});

	it('内容为 a < b & c > d 时 CDATA 内原样写入，不做实体转义', async () => {
		const fake = run('respondText', { Content: 'a < b & c > d' });
		await fake.execute();
		const body = responseBody(fake.sendResponse);
		expect(body).toContain('<Content><![CDATA[a < b & c > d]]></Content>');
		expect(body).not.toMatch(/&lt;|&amp;|&gt;/);
	});

	it('图文两篇文章时 ArticleCount 为 2，Articles 依次包含两篇', async () => {
		const fake = run('respondNews', {
			Articles: {
				item: [
					{ Title: '一', Description: '', PicUrl: 'https://p/1.png', Url: 'https://u/1' },
					{ Title: '二', Description: '描述二', PicUrl: '', Url: 'https://u/2' },
				],
			},
		});
		await fake.execute();
		const xml = parseXml(responseBody(fake.sendResponse));
		expect(xml.MsgType._cdata).toBe('news');
		expect(xml.ArticleCount._text).toBe('2');
		const items = xml.Articles.item;
		expect(items).toHaveLength(2);
		expect(items[0].Title._cdata).toBe('一');
		expect(items[0].Url._cdata).toBe('https://u/1');
		expect(items[1].Title._cdata).toBe('二');
		expect(items[1].Description._cdata).toBe('描述二');
	});

	it('音乐回复应答中包含 <Music> 元素', async () => {
		const fake = run('respondMusic', {
			Title: '歌',
			Description: '',
			MusicUrl: 'https://m/1.mp3',
			HQMusicUrl: '',
			ThumbMediaId: 't1',
		});
		await fake.execute();
		const body = responseBody(fake.sendResponse);
		expect(body).toContain('<Music><Title><![CDATA[歌]]></Title>');
		expect(body).not.toContain('<Video>');
	});
});

describe('公众号 v1 被动回复：音乐', () => {
	it('应答中包含 <Music> 元素，不再出现 <Video>', async () => {
		const fake = run(
			'respondMusic',
			{
				CreateTime: NOW,
				MsgType: 'music',
				Title: '歌',
				Description: '描述',
				MusicUrl: 'https://m/1.mp3',
				HQMusicUrl: 'https://m/1hq.mp3',
				ThumbMediaId: 't1',
			},
			{
				typeVersion: 1,
				parentNodes: [triggerNode({ encryptType: 'plaintext' }, { typeVersion: 1 })],
			},
		);
		await fake.execute();
		const body = responseBody(fake.sendResponse);
		expect(body).toContain('<Music>');
		expect(body).not.toContain('<Video>');
		expect(parseXml(body).Music.MusicUrl._cdata).toBe('https://m/1.mp3');
	});
});
