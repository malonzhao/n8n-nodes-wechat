import {
	AllEntities,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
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

/** 「返回全部」自动分页的声明。 */
export interface Pagination {
	itemsField: string;
	cursorParam: string;
	nextCursorField: string;
}

export interface Resource {
	description: INodeProperties[];
	execute?: OperationExecute;
}

export interface Operation extends Resource {
	option: INodePropertyOptions;
	buildRequest?: RequestBuilder;
	pagination?: Pagination;
}

type NodeMap = {
	messagePush: 'sendMessage';
	message: 'sendAppMessage' | 'recallAppMessage';
	media: 'uploadTempMedia' | 'uploadImage' | 'getTempMedia';
	customer:
		| 'getFollowUserList'
		| 'getCustomerList'
		| 'getCustomerDetail'
		| 'batchGetCustomerDetail'
		| 'updateCustomerRemark'
		| 'getGroupChatList'
		| 'getGroupChatDetail';
	generic: 'request';
	response: 'respondText' | 'respondImage' | 'respondVoice' | 'respondVideo' | 'respondNews';
};

export type IWechatWork = AllEntities<NodeMap>;
