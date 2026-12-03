import {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
} from 'n8n-workflow';

/** 单个输入 item 执行后的返回值。 */
export type OperationResult = IDataObject | IDataObject[] | INodeExecutionData[];

/** 自定义执行函数，按输入 item 下标执行一次。 */
export type OperationExecute = (
	ctx: IExecuteFunctions,
	itemIndex: number,
) => Promise<OperationResult>;

/** 按输入 item 下标构造声明式请求选项的函数。 */
export type RequestBuilder = (
	ctx: IExecuteFunctions,
	itemIndex: number,
) => IHttpRequestOptions | Promise<IHttpRequestOptions>;

/** 没有 kind 字段的游标分页声明，沿用企业微信原有的翻页逻辑。 */
export interface LegacyPagination {
	kind?: undefined;
	itemsField: string;
	cursorParam: string;
	nextCursorField: string;
}

/** 声明了 kind 的分页共有的记录字段配置，itemsField 是 itemsPath 的别名。 */
export interface PageItemsSource {
	itemsPath?: string;
	itemsField?: string;
	wrapKey?: string;
}

/** 按响应中的下一页游标翻页的声明。 */
export interface CursorPagination extends PageItemsSource {
	kind: 'cursor';
	cursorParam: string;
	nextCursorField: string;
	pageSizeParam?: string;
	firstCursor?: string | number;
}

/** 按偏移量翻页、以响应中的总数判定结束的声明。 */
export interface OffsetPagination extends PageItemsSource {
	kind: 'offset';
	offsetParam: string;
	countParam: string;
	totalField: string;
}

/** 以本页记录中最大的 ID 作为下一页游标的声明。 */
export interface MaxIdPagination extends PageItemsSource {
	kind: 'maxId';
	cursorParam: string;
	idField: string;
	pageSizeParam: string;
	firstCursor: string | number;
}

/** 「返回全部」自动分页的声明。 */
export type Pagination = LegacyPagination | CursorPagination | OffsetPagination | MaxIdPagination;

/** 资源模块的导出，可带资源级的自定义执行函数。 */
export interface Resource {
	description: INodeProperties[];
	execute?: OperationExecute;
}

/** 操作模块的导出，执行优先级为 execute、buildRequest、routing。 */
export interface Operation extends Resource {
	option: INodePropertyOptions;
	buildRequest?: RequestBuilder;
	pagination?: Pagination;
}

/** 发起请求的凭证类型与资源名，用于选取适用的 errcode 提示。 */
export interface ErrcodeSource {
	credentialType?: string;
	resource?: string;
}

/** 单条 errcode 提示及其生效的凭证类型或资源。 */
export interface ErrcodeHint extends ErrcodeSource {
	hint: string;
}

/** errcode 到提示的登记表，同一 errcode 可按来源给出多条。 */
export type ErrcodeHints = Record<number, ErrcodeHint | ErrcodeHint[]>;

/** 调用接口时的凭证类型、资源名与输入 item 下标。 */
export interface RequestContext extends ErrcodeSource {
	itemIndex?: number;
}

/** 请求选项，或每次调用都返回新请求选项的构造函数。 */
export type RequestOptionsSource =
	| IHttpRequestOptions
	| (() => IHttpRequestOptions | Promise<IHttpRequestOptions>);

/** 资源或操作选中 Custom API Call 时构造报错的函数，从资源入口调用时 operation 为 undefined。 */
export type CustomApiCallError = (
	ctx: IExecuteFunctions,
	resource: string,
	operation: string | undefined,
	itemIndex: number,
) => NodeOperationError;

/** 不同于微信 errcode 约定的接口协议扩展点，请求相关字段只作用于静态鉴权凭证，readErrcode 与 describeError 作用于整个执行器实例。 */
export interface WechatExecutorProtocol {
	resolveBaseURL?: (ctx: IExecuteFunctions, credentialType: string) => Promise<string> | string;
	prepareRequest?: (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		credentialType: string,
	) => Promise<IHttpRequestOptions> | IHttpRequestOptions;
	parseBody?: (text: string) => IDataObject;
	readErrcode?: (data: unknown) => number | undefined;
	describeError?: (data: unknown) => string;
}

/** 共用执行器的节点配置。 */
export interface WechatExecutorConfig {
	productName: string;
	baseURL: string;
	tokenInvalidErrcodes: number[];
	resourceCredentials: Record<string, string>;
	errcodeHints: ErrcodeHints;
	customApiCallError: CustomApiCallError;
	staticAuthCredentials: string[];
	protocol?: WechatExecutorProtocol;
}

/** 按节点配置实例化的执行器。 */
export interface WechatExecutor {
	nonJsonResponseMessage: string;
	getCredentialType: (resource: string) => string | undefined;
	getErrcodeHint: (errcode: number, source?: ErrcodeSource) => string | undefined;
	assertErrcode: (
		ctx: IExecuteFunctions,
		data: unknown,
		itemIndex?: number,
		source?: ErrcodeSource,
	) => void;
	request: (
		ctx: IExecuteFunctions,
		source: RequestOptionsSource,
		context: RequestContext & { credentialType: string },
	) => Promise<INodeExecutionData>;
	requestAllPages: (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		pagination: Pagination,
		context: RequestContext & { credentialType: string; itemIndex: number },
	) => Promise<INodeExecutionData[]>;
	execute: (
		ctx: IExecuteFunctions,
		resources: Record<string, unknown>,
	) => Promise<INodeExecutionData[][]>;
}
