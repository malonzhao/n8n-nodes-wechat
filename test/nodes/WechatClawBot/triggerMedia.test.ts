import { createHash } from 'crypto';
import {
	IDataObject,
	IHttpRequestOptions,
	INodeExecutionData,
	NodeOperationError,
	WorkflowExecuteMode,
} from 'n8n-workflow';
import {
	DOWNLOAD_STALL_TIMEOUT_MS,
	DOWNLOAD_TOTAL_TIMEOUT_MS,
} from '../../../nodes/WechatClawBot/Media';
import {
	resetTokenPauses,
	WechatClawBotTrigger,
} from '../../../nodes/WechatClawBot/WechatClawBotTrigger.node';
import {
	aesEcbEncrypt,
	cdnMedia,
	CdnScript,
	createCdnHttpMock,
	fileItem,
	hexKeyBase64,
	imageItem,
	MEDIA_KEY,
	mediaMessage,
	quoteIdOnlyMessage,
	quoteMediaMessage,
	rawKeyBase64,
	SAMPLE_CDN_BASE_URL,
	SAMPLE_FULL_URL,
	SAMPLE_QUERY_PARAM,
	samplePlain,
	steadyChunks,
	textItem,
	videoItem,
	voiceItem,
} from '../../helpers/clawbotMedia';
import {
	createFakeTriggerContext,
	createStaticData,
	FakeStaticData,
	ScriptedResponse,
} from '../../helpers/fakeTriggerFunctions';

const GET_UPDATES = '/ilink/bot/getupdates';
const ALL_TYPES = ['text', 'image', 'voice', 'file', 'video'];
const MB = 1024 * 1024;
const OTHER_KEY = Buffer.from('ffeeddccbbaa99887766554433221100', 'hex');
const DEFAULT_DOWNLOAD_URL = `${SAMPLE_CDN_BASE_URL}/download?encrypted_query_param=${encodeURIComponent(SAMPLE_QUERY_PARAM)}`;
const JPEG_PLAIN = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), samplePlain(996)]);
const PDF_PLAIN = Buffer.concat([Buffer.from('%PDF-1.4\n'), samplePlain(991)]);

const credentials = {
	wechatClawBotApi: { bot_token: 'TOKEN', baseurl: '', channel_version: '', bot_agent: '' },
};

/** 一次长轮询返回给定消息与新游标。 */
const updates = (msgs: IDataObject[], cursor = 'buf-next'): ScriptedResponse => ({
	body: { ret: 0, msgs, get_updates_buf: cursor },
});

/** 构造一条文本消息。 */
const textMessage = (messageId: string, text = '你好'): IDataObject =>
	mediaMessage([textItem(text)], { message_id: messageId });

/** 构造 CDN 成功返回给定内容的编排，内容拆成两块推送，每块推送前等待 delayMs。 */
const cdnOk = (cipher: Buffer, delayMs = 0): CdnScript => ({
	headers: { 'content-length': String(cipher.length) },
	chunks: [
		{ data: cipher.subarray(0, 16), delayMs },
		{ data: cipher.subarray(16), delayMs },
	],
});

/** Trigger 启动参数。 */
interface StartOptions {
	batches?: ScriptedResponse[];
	cdn?: CdnScript[];
	parameters?: IDataObject;
	mode?: WorkflowExecuteMode;
	staticData?: FakeStaticData;
	workflowId?: string;
	nodeId?: string;
	onEmit?: (...args: unknown[]) => void;
}

const closers: Array<() => Promise<void>> = [];

/** 推进假时钟并让出若干轮真实事件循环。 */
const settle = async (ms = 0) => {
	await jest.advanceTimersByTimeAsync(ms);
	for (let round = 0; round < 20; round++) {
		await new Promise((resolve) => setImmediate(resolve));
		await jest.advanceTimersByTimeAsync(0);
	}
};

/** 创建并激活 Trigger，默认开启「下载媒体」。 */
const start = async ({
	batches = [],
	cdn: cdnScripts = [],
	parameters = {},
	mode = 'trigger',
	staticData = createStaticData(),
	workflowId,
	nodeId,
	onEmit,
}: StartOptions = {}) => {
	const cdn = createCdnHttpMock(cdnScripts);
	const fake = createFakeTriggerContext({
		parameters: { messageTypes: ALL_TYPES, downloadMedia: true, ...parameters },
		credentials,
		credentialId: 'cred-1',
		mode,
		staticData,
		responses: { [GET_UPDATES]: batches },
		cdnRequest: cdn.httpRequest,
		nodeId,
		...(workflowId === undefined ? {} : { workflowId }),
	});
	if (onEmit) fake.emit.mockImplementation(onEmit);
	const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
	fake.markActivated();
	const close = response.closeFunction as () => Promise<void>;
	closers.push(close);
	await settle();
	const emitted = (): INodeExecutionData[] =>
		fake.emit.mock.calls.map(([data]) => (data as INodeExecutionData[][])[0][0]);
	return { ...fake, cdn, close, emitted };
};

/** 返回二进制数据解码后的内容。 */
const contentOf = (item: INodeExecutionData, field = 'data'): Buffer =>
	Buffer.from(item.binary?.[field]?.data ?? '', 'base64');

/** 按约定独立计算去重键。 */
const expectedKey = (workflowId: string, nodeId: string, messageId: string): string =>
	`clawbot:${createHash('sha256').update(`${workflowId}\0${nodeId}\0${messageId}`).digest('hex')}`;

beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
	resetTokenPauses();
});

afterEach(async () => {
	while (closers.length) await (closers.pop() as () => Promise<void>)();
	await settle();
	resetTokenPauses();
	jest.useRealTimers();
});

describe('ClawBot Trigger 下载媒体：参数', () => {
	const { properties } = new WechatClawBotTrigger().description;
	const names = properties.map((property) => property.name);
	const byName = (name: string) => properties.find((property) => property.name === name);

	it('「下载媒体」默认关闭，排在「消息类型」之后，从属参数只在开启时显示', () => {
		expect(names.slice(names.indexOf('messageTypes'))).toEqual([
			'messageTypes',
			'downloadMedia',
			'binaryPropertyName',
			'maxFileSize',
		]);
		expect(byName('downloadMedia')).toMatchObject({
			displayName: '下载媒体',
			type: 'boolean',
			default: false,
		});
		expect(byName('downloadMedia')?.displayOptions).toBeUndefined();
		expect(byName('binaryPropertyName')).toMatchObject({
			displayName: '二进制字段',
			type: 'string',
			default: 'data',
			displayOptions: { show: { downloadMedia: [true] } },
		});
		expect(byName('maxFileSize')).toMatchObject({
			displayName: '文件大小上限',
			type: 'number',
			default: 100,
			typeOptions: { minValue: 1 },
			displayOptions: { show: { downloadMedia: [true] } },
		});
	});

	it.each([
		[{ binaryPropertyName: ' ' }, '「二进制字段」不能为空'],
		[{ maxFileSize: 0 }, '「文件大小上限」必须是不小于 1 的数字，当前为 0'],
		[{ maxFileSize: 0.5 }, '「文件大小上限」必须是不小于 1 的数字，当前为 0.5'],
	])('参数无效时激活失败：%o', async (parameters, message) => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES, downloadMedia: true, ...parameters },
			credentials,
		});
		const error = await new WechatClawBotTrigger().trigger.call(fake.ctx).catch((e: Error) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as Error).message).toBe(message);
		expect(fake.httpRequest).not.toHaveBeenCalled();
	});

	it('「下载媒体」关闭时不读取从属参数', async () => {
		const fake = createFakeTriggerContext({
			parameters: { messageTypes: ALL_TYPES, binaryPropertyName: '', maxFileSize: 0 },
			credentials,
		});
		const response = await new WechatClawBotTrigger().trigger.call(fake.ctx);
		closers.push(response.closeFunction as () => Promise<void>);
		const read = (fake.ctx.getNodeParameter as jest.Mock).mock.calls.map(([name]) => name);
		expect(read).toEqual(['messageTypes', 'downloadMedia']);
	});
});

describe('ClawBot Trigger 下载媒体：批次顺序与消息去重', () => {
	it('「下载媒体」关闭时不请求 CDN，输出与之前相同', async () => {
		const image = mediaMessage([imageItem()]);
		const { emit, cdn, prepareBinaryData } = await start({
			parameters: { downloadMedia: false },
			batches: [updates([image])],
		});
		expect(emit).toHaveBeenCalledTimes(1);
		expect(emit).toHaveBeenCalledWith([[{ json: image }]]);
		expect(cdn.httpRequest).not.toHaveBeenCalled();
		expect(prepareBinaryData).not.toHaveBeenCalled();
	});

	it('「文本、视频」：文本在视频下载完成前已触发', async () => {
		const plain = samplePlain(1000);
		const text = textMessage('1');
		const video = mediaMessage([videoItem()], { message_id: '2' });
		const { emitted, cdn } = await start({
			batches: [updates([text, video])],
			cdn: [cdnOk(aesEcbEncrypt(plain), 1000)],
		});
		expect(cdn.httpRequest).toHaveBeenCalledTimes(1);
		expect(emitted()).toEqual([{ json: text }]);
		await settle(2000);
		expect(emitted()).toHaveLength(2);
		expect(emitted()[1].json).toEqual(video);
		expect(contentOf(emitted()[1])).toEqual(plain);
	});

	it('「视频、文本」：文本在视频之后触发', async () => {
		const plain = samplePlain(1000);
		const video = mediaMessage([videoItem()], { message_id: '1' });
		const text = textMessage('2');
		const { emitted } = await start({
			batches: [updates([video, text])],
			cdn: [cdnOk(aesEcbEncrypt(plain), 1000)],
		});
		expect(emitted()).toEqual([]);
		await settle(2000);
		expect(emitted().map((item) => item.json)).toEqual([video, text]);
	});

	it('前面的消息触发时游标未变，最后一条触发前才保存新游标，每条触发前已记录 ID', async () => {
		const staticData = createStaticData();
		staticData.node.get_updates_buf = 'buf-0';
		const snapshots: IDataObject[] = [];
		await start({
			staticData,
			batches: [updates([textMessage('1'), textMessage('2'), textMessage('3')])],
			onEmit: () => {
				snapshots.push({
					cursor: staticData.node.get_updates_buf,
					ids: [...((staticData.node.recent_message_ids as string[]) ?? [])],
				});
			},
		});
		expect(snapshots).toEqual([
			{ cursor: 'buf-0', ids: ['1'] },
			{ cursor: 'buf-0', ids: ['1', '2'] },
			{ cursor: 'buf-next', ids: ['1', '2', '3'] },
		]);
	});

	it('已记录的 message_id 再次下发时不触发，游标照常保存', async () => {
		const first = textMessage('1');
		const second = textMessage('2');
		const { emitted, staticData, requestsTo } = await start({
			batches: [updates([first], 'buf-1'), updates([first, second], 'buf-2'), updates([second])],
		});
		expect(emitted().map((item) => item.json)).toEqual([first, second]);
		expect(staticData.node.recent_message_ids).toEqual(['1', '2']);
		expect(staticData.node.get_updates_buf).toBe('buf-next');
		expect(requestsTo(GET_UPDATES).map((r) => (r.body as IDataObject).get_updates_buf)).toEqual([
			'',
			'buf-1',
			'buf-2',
			'buf-next',
		]);
	});

	it('ID 记录超过 100 个时淘汰最早的', async () => {
		const staticData = createStaticData();
		staticData.node.recent_message_ids = Array.from({ length: 100 }, (_, i) => String(i + 1));
		const { emitted } = await start({ staticData, batches: [updates([textMessage('101')])] });
		expect(emitted()).toHaveLength(1);
		const ids = staticData.node.recent_message_ids as string[];
		expect(ids).toHaveLength(100);
		expect(ids[0]).toBe('2');
		expect(ids[99]).toBe('101');
	});

	it('没有 message_id 的消息照常触发，也不记录', async () => {
		const message = mediaMessage([textItem('无 ID')]);
		delete message.message_id;
		const { emitted, staticData } = await start({
			batches: [updates([message]), updates([message])],
		});
		expect(emitted().map((item) => item.json)).toEqual([message, message]);
		expect(staticData.node.recent_message_ids).toBeUndefined();
	});

	it('手动测试模式不按 ID 记录过滤，也不写入 ID 记录', async () => {
		const staticData = createStaticData();
		staticData.node.recent_message_ids = ['1'];
		const message = textMessage('1');
		const { emitted } = await start({
			mode: 'manual',
			staticData,
			batches: [updates([message, textMessage('2')])],
		});
		expect(emitted().map((item) => item.json.message_id)).toEqual(['1', '2']);
		expect(staticData.node.recent_message_ids).toEqual(['1']);
		expect(staticData.node.get_updates_buf).toBe('buf-next');
	});
});

describe('ClawBot Trigger 下载媒体：下载与解密', () => {
	it('图片优先使用 image_item.aeskey，文件名为 image.jpg，类型按内容识别', async () => {
		const image = mediaMessage([
			imageItem({ media: cdnMedia({ aes_key: rawKeyBase64(OTHER_KEY) }) }),
		]);
		const { emitted, cdn } = await start({
			batches: [updates([image])],
			cdn: [cdnOk(aesEcbEncrypt(JPEG_PLAIN, MEDIA_KEY))],
		});
		const [item] = emitted();
		expect(item.json).toEqual(image);
		expect(contentOf(item)).toEqual(JPEG_PLAIN);
		expect(item.binary?.data).toMatchObject({
			mimeType: 'image/jpeg',
			fileName: 'image.jpg',
			fileExtension: 'jpg',
		});
		const [[request]] = cdn.httpRequest.mock.calls as [[IHttpRequestOptions]];
		expect(request).toMatchObject({ method: 'GET', url: DEFAULT_DOWNLOAD_URL, encoding: 'stream' });
		expect(Object.keys(request.headers ?? {})).not.toContain('Authorization');
	});

	it('图片只有 media.aes_key（16 字节密钥的 base64）时用它解密，并优先使用 full_url', async () => {
		const image = mediaMessage([
			imageItem({
				aeskey: undefined,
				media: cdnMedia({ aes_key: rawKeyBase64(OTHER_KEY), full_url: SAMPLE_FULL_URL }),
			}),
		]);
		const { emitted, cdn } = await start({
			batches: [updates([image])],
			cdn: [cdnOk(aesEcbEncrypt(JPEG_PLAIN, OTHER_KEY))],
		});
		expect(contentOf(emitted()[0])).toEqual(JPEG_PLAIN);
		expect((cdn.httpRequest.mock.calls[0][0] as IHttpRequestOptions).url).toBe(SAMPLE_FULL_URL);
	});

	it('图片没有任何密钥时下载到的内容直接输出，识别不出类型时文件名为 image', async () => {
		const plain = samplePlain(300);
		const image = mediaMessage([
			imageItem({ aeskey: undefined, media: cdnMedia({ aes_key: undefined }) }),
		]);
		const { emitted } = await start({ batches: [updates([image])], cdn: [cdnOk(plain)] });
		const [item] = emitted();
		expect(contentOf(item)).toEqual(plain);
		expect(item.binary?.data.fileName).toBe('image');
		expect(item.json.media_download_error).toBeUndefined();
	});

	it('语音为 voice.silk、audio/silk，转写文本仍在 json 中', async () => {
		const plain = Buffer.concat([Buffer.from('#!SILK_V3'), samplePlain(200)]);
		const voice = mediaMessage([voiceItem()]);
		const { emitted } = await start({
			batches: [updates([voice])],
			cdn: [cdnOk(aesEcbEncrypt(plain))],
		});
		const [item] = emitted();
		expect(contentOf(item)).toEqual(plain);
		expect(item.binary?.data).toMatchObject({ fileName: 'voice.silk', mimeType: 'audio/silk' });
		expect((item.json.item_list as IDataObject[])[0]).toMatchObject({
			voice_item: { text: '语音转写文本' },
		});
	});

	it('文件使用 file_name 并按文件名识别类型，自定义二进制字段', async () => {
		const file = mediaMessage([fileItem()]);
		const { emitted, prepareBinaryData } = await start({
			parameters: { binaryPropertyName: 'attachment' },
			batches: [updates([file])],
			cdn: [cdnOk(aesEcbEncrypt(PDF_PLAIN))],
		});
		const [item] = emitted();
		expect(Object.keys(item.binary ?? {})).toEqual(['attachment']);
		expect(contentOf(item, 'attachment')).toEqual(PDF_PLAIN);
		expect(item.binary?.attachment).toMatchObject({
			fileName: '报价单.pdf',
			mimeType: 'application/pdf',
		});
		expect(prepareBinaryData).toHaveBeenCalledWith(PDF_PLAIN, '报价单.pdf');
	});

	it('file_name 含 / 时文件名保持原样，没有 directory，类型仍按文件名识别', async () => {
		const file = mediaMessage([fileItem({ file_name: 'a/b报价.pdf' })]);
		const { emitted, prepareBinaryData } = await start({
			batches: [updates([file])],
			cdn: [cdnOk(aesEcbEncrypt(PDF_PLAIN))],
		});
		const binary = emitted()[0].binary?.data;
		expect(binary).toMatchObject({ fileName: 'a/b报价.pdf', mimeType: 'application/pdf' });
		expect(binary).not.toHaveProperty('directory');
		expect(prepareBinaryData).toHaveBeenCalledWith(PDF_PLAIN, 'a/b报价.pdf');
		expect(await prepareBinaryData.mock.results[0].value).toBe(binary);
	});

	it('文件没有 file_name 时文件名为 file', async () => {
		const file = mediaMessage([fileItem({ file_name: undefined })]);
		const { emitted } = await start({
			batches: [updates([file])],
			cdn: [cdnOk(aesEcbEncrypt(PDF_PLAIN))],
		});
		expect(emitted()[0].binary?.data.fileName).toBe('file');
	});

	it('视频为 video.mp4、video/mp4，json 中接口返回的字段不变', async () => {
		const plain = samplePlain(1000);
		const video = mediaMessage([videoItem()]);
		const { emitted, prepareBinaryData } = await start({
			batches: [updates([video])],
			cdn: [cdnOk(aesEcbEncrypt(plain))],
		});
		const [item] = emitted();
		expect(item.json).toEqual(video);
		expect(item.binary?.data).toMatchObject({ fileName: 'video.mp4', mimeType: 'video/mp4' });
		expect(prepareBinaryData).toHaveBeenCalledWith(plain, 'video.mp4', 'video/mp4');
	});

	it('下载 item_list 中第一个媒体内容项', async () => {
		const message = mediaMessage([textItem('看图'), imageItem(), fileItem()]);
		const { emitted, cdn } = await start({
			batches: [updates([message])],
			cdn: [cdnOk(aesEcbEncrypt(JPEG_PLAIN))],
		});
		expect(cdn.httpRequest).toHaveBeenCalledTimes(1);
		expect(emitted()[0].binary?.data.mimeType).toBe('image/jpeg');
	});

	it('文本消息与被「消息类型」过滤的消息不请求 CDN', async () => {
		const text = textMessage('1');
		const image = mediaMessage([imageItem()], { message_id: '2' });
		const { emitted, cdn } = await start({
			parameters: { messageTypes: ['text'] },
			batches: [updates([text, image])],
		});
		expect(emitted()).toEqual([{ json: text }]);
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});
});

describe('ClawBot Trigger 下载媒体：引用消息', () => {
	it.each([
		['引用内容只有消息 ID', quoteIdOnlyMessage()],
		['引用内容带有下载信息', quoteMediaMessage()],
	])('%s 时不请求 CDN，没有二进制数据也没有 media_download_error', async (_, message) => {
		const { emitted, cdn } = await start({ batches: [updates([message])] });
		expect(emitted()).toEqual([{ json: message }]);
		expect((emitted()[0].json.item_list as IDataObject[])[0].ref_msg).toEqual(
			((message.item_list as IDataObject[])[0] as IDataObject).ref_msg,
		);
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});
});

describe('ClawBot Trigger 下载媒体：大小上限与失败处理', () => {
	/** 断言输出带失败原因、没有二进制数据，其余字段与原始消息一致。 */
	const expectFailure = (item: INodeExecutionData, message: IDataObject, reason: string) => {
		expect(item.binary).toBeUndefined();
		expect(item.json).toEqual({ ...message, media_download_error: reason });
	};

	it('声明大小超限时不请求 CDN', async () => {
		const file = mediaMessage([fileItem({ len: String(30 * MB) })]);
		const { emitted, cdn } = await start({
			parameters: { maxFileSize: 10 },
			batches: [updates([file])],
		});
		expectFailure(emitted()[0], file, '文件大小 30 MB 超过上限 10 MB');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it.each([
		['视频 video_size', videoItem({ video_size: 3 * MB })],
		['图片 hd_size', imageItem({ hd_size: 3 * MB, mid_size: 1000 })],
		['图片没有 hd_size 时 mid_size', imageItem({ hd_size: undefined, mid_size: 3 * MB })],
	])('按%s 判断声明大小', async (_, item) => {
		const message = mediaMessage([item]);
		const { emitted, cdn } = await start({
			parameters: { maxFileSize: 2 },
			batches: [updates([message])],
		});
		expectFailure(emitted()[0], message, '文件大小 3 MB 超过上限 2 MB');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('未声明大小时下载中超限被中断', async () => {
		const voice = mediaMessage([voiceItem()]);
		const { emitted, cdn } = await start({
			parameters: { maxFileSize: 1 },
			batches: [updates([voice])],
			cdn: [{ chunks: steadyChunks(3, 600 * 1024, 10), hang: true }],
		});
		await settle(100);
		expectFailure(emitted()[0], voice, '文件大小超过上限 1 MB');
		expect(cdn.streams[0].body.destroyed).toBe(true);
	});

	it('CDN 返回 404', async () => {
		const image = mediaMessage([imageItem()]);
		const { emitted } = await start({
			batches: [updates([image])],
			cdn: [{ statusCode: 404, chunks: [] }],
		});
		expectFailure(emitted()[0], image, '下载失败：CDN 返回 HTTP 404');
	});

	it('图片 aeskey 不是 32 位十六进制且没有 media.aes_key 时报密钥格式无法识别，不请求 CDN', async () => {
		const image = mediaMessage([
			imageItem({ aeskey: 'not-a-hex-key', media: cdnMedia({ aes_key: undefined }) }),
		]);
		const { emitted, cdn } = await start({ batches: [updates([image])] });
		expectFailure(emitted()[0], image, '密钥格式无法识别');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('语音缺少 media.aes_key 时不请求 CDN', async () => {
		const voice = mediaMessage([voiceItem({ media: cdnMedia({ aes_key: undefined }) })]);
		const { emitted, cdn } = await start({ batches: [updates([voice])] });
		expectFailure(emitted()[0], voice, '缺少解密密钥');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('缺少下载地址', async () => {
		const file = mediaMessage([fileItem({ media: { aes_key: hexKeyBase64() } })]);
		const { emitted, cdn } = await start({ batches: [updates([file])] });
		expectFailure(emitted()[0], file, '缺少下载地址');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('下载地址不是 HTTPS 时不发请求', async () => {
		const file = mediaMessage([
			fileItem({ media: cdnMedia({ full_url: 'http://cdn.example.com/x' }) }),
		]);
		const { emitted, cdn } = await start({ batches: [updates([file])] });
		expectFailure(emitted()[0], file, 'CDN 地址不是 HTTPS');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('密钥不对导致解密失败', async () => {
		const file = mediaMessage([fileItem()]);
		const { emitted } = await start({
			batches: [updates([file])],
			cdn: [cdnOk(aesEcbEncrypt(PDF_PLAIN, OTHER_KEY))],
		});
		expect(emitted()[0].binary).toBeUndefined();
		expect(emitted()[0].json.media_download_error).toMatch(/^解密失败：/);
	});

	it('保存二进制数据失败', async () => {
		const file = mediaMessage([fileItem()]);
		const { emitted, prepareBinaryData } = await start({
			batches: [{ ...updates([file]), delayMs: 10 }],
			cdn: [cdnOk(aesEcbEncrypt(PDF_PLAIN))],
		});
		prepareBinaryData.mockRejectedValueOnce(new Error('disk full'));
		await settle(10);
		expectFailure(emitted()[0], file, '保存二进制数据失败：disk full');
	});

	it('连续 30 秒没有收到数据时中断', async () => {
		const file = mediaMessage([fileItem()]);
		const { emitted } = await start({
			batches: [updates([file])],
			cdn: [{ chunks: [{ data: samplePlain(16) }], hang: true }],
		});
		await settle(DOWNLOAD_STALL_TIMEOUT_MS - 1);
		expect(emitted()).toHaveLength(0);
		await settle(1);
		expectFailure(emitted()[0], file, '下载超时：连续 30 秒没有收到数据');
	});

	it('总时长超过 5 分钟时中断', async () => {
		const file = mediaMessage([fileItem()]);
		const { emitted } = await start({
			batches: [updates([file])],
			cdn: [{ chunks: steadyChunks(40, 16, 10_000), hang: true }],
		});
		await settle(DOWNLOAD_TOTAL_TIMEOUT_MS - 1);
		expect(emitted()).toHaveLength(0);
		await settle(1);
		expectFailure(emitted()[0], file, '下载超时：超过 5 分钟');
	});

	it('一批中第一条失败不影响第二条，失败写入日志且不含令牌、密钥、下载参数与用户标识', async () => {
		const failed = mediaMessage([imageItem()], { message_id: '1' });
		const ok = mediaMessage([imageItem()], { message_id: '2' });
		const { emitted, logger } = await start({
			batches: [updates([failed, ok])],
			cdn: [{ statusCode: 404, chunks: [] }, cdnOk(aesEcbEncrypt(JPEG_PLAIN))],
		});
		const [first, second] = emitted();
		expectFailure(first, failed, '下载失败：CDN 返回 HTTP 404');
		expect(second.json).toEqual(ok);
		expect(contentOf(second)).toEqual(JPEG_PLAIN);
		expect(logger.warn).toHaveBeenCalledTimes(1);
		const [[warning]] = logger.warn.mock.calls as [[string]];
		expect(warning).toContain('下载失败：CDN 返回 HTTP 404');
		for (const secret of [
			'TOKEN',
			'user-a@im.wechat',
			'ctx-token-1',
			SAMPLE_QUERY_PARAM,
			encodeURIComponent(SAMPLE_QUERY_PARAM),
			MEDIA_KEY.toString('hex'),
			rawKeyBase64(),
		]) {
			expect(warning).not.toContain(secret);
		}
	});
});

describe('ClawBot Trigger 下载媒体：停用时中断下载', () => {
	it('「文本、图片」中图片下载时停用：请求被取消、图片不触发、游标不变、文本 ID 已记录；重新创建后只为图片触发', async () => {
		const staticData = createStaticData();
		staticData.node.get_updates_buf = 'buf-0';
		const text = textMessage('1');
		const image = mediaMessage([imageItem()], { message_id: '2' });
		const first = await start({
			staticData,
			batches: [updates([text, image])],
			cdn: [{ chunks: [{ data: samplePlain(16) }], hang: true }],
		});
		expect(first.emitted()).toEqual([{ json: text }]);
		const [[request]] = first.cdn.httpRequest.mock.calls as [[IHttpRequestOptions]];
		expect((request.abortSignal as AbortSignal).aborted).toBe(false);
		await first.close();
		await settle();
		expect((request.abortSignal as AbortSignal).aborted).toBe(true);
		expect(first.cdn.streams[0].body.destroyed).toBe(true);
		expect(first.emit).toHaveBeenCalledTimes(1);
		expect(first.logger.warn).not.toHaveBeenCalled();
		expect(staticData.node.get_updates_buf).toBe('buf-0');
		expect(staticData.node.recent_message_ids).toEqual(['1']);

		const second = await start({
			staticData,
			batches: [updates([text, image])],
			cdn: [cdnOk(aesEcbEncrypt(JPEG_PLAIN))],
		});
		expect((second.requestsTo(GET_UPDATES)[0].body as IDataObject).get_updates_buf).toBe('buf-0');
		expect(second.emitted()).toHaveLength(1);
		expect(second.emitted()[0].json).toEqual(image);
		expect(contentOf(second.emitted()[0])).toEqual(JPEG_PLAIN);
		expect(staticData.node.get_updates_buf).toBe('buf-next');
		expect(staticData.node.recent_message_ids).toEqual(['1', '2']);
	});
});

describe('ClawBot Trigger：触发去重键', () => {
	it('正式运行时 emit 的第四个参数为 72 个字符的键', async () => {
		const message = textMessage('100');
		const { emit } = await start({ workflowId: 'wf-1', batches: [updates([message])] });
		expect(emit).toHaveBeenCalledTimes(1);
		const [args] = emit.mock.calls;
		expect(args).toEqual([
			[[{ json: message }]],
			undefined,
			undefined,
			expectedKey('wf-1', 'trigger-id', '100'),
		]);
		expect(args[3]).toHaveLength(72);
		expect(args[3]).toMatch(/^clawbot:[0-9a-f]{64}$/);
	});

	it('同一消息的键稳定，工作流 ID 或节点 ID 不同时键不同', async () => {
		const keyFor = async (workflowId: string, nodeId?: string) => {
			const { emit } = await start({
				workflowId,
				nodeId,
				batches: [updates([textMessage('100')])],
			});
			return emit.mock.calls[0][3] as string;
		};
		const base = await keyFor('wf-1');
		expect(await keyFor('wf-1')).toBe(base);
		expect(await keyFor('wf-2')).not.toBe(base);
		expect(await keyFor('wf-1', 'other-node')).not.toBe(base);
	});

	it('「下载媒体」关闭的正式运行带键触发，之前已记录的 ID 不再触发', async () => {
		const staticData = createStaticData();
		staticData.node.recent_message_ids = ['1'];
		const recorded = textMessage('1');
		const fresh = textMessage('2');
		const { emit, cdn } = await start({
			parameters: { downloadMedia: false },
			workflowId: 'wf-1',
			staticData,
			batches: [updates([recorded, fresh], 'buf-1'), updates([recorded, fresh], 'buf-2')],
		});
		expect(emit.mock.calls).toEqual([
			[[[{ json: fresh }]], undefined, undefined, expectedKey('wf-1', 'trigger-id', '2')],
		]);
		expect(staticData.node.recent_message_ids).toEqual(['1', '2']);
		expect(staticData.node.get_updates_buf).toBe('buf-2');
		expect(cdn.httpRequest).not.toHaveBeenCalled();
	});

	it('开启「下载媒体」时触发同样带键', async () => {
		const image = mediaMessage([imageItem()], { message_id: '7' });
		const { emit } = await start({
			workflowId: 'wf-1',
			batches: [updates([image])],
			cdn: [cdnOk(aesEcbEncrypt(JPEG_PLAIN))],
		});
		expect(emit.mock.calls[0][3]).toBe(expectedKey('wf-1', 'trigger-id', '7'));
	});

	it('手动测试模式不传键', async () => {
		const { emit } = await start({
			mode: 'manual',
			workflowId: 'wf-1',
			batches: [updates([textMessage('100')])],
		});
		expect(emit.mock.calls[0]).toHaveLength(1);
	});

	it('没有 message_id 的消息不传键', async () => {
		const message = mediaMessage([textItem('无 ID')]);
		delete message.message_id;
		const { emit } = await start({ workflowId: 'wf-1', batches: [updates([message])] });
		expect(emit.mock.calls[0]).toHaveLength(1);
	});

	it.each([
		['上下文没有 getWorkflow', undefined],
		['工作流 ID 为空', ''],
	])('%s 时不传键', async (_, workflowId) => {
		const { emit } = await start({ workflowId, batches: [updates([textMessage('100')])] });
		expect(emit.mock.calls[0]).toHaveLength(1);
	});
});
