import { parse } from 'path';
import {
	IBinaryData,
	IDataObject,
	IHttpRequestOptions,
	ITriggerFunctions,
	WorkflowExecuteMode,
} from 'n8n-workflow';
import { createObservableObject } from './fakeObservableObject';

/** 一次编排好的 HTTP 响应：返回响应体、抛错、挂起直到中止或超时，可选延迟。 */
export type ScriptedResponse =
	| { body: unknown; delayMs?: number }
	| { error: Error; delayMs?: number }
	| { hang: true };

/** 工作流静态数据，按 node 与 global 分开，跨 Trigger 实例共享即可模拟重新创建；root 为带修改标记的根对象。 */
export interface FakeStaticData {
	node: IDataObject;
	global: IDataObject;
	root?: IDataObject;
}

/** 伪造 Trigger 上下文的构造参数。 */
export interface FakeTriggerOptions {
	parameters?: IDataObject;
	credentials?: Record<string, IDataObject>;
	credentialId?: string;
	mode?: WorkflowExecuteMode;
	staticData?: FakeStaticData;
	responses?: Record<string, ScriptedResponse[]>;
	fallback?: Record<string, ScriptedResponse>;
	workflowId?: string;
	nodeId?: string;
	cdnRequest?: (options: IHttpRequestOptions) => Promise<unknown>;
}

/** 按扩展名推断 MIME 类型的对照表。 */
const MIME_BY_EXTENSION: Record<string, string> = {
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	png: 'image/png',
	gif: 'image/gif',
	webp: 'image/webp',
	pdf: 'application/pdf',
	txt: 'text/plain',
	mp4: 'video/mp4',
};

/** MIME 类型对应的默认扩展名。 */
const EXTENSION_BY_MIME: Record<string, string> = {
	'image/jpeg': 'jpeg',
	'image/png': 'png',
	'image/gif': 'gif',
	'image/webp': 'webp',
	'application/pdf': 'pdf',
	'text/plain': 'txt',
	'video/mp4': 'mp4',
};

/** 按文件头识别常见类型，返回 MIME 类型与扩展名。 */
const sniffFileType = (buffer: Buffer): { mime: string; ext: string } | undefined => {
	if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
		return { mime: 'image/jpeg', ext: 'jpg' };
	}
	if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
		return { mime: 'image/png', ext: 'png' };
	}
	if (buffer.subarray(0, 4).toString('latin1') === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
	if (
		buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
		buffer.subarray(8, 12).toString('latin1') === 'WEBP'
	) {
		return { mime: 'image/webp', ext: 'webp' };
	}
	if (buffer.subarray(0, 4).toString('latin1') === '%PDF') {
		return { mime: 'application/pdf', ext: 'pdf' };
	}
	return undefined;
};

/** 仿照 n8n 的 prepareBinaryData 识别 MIME 类型，并以 path.parse 拆分文件路径为 directory 与 fileName。 */
export const fakePrepareBinaryData = async (
	buffer: Buffer,
	filePath?: string,
	mimeType?: string,
): Promise<IBinaryData> => {
	let mime = mimeType;
	let fileExtension: string | undefined;
	if (!mime && filePath) {
		mime = MIME_BY_EXTENSION[filePath.split('.').pop()?.toLowerCase() ?? ''];
	}
	if (!mime) {
		const sniffed = sniffFileType(buffer);
		if (sniffed) {
			mime = sniffed.mime;
			fileExtension = sniffed.ext;
		}
	}
	if (!fileExtension && mime) fileExtension = EXTENSION_BY_MIME[mime];
	const data: IBinaryData = {
		data: buffer.toString('base64'),
		mimeType: mime ?? 'text/plain',
		fileExtension,
		fileSize: String(buffer.length),
	};
	if (filePath) {
		const parts = parse(filePath);
		if (parts.dir !== '') data.directory = parts.dir;
		data.fileName = parts.base;
		const extension = parts.ext.slice(1);
		if (extension) data.fileExtension = extension;
	}
	return data;
};

/** 返回新的空静态数据，结构仿照 n8n 以 ObservableObject 包装的工作流静态数据。 */
export const createStaticData = (): FakeStaticData => {
	const root = createObservableObject({}, undefined, { ignoreEmptyOnFirstChild: true });
	const node = createObservableObject({}, root);
	const global = createObservableObject({}, root);
	root['node:Wechat ClawBot Trigger'] = node;
	root.global = global;
	root.__dataChanged = false;
	return { node, global, root };
};

/** 把对象序列化为接口返回的原始字节，字符串原样转为字节。 */
export const rawBody = (body: unknown): Buffer =>
	Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');

/** setTimeout 允许的最长等待（毫秒）。 */
const MAX_TIMER_MS = 2_147_483_647;

/** 未编排时各路径的默认响应：长轮询挂起，其他接口返回 ret 0。 */
const DEFAULT_FALLBACK: Record<string, ScriptedResponse> = {
	'/ilink/bot/getupdates': { hang: true },
};

/** 构造请求被中止时抛出的错误。 */
const canceledError = () => Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });

/** 构造客户端超时抛出的错误。 */
const timeoutError = (timeout: number) =>
	Object.assign(new Error(`timeout of ${timeout}ms exceeded`), { code: 'ECONNABORTED' });

/** 等待指定毫秒数，期间信号中止时以中止错误结束。 */
const delayOrAbort = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) return reject(canceledError());
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				reject(canceledError());
			},
			{ once: true },
		);
	});

/** 按编排结果执行一次请求：延迟、挂起直到中止或超时，然后返回或抛错。 */
const play = async (script: ScriptedResponse, options: IHttpRequestOptions) => {
	const signal = options.abortSignal as AbortSignal | undefined;
	if ('hang' in script) {
		const timeout = options.timeout ?? 0;
		if (timeout > 0) {
			await delayOrAbort(timeout, signal);
			throw timeoutError(timeout);
		}
		await delayOrAbort(MAX_TIMER_MS, signal);
		throw canceledError();
	}
	if (script.delayMs) await delayOrAbort(script.delayMs, signal);
	else if (signal?.aborted) throw canceledError();
	if ('error' in script) throw script.error;
	return rawBody(script.body);
};

/** 返回伪造的 ITriggerFunctions、各 mock 与静态数据，以及模拟激活结束、此后读取参数即抛错的 markActivated。 */
export const createFakeTriggerContext = (options: FakeTriggerOptions = {}) => {
	const {
		parameters = {},
		credentials = {},
		credentialId,
		mode = 'trigger',
		staticData = createStaticData(),
		responses = {},
	} = options;
	const fallback = { ...DEFAULT_FALLBACK, ...options.fallback };
	const queues: Record<string, ScriptedResponse[]> = Object.fromEntries(
		Object.entries(responses).map(([url, list]) => [url, [...list]]),
	);
	const node = {
		id: options.nodeId ?? 'trigger-id',
		name: 'Wechat ClawBot Trigger',
		type: 'n8n-nodes-wechat.wechatClawBotTrigger',
		typeVersion: 1,
		position: [0, 0] as [number, number],
		parameters,
		credentials: Object.keys(credentials).reduce(
			(p, c) => ({ ...p, [c]: { id: credentialId ?? `${c}-id`, name: `${c}-name` } }),
			{},
		),
	};
	const httpRequest = jest.fn(async (request: IHttpRequestOptions) => {
		const url = request.url;
		if (options.cdnRequest && /^https?:\/\//.test(url)) return await options.cdnRequest(request);
		const script = queues[url]?.shift() ?? fallback[url] ?? { body: { ret: 0 } };
		return await play(script, request);
	});
	const httpRequestWithAuthentication = jest.fn(async () => {
		throw new Error(
			'n8n 只在激活期间持有表达式引擎，Trigger 的后台请求不能使用 httpRequestWithAuthentication',
		);
	});
	const prepareBinaryData = jest.fn(fakePrepareBinaryData);
	const emit = jest.fn();
	const emitError = jest.fn();
	const logger = { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() };
	let activated = false;
	const markActivated = () => {
		activated = true;
	};
	const ctx = {
		getNode: () => node,
		getMode: () => mode,
		getActivationMode: () => 'activate',
		getNodeParameter: jest.fn((name: string, fallbackValue?: unknown) => {
			if (activated) {
				throw new Error(`trigger() 返回后不能再读取参数 ${name}，n8n 2.x 激活结束后无法求值表达式`);
			}
			if (name in parameters) return parameters[name];
			if (fallbackValue !== undefined) return fallbackValue;
			throw new Error(`未定义的参数 ${name}`);
		}),
		getCredentials: jest.fn(async (type: string) => {
			if (!credentials[type]) throw new Error(`未配置凭证 ${type}`);
			return credentials[type];
		}),
		getWorkflowStaticData: jest.fn((type: string) =>
			type === 'node' ? staticData.node : staticData.global,
		),
		...('workflowId' in options
			? { getWorkflow: () => ({ id: options.workflowId, active: true }) }
			: {}),
		emit,
		emitError,
		logger,
		helpers: { httpRequest, httpRequestWithAuthentication, prepareBinaryData },
	} as unknown as ITriggerFunctions;
	const requestsTo = (url: string): IHttpRequestOptions[] =>
		httpRequest.mock.calls.map(([request]) => request).filter((request) => request.url === url);
	return {
		ctx,
		emit,
		emitError,
		httpRequest,
		prepareBinaryData,
		logger,
		staticData,
		requestsTo,
		markActivated,
	};
};
