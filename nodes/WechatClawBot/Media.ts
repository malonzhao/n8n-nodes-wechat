import { createCipheriv, createDecipheriv } from 'crypto';
import type { Readable } from 'stream';
import type { IHttpRequestOptions } from 'n8n-workflow';

/** 服务端没有下发完整地址时使用的默认 CDN 地址。 */
export const DEFAULT_CDN_BASE_URL = 'https://novac2c.cdn.weixin.qq.com/c2c';

/** 下载时连续没有收到数据的最长时长（毫秒）。 */
export const DOWNLOAD_STALL_TIMEOUT_MS = 30_000;

/** 单次下载的总时限（毫秒）。 */
export const DOWNLOAD_TOTAL_TIMEOUT_MS = 5 * 60_000;

/** 每次上传尝试的时限（毫秒）。 */
export const UPLOAD_ATTEMPT_TIMEOUT_MS = 5 * 60_000;

/** 上传的最多尝试次数。 */
export const UPLOAD_MAX_ATTEMPTS = 3;

/** 比较文件大小上限时按密文放宽的字节数。 */
export const SIZE_SLACK_BYTES = 16;

/** 媒体加解密使用的算法。 */
const CIPHER_ALGORITHM = 'aes-128-ecb';

/** AES-128 密钥的字节数。 */
const KEY_BYTES = 16;

/** 1 MB 对应的字节数。 */
const MEGABYTE = 1024 * 1024;

/** 上传失败说明中响应体文本的最多字符数。 */
const ERROR_DETAIL_MAX_CHARS = 200;

/** 媒体处理失败的错误，message 为面向用户的中文说明，kind 区分接口失败与配置问题。 */
export class MediaError extends Error {
	readonly kind: 'api' | 'config';

	readonly status?: number;

	constructor(message: string, kind: 'api' | 'config', status?: number) {
		super(message);
		this.name = 'MediaError';
		this.kind = kind;
		if (status !== undefined) this.status = status;
	}
}

/** 外部中止信号打断下载或上传时抛出的错误。 */
export class MediaAbortedError extends Error {
	constructor() {
		super('媒体传输已取消');
		this.name = 'MediaAbortedError';
	}
}

/** CDN 媒体引用，字段与接口的 CDNMedia 一致。 */
export interface CdnMediaRef {
	encrypt_query_param?: string;
	aes_key?: string;
	encrypt_type?: number;
	full_url?: string;
}

/** 发起 HTTP 请求的函数，调用方传入 helpers.httpRequest 的绑定函数。 */
export type HttpRequestFn = (options: IHttpRequestOptions) => Promise<unknown>;

/** 以 returnFullResponse 取得的响应。 */
interface FullResponse {
	statusCode?: number;
	headers?: Record<string, unknown>;
	body?: unknown;
}

/** 用 AES-128-ECB（PKCS#7 填充）加密明文。 */
export const encryptMedia = (plain: Buffer, key: Buffer): Buffer => {
	const cipher = createCipheriv(CIPHER_ALGORITHM, key, null);
	return Buffer.concat([cipher.update(plain), cipher.final()]);
};

/** 用 AES-128-ECB（PKCS#7 填充）解密密文，失败时抛出 MediaError。 */
export const decryptMedia = (cipher: Buffer, key: Buffer): Buffer => {
	let plain: Buffer | undefined;
	let reason = '';
	try {
		const decipher = createDecipheriv(CIPHER_ALGORITHM, key, null);
		plain = Buffer.concat([decipher.update(cipher), decipher.final()]);
	} catch (error) {
		reason = (error as Error).message;
	}
	if (!plain) throw new MediaError(`解密失败：${reason}`, 'api');
	return plain;
};

/** 返回明文加密后的密文字节数。 */
export const cipherSize = (plainSize: number): number => Math.ceil((plainSize + 1) / 16) * 16;

/** 把接口中的 aes_key 解析为 16 字节密钥，兼容原始密钥与十六进制字符串两种 base64 编码。 */
export const parseAesKey = (aesKey: string): Buffer => {
	const decoded = Buffer.from(String(aesKey ?? '').trim(), 'base64');
	if (decoded.length === KEY_BYTES) return decoded;
	if (decoded.length === KEY_BYTES * 2) {
		const text = decoded.toString('ascii');
		if (/^[0-9a-fA-F]{32}$/.test(text)) return Buffer.from(text, 'hex');
	}
	throw new MediaError('密钥格式无法识别', 'config');
};

/** 判断字节数是否超过上限，上限按密文放宽 SIZE_SLACK_BYTES。 */
export const isOverLimit = (bytes: number, maxBytes: number): boolean =>
	bytes > maxBytes + SIZE_SLACK_BYTES;

/** 把字节数格式化为 MB，整数不带小数，否则保留 1 位小数。 */
export const formatMegabytes = (bytes: number): string => {
	const value = Math.round((bytes / MEGABYTE) * 10) / 10;
	return Number.isInteger(value) ? `${value} MB` : `${value.toFixed(1)} MB`;
};

/** 返回媒体的下载地址，完整地址优先，否则用 CDN 地址与加密参数构造。 */
export const buildDownloadUrl = (
	media: CdnMediaRef,
	cdnBaseUrl: string = DEFAULT_CDN_BASE_URL,
): string => {
	const fullUrl = media.full_url?.trim();
	if (fullUrl) return fullUrl;
	if (media.encrypt_query_param) {
		return `${cdnBaseUrl}/download?encrypted_query_param=${encodeURIComponent(media.encrypt_query_param)}`;
	}
	throw new MediaError('缺少下载地址', 'config');
};

/** 返回上传地址，完整地址优先，否则用 CDN 地址、上传参数与 filekey 构造。 */
export const buildUploadUrl = (
	params: { upload_full_url?: string; upload_param?: string; filekey: string },
	cdnBaseUrl: string = DEFAULT_CDN_BASE_URL,
): string => {
	const fullUrl = params.upload_full_url?.trim();
	if (fullUrl) return fullUrl;
	if (params.upload_param) {
		return `${cdnBaseUrl}/upload?encrypted_query_param=${encodeURIComponent(params.upload_param)}&filekey=${encodeURIComponent(params.filekey)}`;
	}
	throw new MediaError(
		'申请上传地址失败：getuploadurl 没有返回 upload_full_url 或 upload_param',
		'api',
	);
};

/** 检查地址为 HTTPS，无法解析或协议不是 https: 时抛出 MediaError。 */
export const assertHttpsUrl = (url: string): void => {
	let protocol: string | undefined;
	try {
		protocol = new URL(url).protocol;
	} catch {
		protocol = undefined;
	}
	if (protocol === undefined) throw new MediaError('CDN 地址无法解析', 'config');
	if (protocol !== 'https:') throw new MediaError('CDN 地址不是 HTTPS', 'config');
};

/** 不区分大小写地读取响应头，多个取值时取第一个。 */
const readHeader = (headers: Record<string, unknown> | undefined, name: string): string => {
	if (!headers) return '';
	const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
	const value = key === undefined ? undefined : headers[key];
	const first = Array.isArray(value) ? value[0] : value;
	return first === undefined || first === null ? '' : String(first).trim();
};

/** 把响应体转为去掉首尾空白的文本。 */
const bodyText = (body: unknown): string => {
	if (body === undefined || body === null) return '';
	if (typeof body === 'string') return body.trim();
	if (Buffer.isBuffer(body)) return body.toString('utf8').trim();
	if (body instanceof ArrayBuffer) return Buffer.from(body).toString('utf8').trim();
	if (ArrayBuffer.isView(body)) {
		return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8').trim();
	}
	return JSON.stringify(body);
};

/** 把文本截断到 ERROR_DETAIL_MAX_CHARS 个字符，超出时末尾加省略号。 */
const truncateDetail = (text: string): string => {
	const chars = Array.from(text);
	return chars.length > ERROR_DETAIL_MAX_CHARS
		? `${chars.slice(0, ERROR_DETAIL_MAX_CHARS).join('')}…`
		: text;
};

/** 判断状态码是否为 2xx。 */
const isSuccessStatus = (status: number | undefined): boolean =>
	status !== undefined && status >= 200 && status < 300;

/** 销毁可能存在的响应流，忽略不是流的响应体。 */
const destroyBody = (body: unknown): void => {
	const stream = body as Readable | undefined;
	if (stream && typeof stream.destroy === 'function' && !stream.destroyed) stream.destroy();
};

/** 构造文件超过大小上限的错误。 */
const sizeLimitError = (maxBytes: number, bytes?: number): MediaError =>
	new MediaError(
		bytes === undefined
			? `文件大小超过上限 ${formatMegabytes(maxBytes)}`
			: `文件大小 ${formatMegabytes(bytes)} 超过上限 ${formatMegabytes(maxBytes)}`,
		'api',
	);

/** 读取响应流直到结束，每收到数据调用 onData，累计超过上限时销毁流并以大小错误结束。 */
const readBody = async (body: Readable, maxBytes: number, onData: () => void): Promise<Buffer> =>
	await new Promise<Buffer>((resolve, reject) => {
		const chunks: Buffer[] = [];
		let received = 0;
		let settled = false;
		const settle = (error?: Error) => {
			if (settled) return;
			settled = true;
			body.off('data', onChunk);
			body.off('end', onEnd);
			body.off('error', onError);
			body.off('close', onClose);
			if (error) reject(error);
			else resolve(Buffer.concat(chunks, received));
		};
		const onChunk = (chunk: Buffer | string) => {
			const data = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
			received += data.length;
			if (isOverLimit(received, maxBytes)) {
				settle(sizeLimitError(maxBytes));
				body.destroy();
				return;
			}
			chunks.push(data);
			onData();
		};
		const onEnd = () => settle();
		const onError = (error: Error) => settle(new MediaError(`下载失败：${error.message}`, 'api'));
		const onClose = () => settle(new MediaError('下载失败：连接在传输完成前关闭', 'api'));
		body.on('data', onChunk);
		body.once('end', onEnd);
		body.once('error', onError);
		body.once('close', onClose);
	});

/** 限量限时地从 CDN 下载媒体，返回下载到的原始字节，不负责解密。 */
export const downloadCdnMedia = async (
	httpRequest: HttpRequestFn,
	url: string,
	options: { maxBytes: number; signal?: AbortSignal },
): Promise<Buffer> => {
	const { maxBytes, signal } = options;
	assertHttpsUrl(url);
	if (signal?.aborted) throw new MediaAbortedError();
	const controller = new AbortController();
	let failure: Error | undefined;
	let body: unknown;
	let rejectInterrupted: (error: Error) => void = () => undefined;
	const interrupted = new Promise<never>((_, reject) => {
		rejectInterrupted = reject;
	});
	interrupted.catch(() => undefined);
	const interrupt = (error: Error) => {
		if (failure) return;
		failure = error;
		controller.abort();
		destroyBody(body);
		rejectInterrupted(error);
	};
	let stallTimer: ReturnType<typeof setTimeout> | undefined;
	const resetStall = () => {
		if (stallTimer !== undefined) clearTimeout(stallTimer);
		stallTimer = setTimeout(
			() =>
				interrupt(
					new MediaError(
						`下载超时：连续 ${DOWNLOAD_STALL_TIMEOUT_MS / 1000} 秒没有收到数据`,
						'api',
					),
				),
			DOWNLOAD_STALL_TIMEOUT_MS,
		);
	};
	const totalTimer = setTimeout(
		() =>
			interrupt(new MediaError(`下载超时：超过 ${DOWNLOAD_TOTAL_TIMEOUT_MS / 60_000} 分钟`, 'api')),
		DOWNLOAD_TOTAL_TIMEOUT_MS,
	);
	const onAbort = () => interrupt(new MediaAbortedError());
	signal?.addEventListener('abort', onAbort, { once: true });
	resetStall();
	const request = Promise.resolve().then(
		async () =>
			await httpRequest({
				method: 'GET',
				url,
				encoding: 'stream',
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
				disableFollowRedirect: true,
				abortSignal: controller.signal,
			}),
	);
	request.then(
		(response) => {
			if (failure) destroyBody((response as FullResponse | undefined)?.body);
		},
		() => undefined,
	);
	let caught: unknown;
	try {
		const response = (await Promise.race([request, interrupted])) as FullResponse;
		body = response?.body;
		resetStall();
		const status = response?.statusCode;
		if (!isSuccessStatus(status)) {
			throw new MediaError(`下载失败：CDN 返回 HTTP ${status ?? '未知状态'}`, 'api', status);
		}
		const contentLength = readHeader(response.headers, 'content-length');
		const declared = contentLength ? Number(contentLength) : NaN;
		if (Number.isFinite(declared) && isOverLimit(declared, maxBytes)) {
			throw sizeLimitError(maxBytes, declared);
		}
		if (!body || typeof (body as Readable).on !== 'function') {
			throw new MediaError('下载失败：CDN 响应不是数据流', 'api');
		}
		return await Promise.race([readBody(body as Readable, maxBytes, resetStall), interrupted]);
	} catch (error) {
		caught = error;
	} finally {
		if (stallTimer !== undefined) clearTimeout(stallTimer);
		clearTimeout(totalTimer);
		signal?.removeEventListener('abort', onAbort);
		destroyBody(body);
	}
	if (failure) throw failure;
	if (caught instanceof MediaError || caught instanceof MediaAbortedError) throw caught;
	throw new MediaError(`下载失败：${(caught as Error).message}`, 'api');
};

/** 一次上传尝试的结果：成功时带下载参数，失败时带原因、状态码与是否可以重试。 */
type UploadAttempt =
	| { ok: true; param: string }
	| { ok: false; reason: string; status?: number; retryable: boolean };

/** 发起一次限时的上传尝试，以结果返回成功或失败原因，不抛出错误。 */
const attemptUpload = async (
	httpRequest: HttpRequestFn,
	url: string,
	cipher: Buffer,
	signal: AbortSignal | undefined,
): Promise<UploadAttempt> => {
	const controller = new AbortController();
	let timedOut = false;
	const onAbort = () => controller.abort();
	signal?.addEventListener('abort', onAbort, { once: true });
	const timer = setTimeout(() => {
		timedOut = true;
		controller.abort();
	}, UPLOAD_ATTEMPT_TIMEOUT_MS);
	let rejectInterrupted: (error: Error) => void = () => undefined;
	const interrupted = new Promise<never>((_, reject) => {
		rejectInterrupted = reject;
	});
	interrupted.catch(() => undefined);
	controller.signal.addEventListener('abort', () => rejectInterrupted(new Error('aborted')), {
		once: true,
	});
	try {
		const request = Promise.resolve().then(
			async () =>
				await httpRequest({
					method: 'POST',
					url,
					body: cipher,
					headers: { 'Content-Type': 'application/octet-stream' },
					encoding: 'arraybuffer',
					returnFullResponse: true,
					ignoreHttpStatusErrors: true,
					disableFollowRedirect: true,
					abortSignal: controller.signal,
				}),
		);
		request.catch(() => undefined);
		const response = (await Promise.race([request, interrupted])) as FullResponse;
		const status = response?.statusCode;
		const param = readHeader(response?.headers, 'x-encrypted-param');
		if (status === 200 && param) return { ok: true, param };
		if (status === 200) {
			return { ok: false, reason: 'CDN 响应缺少 x-encrypted-param', status, retryable: true };
		}
		const detail =
			readHeader(response?.headers, 'x-error-message') || truncateDetail(bodyText(response?.body));
		const reason = `CDN 返回 HTTP ${status ?? '未知状态'}${detail ? `，${detail}` : ''}`;
		const retryable = !(status !== undefined && status >= 400 && status < 500);
		return { ok: false, reason, status, retryable };
	} catch (error) {
		if (timedOut) {
			return {
				ok: false,
				reason: `超过 ${UPLOAD_ATTEMPT_TIMEOUT_MS / 60_000} 分钟没有完成`,
				retryable: true,
			};
		}
		return { ok: false, reason: (error as Error).message, retryable: true };
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', onAbort);
	}
};

/** 把密文上传到 CDN，返回响应头 x-encrypted-param；4xx 立即失败，其他失败最多共尝试 UPLOAD_MAX_ATTEMPTS 次。 */
export const uploadCdnMedia = async (
	httpRequest: HttpRequestFn,
	url: string,
	cipher: Buffer,
	options: { signal?: AbortSignal } = {},
): Promise<string> => {
	const { signal } = options;
	assertHttpsUrl(url);
	let last: Extract<UploadAttempt, { ok: false }> | undefined;
	for (let attempt = 1; attempt <= UPLOAD_MAX_ATTEMPTS; attempt++) {
		if (signal?.aborted) throw new MediaAbortedError();
		const result = await attemptUpload(httpRequest, url, cipher, signal);
		if (signal?.aborted) throw new MediaAbortedError();
		if (result.ok) return result.param;
		if (!result.retryable) {
			throw new MediaError(`上传失败：${result.reason}`, 'api', result.status);
		}
		last = result;
	}
	throw new MediaError(
		`上传失败：${last?.reason ?? '未知原因'}（已尝试 ${UPLOAD_MAX_ATTEMPTS} 次）`,
		'api',
		last?.status,
	);
};
