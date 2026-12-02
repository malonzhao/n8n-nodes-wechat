import crypto from 'crypto';
import { PassThrough } from 'stream';
import { IDataObject, IHttpRequestOptions } from 'n8n-workflow';

/** 测试用的固定 16 字节 AES 密钥。 */
export const MEDIA_KEY = Buffer.from('00112233445566778899aabbccddeeff', 'hex');

/** 测试用的默认 CDN 地址，与官方插件一致。 */
export const SAMPLE_CDN_BASE_URL = 'https://novac2c.cdn.weixin.qq.com/c2c';

/** 测试用的加密参数，含需要 URL 编码的字符。 */
export const SAMPLE_QUERY_PARAM = 'abc+/=&def ghi';

/** 测试用的完整下载地址。 */
export const SAMPLE_FULL_URL = 'https://cdn.example.com/c2c/download?encrypted_query_param=full';

/** 按 AES-128-ECB（PKCS#7 填充）独立加密明文。 */
export const aesEcbEncrypt = (plain: Buffer, key: Buffer = MEDIA_KEY): Buffer => {
	const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
	return Buffer.concat([cipher.update(plain), cipher.final()]);
};

/** 按 AES-128-ECB（PKCS#7 填充）独立解密密文。 */
export const aesEcbDecrypt = (cipher: Buffer, key: Buffer = MEDIA_KEY): Buffer => {
	const decipher = crypto.createDecipheriv('aes-128-ecb', key, null);
	return Buffer.concat([decipher.update(cipher), decipher.final()]);
};

/** 返回「16 字节原始密钥的 base64」形式的 aes_key。 */
export const rawKeyBase64 = (key: Buffer = MEDIA_KEY): string => key.toString('base64');

/** 返回「32 位十六进制密钥字符串的 base64」形式的 aes_key。 */
export const hexKeyBase64 = (key: Buffer = MEDIA_KEY): string =>
	Buffer.from(key.toString('hex'), 'ascii').toString('base64');

/** 返回指定长度、内容可重现的明文样本。 */
export const samplePlain = (length: number, seed = 1): Buffer =>
	Buffer.from(Array.from({ length }, (_, index) => (index * 31 + seed) % 256));

/** 一组明文、密钥与独立构造的密文。 */
export interface MediaSample {
	plain: Buffer;
	key: Buffer;
	cipher: Buffer;
}

/** 构造明文与独立加密得到的密文。 */
export const createMediaSample = (
	plain: Buffer = samplePlain(1000),
	key: Buffer = MEDIA_KEY,
): MediaSample => ({ plain, key, cipher: aesEcbEncrypt(plain, key) });

/** 构造 CDNMedia 引用，未给出下载信息时只带 encrypt_query_param。 */
export const cdnMedia = (overrides: IDataObject = {}): IDataObject => ({
	encrypt_query_param: SAMPLE_QUERY_PARAM,
	aes_key: hexKeyBase64(),
	encrypt_type: 1,
	...overrides,
});

/** 构造用户发来的消息，item_list 为给定的内容项。 */
export const mediaMessage = (items: IDataObject[], overrides: IDataObject = {}): IDataObject => ({
	seq: 1,
	message_id: '200',
	from_user_id: 'user-a@im.wechat',
	to_user_id: 'bot@im.bot',
	create_time_ms: 1764547200000,
	session_id: 'session-1',
	message_type: 1,
	message_state: 2,
	item_list: items,
	context_token: 'ctx-token-1',
	...overrides,
});

/** 构造图片内容项，默认带十六进制 aeskey 与原始密钥形式的 media.aes_key。 */
export const imageItem = (image: IDataObject = {}, options: { key?: Buffer } = {}): IDataObject => {
	const key = options.key ?? MEDIA_KEY;
	return {
		type: 2,
		image_item: {
			media: cdnMedia({ aes_key: rawKeyBase64(key) }),
			aeskey: key.toString('hex'),
			mid_size: 1008,
			hd_size: 1008,
			...image,
		},
	};
};

/** 构造语音内容项，media.aes_key 为十六进制字符串形式。 */
export const voiceItem = (voice: IDataObject = {}): IDataObject => ({
	type: 3,
	voice_item: {
		media: cdnMedia(),
		encode_type: 6,
		sample_rate: 16000,
		playtime: 2000,
		text: '语音转写文本',
		...voice,
	},
});

/** 构造文件内容项，media.aes_key 为十六进制字符串形式。 */
export const fileItem = (file: IDataObject = {}): IDataObject => ({
	type: 4,
	file_item: {
		media: cdnMedia(),
		file_name: '报价单.pdf',
		md5: 'd41d8cd98f00b204e9800998ecf8427e',
		len: '1000',
		...file,
	},
});

/** 构造视频内容项，media.aes_key 为十六进制字符串形式。 */
export const videoItem = (video: IDataObject = {}): IDataObject => ({
	type: 5,
	video_item: {
		media: cdnMedia(),
		video_size: 1008,
		play_length: 3,
		video_md5: 'd41d8cd98f00b204e9800998ecf8427e',
		...video,
	},
});

/** 构造文本内容项，可带 ref_msg。 */
export const textItem = (text: string, refMsg?: IDataObject): IDataObject => ({
	type: 1,
	text_item: { text },
	...(refMsg ? { ref_msg: refMsg } : {}),
});

/** 构造引用媒体的文本消息，被引用的内容项带下载信息。 */
export const quoteMediaMessage = (
	quoted: IDataObject = imageItem(),
	text = '这张图里是什么',
	overrides: IDataObject = {},
): IDataObject =>
	mediaMessage([textItem(text, { message_item: quoted, title: '[图片]' })], overrides);

/** 构造只带被引用消息 ID 的文本消息。 */
export const quoteIdOnlyMessage = (
	text = '这张图里是什么',
	overrides: IDataObject = {},
): IDataObject =>
	mediaMessage([textItem(text, { svr_id: '9876543210', title: '[图片]' })], overrides);

/** CDN 响应体中的一块数据，delayMs 为推送前的等待时长。 */
export interface CdnChunk {
	data: Buffer | string;
	delayMs?: number;
}

/** 一次编排好的 CDN 响应：返回状态码、响应头与分块推送的数据，抛错，或挂起直到中止。 */
export type CdnScript =
	| {
			statusCode?: number;
			headers?: Record<string, string>;
			delayMs?: number;
			chunks?: CdnChunk[];
			body?: unknown;
			hang?: boolean;
	  }
	| { error: Error; delayMs?: number }
	| { hangHeaders: true };

/** 一次流式响应的记录：响应流、已推送的字节数与是否已正常结束。 */
export interface CdnStreamRecord {
	body: PassThrough;
	pushedBytes: number;
	ended: boolean;
}

/** 构造请求被中止时抛出的错误。 */
export const cdnCanceledError = (): Error =>
	Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });

/** setTimeout 允许的最长等待（毫秒）。 */
const MAX_TIMER_MS = 2_147_483_647;

/** 等待指定毫秒数，期间信号中止时以中止错误结束并移除监听。 */
const delayOrAbort = async (ms: number, signal?: AbortSignal): Promise<void> =>
	await new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(cdnCanceledError());
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(cdnCanceledError());
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal?.addEventListener('abort', onAbort, { once: true });
	});

/** 在后台按编排推送数据块，流被销毁或信号中止时停止，hang 为 true 时推送完不结束。 */
const pushChunks = async (
	record: CdnStreamRecord,
	chunks: CdnChunk[],
	hang: boolean,
	signal?: AbortSignal,
): Promise<void> => {
	try {
		for (const chunk of chunks) {
			if (chunk.delayMs) await delayOrAbort(chunk.delayMs, signal);
			if (record.body.destroyed) return;
			const data = typeof chunk.data === 'string' ? Buffer.from(chunk.data) : chunk.data;
			record.pushedBytes += data.length;
			record.body.write(data);
		}
		if (!hang && !record.body.destroyed) {
			record.ended = true;
			record.body.end();
		}
	} catch {
		return;
	}
};

/** 按编排执行一次 CDN 请求，encoding 为 stream 时响应体为分块推送的 PassThrough，并记录到 streams。 */
export const playCdnScript = async (
	script: CdnScript,
	options: IHttpRequestOptions,
	streams: CdnStreamRecord[] = [],
): Promise<unknown> => {
	const signal = options.abortSignal as AbortSignal | undefined;
	if ('hangHeaders' in script) {
		await delayOrAbort(MAX_TIMER_MS, signal);
		throw cdnCanceledError();
	}
	if (script.delayMs) await delayOrAbort(script.delayMs, signal);
	else if (signal?.aborted) throw cdnCanceledError();
	if ('error' in script) throw script.error;
	const statusCode = script.statusCode ?? 200;
	const headers = script.headers ?? {};
	let body: unknown = script.body;
	if (options.encoding === 'stream') {
		const record: CdnStreamRecord = { body: new PassThrough(), pushedBytes: 0, ended: false };
		streams.push(record);
		const onAbort = () => record.body.destroy(cdnCanceledError());
		signal?.addEventListener('abort', onAbort, { once: true });
		record.body.once('close', () => signal?.removeEventListener('abort', onAbort));
		record.body.on('error', () => undefined);
		void pushChunks(record, script.chunks ?? [], script.hang ?? false, signal);
		body = record.body;
	}
	if (!options.returnFullResponse) return body;
	return { statusCode, headers, body };
};

/** 返回按顺序消费编排响应的 httpRequest mock，以及记录流式响应的数组。 */
export const createCdnHttpMock = (scripts: CdnScript[], fallback?: CdnScript) => {
	const queue = [...scripts];
	const streams: CdnStreamRecord[] = [];
	const httpRequest = jest.fn(async (options: IHttpRequestOptions) => {
		const script = queue.shift() ?? fallback;
		if (!script) throw new Error(`没有为第 ${httpRequest.mock.calls.length} 次 CDN 请求编排响应`);
		return await playCdnScript(script, options, streams);
	});
	return { httpRequest, streams };
};

/** 构造在 intervalMs 间隔内持续推送数据的分块列表，共 count 块，每块 size 字节。 */
export const steadyChunks = (count: number, size: number, intervalMs: number): CdnChunk[] =>
	Array.from({ length: count }, (_, index) => ({
		data: samplePlain(size, index),
		delayMs: intervalMs,
	}));
