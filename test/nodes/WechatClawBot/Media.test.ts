import { getEventListeners } from 'events';
import { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import {
	assertHttpsUrl,
	buildDownloadUrl,
	buildUploadUrl,
	cipherSize,
	decryptMedia,
	DEFAULT_CDN_BASE_URL,
	downloadCdnMedia,
	DOWNLOAD_STALL_TIMEOUT_MS,
	DOWNLOAD_TOTAL_TIMEOUT_MS,
	encryptMedia,
	formatMegabytes,
	isOverLimit,
	MediaAbortedError,
	MediaError,
	parseAesKey,
	SIZE_SLACK_BYTES,
	UPLOAD_ATTEMPT_TIMEOUT_MS,
	UPLOAD_MAX_ATTEMPTS,
	uploadCdnMedia,
} from '../../../nodes/WechatClawBot/Media';
import {
	aesEcbDecrypt,
	aesEcbEncrypt,
	cdnMedia,
	createCdnHttpMock,
	createMediaSample,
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
	videoItem,
	voiceItem,
} from '../../helpers/clawbotMedia';

const MB = 1024 * 1024;
const DOWNLOAD_URL = SAMPLE_FULL_URL;
const UPLOAD_URL = 'https://cdn.example.com/c2c/upload?encrypted_query_param=up&filekey=fk';
const ILINK_HEADERS = ['Authorization', 'AuthorizationType', 'X-WECHAT-UIN', 'iLink-App-Id'];

/** 断言 Promise 以给定类型的错误结束并返回该错误。 */
const rejectionOf = async (promise: Promise<unknown>): Promise<Error> => {
	try {
		await promise;
	} catch (error) {
		return error as Error;
	}
	throw new Error('预期失败，实际成功');
};

/** 返回第 index 次请求的参数。 */
const requestAt = (httpRequest: jest.Mock, index = 0): IHttpRequestOptions =>
	httpRequest.mock.calls[index][0] as IHttpRequestOptions;

/** 断言请求头不含令牌与 iLink 请求头。 */
const expectNoIlinkHeaders = (request: IHttpRequestOptions) => {
	const names = Object.keys(request.headers ?? {}).map((name) => name.toLowerCase());
	for (const header of ILINK_HEADERS) expect(names).not.toContain(header.toLowerCase());
	expect(names.some((name) => name.startsWith('ilink-'))).toBe(false);
};

/** 返回记录 promise 是否结束及其结果的状态对象。 */
const track = <T>(promise: Promise<T>) => {
	const state: { settled: boolean; value?: T; error?: Error } = { settled: false };
	promise.then(
		(value) => {
			state.settled = true;
			state.value = value;
		},
		(error: Error) => {
			state.settled = true;
			state.error = error;
		},
	);
	return state;
};

describe('ClawBot 媒体样本', () => {
	it('独立构造的密文能被独立解密，两种 aes_key 编码都还原同一个密钥', () => {
		const sample = createMediaSample();
		expect(sample.cipher).toHaveLength(1008);
		expect(aesEcbDecrypt(sample.cipher, sample.key)).toEqual(sample.plain);
		expect(Buffer.from(rawKeyBase64(), 'base64')).toEqual(MEDIA_KEY);
		const hexText = Buffer.from(hexKeyBase64(), 'base64').toString('ascii');
		expect(hexText).toMatch(/^[0-9a-f]{32}$/);
		expect(Buffer.from(hexText, 'hex')).toEqual(MEDIA_KEY);
	});

	it('四类媒体与引用消息的样本形状与官方类型定义一致', () => {
		const image = imageItem().image_item as IDataObject;
		expect(image.aeskey).toBe(MEDIA_KEY.toString('hex'));
		expect((image.media as IDataObject).aes_key).toBe(rawKeyBase64());
		expect(voiceItem()).toMatchObject({ type: 3, voice_item: { media: cdnMedia() } });
		expect(fileItem()).toMatchObject({ type: 4, file_item: { file_name: '报价单.pdf' } });
		expect(videoItem()).toMatchObject({ type: 5, video_item: { video_size: 1008 } });
		expect(mediaMessage([fileItem()]).item_list).toHaveLength(1);
		const quoted = quoteMediaMessage(fileItem({ media: { full_url: SAMPLE_FULL_URL } }));
		expect(quoted).toMatchObject({
			item_list: [{ type: 1, ref_msg: { message_item: { type: 4 } } }],
		});
		const idOnly = quoteIdOnlyMessage();
		expect(idOnly).toMatchObject({ item_list: [{ type: 1, ref_msg: { svr_id: '9876543210' } }] });
		expect(((idOnly.item_list as IDataObject[])[0].ref_msg as IDataObject).message_item).toBe(
			undefined,
		);
	});
});

describe('ClawBot 媒体：加解密', () => {
	it('加密后的密文能被独立实现解密回原文', () => {
		const plain = samplePlain(1000);
		const cipher = encryptMedia(plain, MEDIA_KEY);
		expect(aesEcbDecrypt(cipher, MEDIA_KEY)).toEqual(plain);
	});

	it('解密独立构造的密文得到原文', () => {
		const sample = createMediaSample(samplePlain(4097, 7));
		expect(decryptMedia(sample.cipher, sample.key)).toEqual(sample.plain);
	});

	it('1000 字节明文对应密文 1008 字节', () => {
		expect(cipherSize(1000)).toBe(1008);
		expect(encryptMedia(samplePlain(1000), MEDIA_KEY)).toHaveLength(1008);
		expect(cipherSize(0)).toBe(16);
		expect(cipherSize(16)).toBe(32);
		expect(aesEcbEncrypt(samplePlain(16))).toHaveLength(cipherSize(16));
	});

	it('密钥不对时报解密失败，错误信息不含密钥', () => {
		const sample = createMediaSample();
		const wrongKey = Buffer.alloc(16, 9);
		let error: unknown;
		try {
			decryptMedia(sample.cipher, wrongKey);
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeInstanceOf(MediaError);
		expect((error as MediaError).kind).toBe('api');
		expect((error as MediaError).message).toMatch(/^解密失败：/);
		expect((error as MediaError).message).not.toContain(wrongKey.toString('hex'));
		expect((error as MediaError).message).not.toContain(wrongKey.toString('base64'));
	});

	it('密文长度不是 16 的倍数时报解密失败', () => {
		const sample = createMediaSample();
		expect(() => decryptMedia(sample.cipher.subarray(0, 1000), MEDIA_KEY)).toThrow(/^解密失败：/);
	});
});

describe('ClawBot 媒体：密钥解析', () => {
	it('16 字节原始密钥的 base64 直接使用', () => {
		expect(parseAesKey(rawKeyBase64())).toEqual(MEDIA_KEY);
	});

	it('32 位十六进制密钥字符串的 base64 按十六进制再解一次', () => {
		expect(parseAesKey(hexKeyBase64())).toEqual(MEDIA_KEY);
		const upper = Buffer.from(MEDIA_KEY.toString('hex').toUpperCase()).toString('base64');
		expect(parseAesKey(upper)).toEqual(MEDIA_KEY);
	});

	it.each([
		['24 字节', Buffer.alloc(24, 3).toString('base64')],
		['32 字节但不是十六进制', Buffer.from('zz'.repeat(16)).toString('base64')],
		['空字符串', ''],
		['不是 base64', '这不是密钥'],
	])('无法识别的密钥（%s）报错，错误信息不含密钥原文与解码结果', (_, aesKey) => {
		let error: unknown;
		try {
			parseAesKey(aesKey);
		} catch (caught) {
			error = caught;
		}
		expect(error).toBeInstanceOf(MediaError);
		expect((error as MediaError).kind).toBe('config');
		expect((error as MediaError).message).toBe('密钥格式无法识别');
		const decoded = Buffer.from(aesKey, 'base64');
		if (aesKey) expect((error as MediaError).message).not.toContain(aesKey);
		if (decoded.length) {
			expect((error as MediaError).message).not.toContain(decoded.toString('hex'));
			expect((error as MediaError).message).not.toContain(decoded.toString('ascii'));
		}
	});
});

describe('ClawBot 媒体：大小上限', () => {
	it('上限按密文放宽 16 字节', () => {
		expect(SIZE_SLACK_BYTES).toBe(16);
		expect(isOverLimit(1000 + 16, 1000)).toBe(false);
		expect(isOverLimit(1000 + 17, 1000)).toBe(true);
	});

	it('以 MB 显示大小，整数不带小数', () => {
		expect(formatMegabytes(30 * MB)).toBe('30 MB');
		expect(formatMegabytes(10.5 * MB)).toBe('10.5 MB');
		expect(formatMegabytes(100 * MB + 16)).toBe('100 MB');
	});
});

describe('ClawBot 媒体：CDN 地址', () => {
	it('下载时完整地址优先', () => {
		expect(buildDownloadUrl(cdnMedia({ full_url: SAMPLE_FULL_URL }))).toBe(SAMPLE_FULL_URL);
	});

	it('没有完整地址时回退到默认 CDN，加密参数经过 URL 编码', () => {
		expect(DEFAULT_CDN_BASE_URL).toBe(SAMPLE_CDN_BASE_URL);
		expect(buildDownloadUrl(cdnMedia())).toBe(
			`${SAMPLE_CDN_BASE_URL}/download?encrypted_query_param=abc%2B%2F%3D%26def%20ghi`,
		);
		expect(
			buildDownloadUrl({ encrypt_query_param: SAMPLE_QUERY_PARAM }, 'https://x.test/c2c'),
		).toBe(
			`https://x.test/c2c/download?encrypted_query_param=${encodeURIComponent(SAMPLE_QUERY_PARAM)}`,
		);
	});

	it('既没有完整地址也没有加密参数时报缺少下载地址', () => {
		expect(() => buildDownloadUrl({ aes_key: rawKeyBase64() })).toThrow(
			expect.objectContaining({ message: '缺少下载地址', kind: 'config' }),
		);
	});

	it('上传时完整地址优先，否则用默认 CDN 并编码上传参数与 filekey', () => {
		expect(buildUploadUrl({ upload_full_url: UPLOAD_URL, upload_param: 'p', filekey: 'k' })).toBe(
			UPLOAD_URL,
		);
		expect(buildUploadUrl({ upload_param: 'a+b/c=', filekey: 'k&1' })).toBe(
			`${SAMPLE_CDN_BASE_URL}/upload?encrypted_query_param=a%2Bb%2Fc%3D&filekey=k%261`,
		);
	});

	it('getuploadurl 没有返回上传地址时报接口错误', () => {
		expect(() => buildUploadUrl({ filekey: 'k' })).toThrow(
			expect.objectContaining({ kind: 'api', message: expect.stringContaining('getuploadurl') }),
		);
	});

	it('地址不是 HTTPS 或无法解析时报配置错误', () => {
		expect(() => assertHttpsUrl('https://cdn.example.com/x')).not.toThrow();
		expect(() => assertHttpsUrl('http://cdn.example.com/x')).toThrow(
			expect.objectContaining({ kind: 'config' }),
		);
		expect(() => assertHttpsUrl('not a url')).toThrow(expect.objectContaining({ kind: 'config' }));
	});
});

describe('ClawBot 媒体：限量下载', () => {
	beforeEach(() => {
		jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('返回下载到的原始字节，请求为不抛 HTTP 错误的流式 GET，且不带令牌与 iLink 请求头', async () => {
		const sample = createMediaSample();
		const { httpRequest } = createCdnHttpMock([
			{
				headers: { 'content-length': String(sample.cipher.length) },
				chunks: [{ data: sample.cipher.subarray(0, 500) }, { data: sample.cipher.subarray(500) }],
			},
		]);
		const result = await downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: 10 * MB });
		expect(result).toEqual(sample.cipher);
		expect(decryptMedia(result, sample.key)).toEqual(sample.plain);
		const request = requestAt(httpRequest);
		expect(request).toMatchObject({
			method: 'GET',
			url: DOWNLOAD_URL,
			encoding: 'stream',
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			disableFollowRedirect: true,
		});
		expect(request.abortSignal).toBeDefined();
		expectNoIlinkHeaders(request);
	});

	it('非 HTTPS 地址不发请求', async () => {
		const { httpRequest } = createCdnHttpMock([{ chunks: [] }]);
		const error = await rejectionOf(
			downloadCdnMedia(httpRequest, 'http://cdn.example.com/x', { maxBytes: MB }),
		);
		expect(error).toMatchObject({ kind: 'config' });
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('CDN 返回 404 时报下载失败并带状态码，销毁响应流', async () => {
		const { httpRequest, streams } = createCdnHttpMock([{ statusCode: 404, chunks: [] }]);
		const error = await rejectionOf(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		expect(error).toBeInstanceOf(MediaError);
		expect(error).toMatchObject({
			kind: 'api',
			status: 404,
			message: '下载失败：CDN 返回 HTTP 404',
		});
		expect(streams[0].body.destroyed).toBe(true);
	});

	it('CDN 返回 HTTP 302 时不跟随重定向，报下载失败且不读取响应体', async () => {
		const { httpRequest, streams } = createCdnHttpMock([
			{
				statusCode: 302,
				headers: { location: 'https://other.example.com/x' },
				chunks: [{ data: samplePlain(100) }],
			},
		]);
		const error = await rejectionOf(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		expect(error).toBeInstanceOf(MediaError);
		expect(error).toMatchObject({
			kind: 'api',
			status: 302,
			message: '下载失败：CDN 返回 HTTP 302',
		});
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect(requestAt(httpRequest).disableFollowRedirect).toBe(true);
		expect(streams[0].body.readableFlowing).toBeNull();
		expect(streams[0].body.listenerCount('data')).toBe(0);
		expect(streams[0].body.destroyed).toBe(true);
	});

	it('Content-Length 超限时不读取响应体，销毁流并说明大小与上限', async () => {
		const { httpRequest, streams } = createCdnHttpMock([
			{
				headers: { 'content-length': String(30 * MB) },
				chunks: [{ data: samplePlain(1000) }],
			},
		]);
		const error = await rejectionOf(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: 10 * MB }),
		);
		expect(error).toMatchObject({ kind: 'api', message: '文件大小 30 MB 超过上限 10 MB' });
		expect(streams[0].body.readableFlowing).toBeNull();
		expect(streams[0].body.listenerCount('data')).toBe(0);
		expect(streams[0].body.destroyed).toBe(true);
	});

	it('Content-Length 不超过放宽后的上限时正常下载', async () => {
		const { httpRequest } = createCdnHttpMock([
			{ headers: { 'content-length': '1016' }, chunks: [{ data: samplePlain(1016) }] },
		]);
		await expect(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: 1000 }),
		).resolves.toHaveLength(1016);
	});

	it('累计字节数超限时立即中断并销毁流，不再接收后续数据', async () => {
		const { httpRequest, streams } = createCdnHttpMock([
			{
				chunks: [
					{ data: samplePlain(600) },
					{ data: samplePlain(600), delayMs: 1000 },
					{ data: samplePlain(600), delayMs: 1000 },
				],
			},
		]);
		const state = track(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: 1000 }));
		await jest.advanceTimersByTimeAsync(1000);
		expect(state.error).toMatchObject({
			kind: 'api',
			message: expect.stringContaining('超过上限'),
		});
		expect(streams[0].body.destroyed).toBe(true);
		await jest.advanceTimersByTimeAsync(5000);
		expect(streams[0].pushedBytes).toBe(1200);
		expect(streams[0].ended).toBe(false);
	});

	it('收到响应头后连续 30 秒没有数据时中断请求', async () => {
		const { httpRequest, streams } = createCdnHttpMock([
			{
				chunks: [{ data: samplePlain(10) }, { data: samplePlain(10), delayMs: 60_000 }],
			},
		]);
		const state = track(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		await jest.advanceTimersByTimeAsync(DOWNLOAD_STALL_TIMEOUT_MS - 1);
		expect(state.settled).toBe(false);
		await jest.advanceTimersByTimeAsync(1);
		expect(state.error).toMatchObject({
			kind: 'api',
			message: '下载超时：连续 30 秒没有收到数据',
		});
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(streams[0].body.destroyed).toBe(true);
	});

	it('等待响应头超过 30 秒也按停滞中断', async () => {
		const { httpRequest } = createCdnHttpMock([{ hangHeaders: true }]);
		const state = track(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		await jest.advanceTimersByTimeAsync(DOWNLOAD_STALL_TIMEOUT_MS);
		expect(state.error).toMatchObject({ message: '下载超时：连续 30 秒没有收到数据' });
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
	});

	it('每收到数据就重置停滞计时，持续有数据的下载在 2 分钟时不被中断', async () => {
		const chunks = steadyChunks(12, 100, 10_000);
		const { httpRequest } = createCdnHttpMock([{ chunks }]);
		const state = track(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		await jest.advanceTimersByTimeAsync(119_000);
		expect(state.settled).toBe(false);
		await jest.advanceTimersByTimeAsync(1_000);
		expect(state.error).toBeUndefined();
		expect(state.value).toEqual(Buffer.concat(chunks.map((chunk) => chunk.data as Buffer)));
	});

	it('总时长超过 5 分钟时中断，即使一直有数据', async () => {
		const { httpRequest, streams } = createCdnHttpMock([{ chunks: steadyChunks(40, 10, 10_000) }]);
		const state = track(downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }));
		await jest.advanceTimersByTimeAsync(DOWNLOAD_TOTAL_TIMEOUT_MS - 1);
		expect(state.settled).toBe(false);
		await jest.advanceTimersByTimeAsync(1);
		expect(state.error).toMatchObject({ kind: 'api', message: '下载超时：超过 5 分钟' });
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(streams[0].body.destroyed).toBe(true);
	});

	it('中止信号取消正在读取的请求并销毁流', async () => {
		const external = new AbortController();
		const { httpRequest, streams } = createCdnHttpMock([
			{ chunks: [{ data: samplePlain(10) }], hang: true },
		]);
		const state = track(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB, signal: external.signal }),
		);
		await jest.advanceTimersByTimeAsync(1000);
		external.abort();
		await jest.advanceTimersByTimeAsync(0);
		expect(state.error).toBeInstanceOf(MediaAbortedError);
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(streams[0].body.destroyed).toBe(true);
		expect(getEventListeners(external.signal, 'abort')).toHaveLength(0);
	});

	it('等待响应头时中止，请求被取消', async () => {
		const external = new AbortController();
		const { httpRequest } = createCdnHttpMock([{ hangHeaders: true }]);
		const state = track(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB, signal: external.signal }),
		);
		await jest.advanceTimersByTimeAsync(10);
		external.abort();
		await jest.advanceTimersByTimeAsync(0);
		expect(state.error).toBeInstanceOf(MediaAbortedError);
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
	});

	it('信号已中止时不发请求', async () => {
		const external = new AbortController();
		external.abort();
		const { httpRequest } = createCdnHttpMock([{ chunks: [] }]);
		await expect(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB, signal: external.signal }),
		).rejects.toBeInstanceOf(MediaAbortedError);
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('网络错误按下载失败处理', async () => {
		const { httpRequest } = createCdnHttpMock([{ error: new Error('socket hang up') }]);
		await expect(
			downloadCdnMedia(httpRequest, DOWNLOAD_URL, { maxBytes: MB }),
		).rejects.toMatchObject({
			kind: 'api',
			message: '下载失败：socket hang up',
		});
	});

	it('结束后清理所有计时器与 abort 监听', async () => {
		const external = new AbortController();
		const { httpRequest } = createCdnHttpMock([
			{ chunks: [{ data: samplePlain(10) }] },
			{ statusCode: 500, chunks: [] },
			{ chunks: [{ data: samplePlain(2000) }] },
		]);
		const options = { maxBytes: 1000, signal: external.signal };
		await downloadCdnMedia(httpRequest, DOWNLOAD_URL, options);
		await rejectionOf(downloadCdnMedia(httpRequest, DOWNLOAD_URL, options));
		await rejectionOf(downloadCdnMedia(httpRequest, DOWNLOAD_URL, options));
		expect(getEventListeners(external.signal, 'abort')).toHaveLength(0);
		expect(jest.getTimerCount()).toBe(0);
	});
});

describe('ClawBot 媒体：上传', () => {
	const cipher = createMediaSample().cipher;
	const success = { statusCode: 200, headers: { 'x-encrypted-param': 'download-param' } };

	beforeEach(() => {
		jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('POST 密文并返回响应头 x-encrypted-param，请求不带令牌与 iLink 请求头', async () => {
		const { httpRequest } = createCdnHttpMock([success]);
		await expect(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher)).resolves.toBe('download-param');
		const request = requestAt(httpRequest);
		expect(request).toMatchObject({
			method: 'POST',
			url: UPLOAD_URL,
			headers: { 'Content-Type': 'application/octet-stream' },
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			disableFollowRedirect: true,
		});
		expect(request.body).toBe(cipher);
		expect(request.abortSignal).toBeDefined();
		expectNoIlinkHeaders(request);
	});

	it('非 HTTPS 地址不发请求', async () => {
		const { httpRequest } = createCdnHttpMock([success]);
		await expect(
			uploadCdnMedia(httpRequest, 'http://cdn.example.com/upload', cipher),
		).rejects.toMatchObject({ kind: 'config' });
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('4xx 只尝试 1 次，错误带状态码与 x-error-message', async () => {
		const { httpRequest } = createCdnHttpMock([
			{ statusCode: 400, headers: { 'x-error-message': 'invalid filekey' } },
			success,
		]);
		const error = await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		expect(error).toBeInstanceOf(MediaError);
		expect(error).toMatchObject({ kind: 'api', status: 400 });
		expect(error.message).toContain('HTTP 400');
		expect(error.message).toContain('invalid filekey');
		expect(httpRequest).toHaveBeenCalledTimes(1);
	});

	it('4xx 没有 x-error-message 时取响应体文本', async () => {
		const { httpRequest } = createCdnHttpMock([
			{ statusCode: 403, body: Buffer.from('forbidden by cdn') },
		]);
		const error = await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		expect(error).toMatchObject({ status: 403 });
		expect(error.message).toContain('forbidden by cdn');
		expect(httpRequest).toHaveBeenCalledTimes(1);
	});

	it.each([
		['超过 200 个字符时截断并加省略号', 'x'.repeat(150) + '拒'.repeat(100), true],
		['恰好 200 个字符时不截断', 'x'.repeat(100) + '拒'.repeat(100), false],
	])('4xx 响应体文本%s', async (_, text, truncated) => {
		const { httpRequest } = createCdnHttpMock([{ statusCode: 403, body: Buffer.from(text) }]);
		const error = await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		const detail = truncated ? `${Array.from(text).slice(0, 200).join('')}…` : text;
		expect(error.message).toBe(`上传失败：CDN 返回 HTTP 403，${detail}`);
	});

	it('HTTP 302 不跟随重定向，按其他失败重试', async () => {
		const { httpRequest } = createCdnHttpMock([
			{ statusCode: 302, headers: { location: 'https://other.example.com/x' } },
			success,
		]);
		await expect(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher)).resolves.toBe('download-param');
		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(requestAt(httpRequest, 0).disableFollowRedirect).toBe(true);
		expect(requestAt(httpRequest, 1).disableFollowRedirect).toBe(true);
	});

	it('5xx 后立即重试并成功', async () => {
		const { httpRequest } = createCdnHttpMock([{ statusCode: 500 }, success]);
		await expect(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher)).resolves.toBe('download-param');
		expect(httpRequest).toHaveBeenCalledTimes(2);
	});

	it('单次尝试超过 5 分钟按超时计入重试', async () => {
		const { httpRequest } = createCdnHttpMock([{ hangHeaders: true }, success]);
		const state = track(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		await jest.advanceTimersByTimeAsync(UPLOAD_ATTEMPT_TIMEOUT_MS - 1);
		expect(httpRequest).toHaveBeenCalledTimes(1);
		await jest.advanceTimersByTimeAsync(1);
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(state.value).toBe('download-param');
	});

	it('连续 3 次失败后报错，带最后一次的原因与状态码', async () => {
		const { httpRequest } = createCdnHttpMock(
			[
				{ statusCode: 500 },
				{ statusCode: 502 },
				{ statusCode: 503, headers: { 'x-error-message': 'busy' } },
			],
			success,
		);
		const error = await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		expect(error).toMatchObject({ kind: 'api', status: 503 });
		expect(error.message).toContain('HTTP 503');
		expect(error.message).toContain('busy');
		expect(error.message).toContain(`${UPLOAD_MAX_ATTEMPTS} 次`);
		expect(httpRequest).toHaveBeenCalledTimes(UPLOAD_MAX_ATTEMPTS);
	});

	it('HTTP 200 但缺少 x-encrypted-param 视为失败并重试', async () => {
		const { httpRequest } = createCdnHttpMock([{ statusCode: 200 }, success]);
		await expect(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher)).resolves.toBe('download-param');
		expect(httpRequest).toHaveBeenCalledTimes(2);
	});

	it('每次都缺少 x-encrypted-param 时重试耗尽后报错', async () => {
		const { httpRequest } = createCdnHttpMock([], { statusCode: 200 });
		const error = await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher));
		expect(error).toMatchObject({ kind: 'api', status: 200 });
		expect(error.message).toContain('x-encrypted-param');
		expect(httpRequest).toHaveBeenCalledTimes(UPLOAD_MAX_ATTEMPTS);
	});

	it('网络错误计入重试', async () => {
		const { httpRequest } = createCdnHttpMock([{ error: new Error('ECONNRESET') }, success]);
		await expect(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher)).resolves.toBe('download-param');
		expect(httpRequest).toHaveBeenCalledTimes(2);
	});

	it('中止信号取消请求且不再重试', async () => {
		const external = new AbortController();
		const { httpRequest } = createCdnHttpMock([{ hangHeaders: true }], success);
		const state = track(
			uploadCdnMedia(httpRequest, UPLOAD_URL, cipher, { signal: external.signal }),
		);
		await jest.advanceTimersByTimeAsync(1000);
		external.abort();
		await jest.advanceTimersByTimeAsync(0);
		expect(state.error).toBeInstanceOf(MediaAbortedError);
		expect((requestAt(httpRequest).abortSignal as AbortSignal).aborted).toBe(true);
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect(getEventListeners(external.signal, 'abort')).toHaveLength(0);
	});

	it('结束后清理计时器与 abort 监听', async () => {
		const external = new AbortController();
		const { httpRequest } = createCdnHttpMock([{ statusCode: 500 }, { statusCode: 400 }, success]);
		await rejectionOf(uploadCdnMedia(httpRequest, UPLOAD_URL, cipher, { signal: external.signal }));
		await uploadCdnMedia(httpRequest, UPLOAD_URL, cipher, { signal: external.signal });
		expect(getEventListeners(external.signal, 'abort')).toHaveLength(0);
		expect(jest.getTimerCount()).toBe(0);
	});
});
