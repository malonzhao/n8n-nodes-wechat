import { IDataObject, IWebhookFunctions } from 'n8n-workflow';

/** 伪造 webhook 上下文的构造参数。 */
export interface FakeWebhookOptions {
	method?: 'GET' | 'POST';
	query?: IDataObject;
	body?: unknown;
	parameters?: IDataObject;
	credentials?: Record<string, IDataObject>;
	rawBody?: string | Buffer;
	typeVersion?: number;
	headers?: IDataObject;
}

/** 返回伪造的 IWebhookFunctions 以及响应对象、凭证读取与 logger 上的 mock。 */
export const createFakeWebhookContext = (options: FakeWebhookOptions = {}) => {
	const {
		method = 'POST',
		query = {},
		body = {},
		parameters = {},
		credentials = {},
		rawBody,
		typeVersion = 1,
		headers = {},
	} = options;
	const rawBuffer = typeof rawBody === 'string' ? Buffer.from(rawBody) : rawBody;
	const response = {
		status: jest.fn(),
		type: jest.fn(),
		send: jest.fn(),
		end: jest.fn(),
	};
	response.status.mockReturnValue(response);
	response.type.mockReturnValue(response);
	response.send.mockReturnValue(response);
	response.end.mockReturnValue(response);
	const node = {
		id: 'trigger-id',
		name: 'Wechat WeCom Trigger',
		type: 'n8n-nodes-wechat.wechatWeComTrigger',
		typeVersion,
		position: [0, 0] as [number, number],
		parameters,
		credentials: Object.keys(credentials).reduce(
			(p, c) => ({ ...p, [c]: { id: `${c}-id`, name: `${c}-name` } }),
			{},
		),
	};
	const getCredentials = jest.fn(async (type: string) => {
		if (!credentials[type]) throw new Error(`未配置凭证 ${type}`);
		return credentials[type];
	});
	const logger = { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() };
	const ctx = {
		getNode: () => node,
		getRequestObject: () => ({ method, query, body, headers, rawBody: rawBuffer }),
		getResponseObject: () => response,
		getNodeParameter: jest.fn((name: string, fallback?: unknown) => {
			if (name in parameters) return parameters[name];
			if (fallback !== undefined) return fallback;
			throw new Error(`未定义的参数 ${name}`);
		}),
		getCredentials,
		logger,
		helpers: {
			returnJsonArray: (data: IDataObject | IDataObject[]) =>
				(Array.isArray(data) ? data : [data]).map((entry) =>
					entry?.json ? { ...entry, json: entry.json } : { json: entry },
				),
		},
	} as unknown as IWebhookFunctions;
	return { ctx, response, getCredentials, logger };
};
