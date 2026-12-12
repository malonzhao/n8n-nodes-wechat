import {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	NodeTypeAndVersion,
} from 'n8n-workflow';

/** 伪造执行上下文的构造参数。 */
export interface FakeContextOptions {
	parameters?: IDataObject;
	itemParameters?: IDataObject[];
	items?: INodeExecutionData[];
	credentials?: Record<string, IDataObject>;
	continueOnFail?: boolean;
	httpRequestWithAuthentication?: jest.Mock;
	httpRequest?: jest.Mock;
	parentNodes?: NodeTypeAndVersion[];
	expressionValues?: Record<string, unknown>;
	typeVersion?: number;
	nodeName?: string;
	nodeType?: string;
	cancelSignal?: AbortSignal;
}

/** 返回伪造上下文以及其中的 HTTP mock。 */
export const createFakeContext = (options: FakeContextOptions = {}) => {
	const {
		parameters = {},
		itemParameters = [],
		items = [{ json: {} }] as INodeExecutionData[],
		credentials = {},
		continueOnFail = false,
		parentNodes = [],
		expressionValues = {},
		typeVersion = 1,
		nodeName = 'Wechat WeCom',
		nodeType = 'n8n-nodes-wechat.wechatWeCom',
	} = options;
	const evaluateExpression = jest.fn((expression: string) => {
		if (!(expression in expressionValues)) throw new Error(`未定义的表达式 ${expression}`);
		return expressionValues[expression];
	});
	const httpRequestWithAuthentication = options.httpRequestWithAuthentication ?? jest.fn();
	const httpRequest = options.httpRequest ?? jest.fn();
	const sendResponse = jest.fn();
	const logger = { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() };
	const getParentNodes = jest.fn(() => parentNodes);
	const node = {
		id: 'node-id',
		name: nodeName,
		type: nodeType,
		typeVersion,
		position: [0, 0] as [number, number],
		parameters: { ...parameters, ...Object.assign({}, ...itemParameters) },
		credentials: Object.keys(credentials).reduce(
			(p, c) => ({ ...p, [c]: { id: `${c}-id`, name: `${c}-name` } }),
			{},
		),
	};
	const getNodeParameter = jest.fn((name: string, itemIndex: number, fallback?: unknown) => {
		const scoped = itemParameters[itemIndex] ?? {};
		if (name in scoped) return scoped[name];
		if (name in parameters) return parameters[name];
		if (fallback !== undefined) return fallback;
		throw new Error(`未定义的参数 ${name}`);
	});
	const findBinary = (itemIndex: number, field: string) => {
		const binary = items[itemIndex]?.binary?.[field];
		if (!binary) throw new Error(`No binary data property "${field}" exists on item!`);
		return binary;
	};
	const ctx = {
		getNode: () => node,
		getInputData: () => items,
		getNodeParameter,
		getCredentials: jest.fn(async (type: string) => {
			if (!credentials[type]) throw new Error(`未配置凭证 ${type}`);
			return credentials[type];
		}),
		continueOnFail: () => continueOnFail,
		getExecutionCancelSignal: () => options.cancelSignal,
		getParentNodes,
		sendResponse,
		evaluateExpression,
		logger,
		helpers: {
			httpRequestWithAuthentication,
			httpRequest,
			returnJsonArray: (data: IDataObject | IDataObject[]) =>
				(Array.isArray(data) ? data : [data]).map((entry) =>
					entry?.json ? { ...entry, json: entry.json } : { json: entry },
				),
			prepareBinaryData: jest.fn(async (buffer: Buffer, fileName?: string, mimeType?: string) => ({
				data: buffer.toString('base64'),
				fileName,
				mimeType,
			})),
			assertBinaryData: jest.fn((itemIndex: number, field: string) => findBinary(itemIndex, field)),
			getBinaryDataBuffer: jest.fn(async (itemIndex: number, field: string) =>
				Buffer.from(findBinary(itemIndex, field).data, 'base64'),
			),
		},
	} as unknown as IExecuteFunctions;
	return {
		ctx,
		httpRequestWithAuthentication,
		httpRequest,
		getNodeParameter,
		sendResponse,
		getParentNodes,
		evaluateExpression,
		logger,
	};
};

/** 构造 returnFullResponse 形态的 JSON 响应。 */
export const fullResponse = (json: IDataObject, headers: IDataObject = {}) => ({
	statusCode: 200,
	headers,
	body: Buffer.from(JSON.stringify(json)),
});

/** 构造携带二进制字段的输入 item。 */
export const binaryItem = (
	field: string,
	buffer: Buffer,
	meta: { fileName?: string; mimeType?: string; fileExtension?: string } = {},
): INodeExecutionData => ({
	json: {},
	binary: {
		[field]: {
			data: buffer.toString('base64'),
			mimeType: meta.mimeType ?? 'application/octet-stream',
			fileName: meta.fileName,
			...(meta.fileExtension !== undefined && { fileExtension: meta.fileExtension }),
		},
	},
});
