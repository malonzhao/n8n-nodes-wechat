import {
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	NodeApiError,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildGenericApiRequest } from './GenericApiRequest';

/** 通用接口拒绝非 JSON 响应时的错误信息。 */
const JSON_ONLY_MESSAGE = '通用接口只支持 JSON 响应';

/** 通用接口发送请求时附带的调用上下文。 */
export interface GenericApiRequestContext {
	credentialType: string;
	resource: string;
	itemIndex: number;
}

/** 各平台通用接口操作之间的差别项。 */
export interface GenericApiOperationConfig {
	optionDescription: string;
	methodHint: string;
	examplePath: string;
	baseURL: string;
	mediaGuide: string;
	credentialType: string;
	nonJsonResponseMessage: string;
	request: (
		ctx: IExecuteFunctions,
		options: IHttpRequestOptions,
		context: GenericApiRequestContext,
	) => Promise<INodeExecutionData>;
}

/** 通用接口操作模块导出的选项、参数与执行函数。 */
export interface GenericApiOperation {
	option: INodePropertyOptions;
	description: INodeProperties[];
	execute: (ctx: IExecuteFunctions, itemIndex: number) => Promise<INodeExecutionData[]>;
}

/** 按平台差别项生成「通用接口 - 调用接口」操作，只接受 JSON 响应。 */
export const createGenericApiOperation = (
	config: GenericApiOperationConfig,
): GenericApiOperation => {
	const {
		optionDescription,
		methodHint,
		examplePath,
		baseURL,
		mediaGuide,
		credentialType,
		nonJsonResponseMessage,
		request,
	} = config;

	const option: INodePropertyOptions = {
		name: '调用接口',
		value: 'request',
		action: '调用接口',
		description: optionDescription,
	};

	const properties: INodeProperties[] = [
		{
			displayName: '请求方法',
			name: 'method',
			type: 'options',
			noDataExpression: true,
			default: 'GET',
			options: [
				{ name: 'GET', value: 'GET' },
				{ name: 'POST', value: 'POST' },
			],
			hint: methodHint,
		},
		{
			displayName: '接口路径',
			name: 'path',
			type: 'string',
			default: '',
			required: true,
			placeholder: examplePath,
			hint: `以 / 开头，拼接在 ${baseURL} 之后；access_token 由节点自动附加`,
		},
		{
			displayName: '查询参数',
			name: 'queryParameters',
			type: 'fixedCollection',
			default: {},
			placeholder: '添加参数',
			typeOptions: { multipleValues: true, multipleValueButtonText: '添加参数' },
			options: [
				{
					name: 'parameters',
					displayName: '参数',
					values: [
						{ displayName: '名称', name: 'name', type: 'string', default: '' },
						{ displayName: '值', name: 'value', type: 'string', default: '' },
					],
				},
			],
		},
		{
			displayName: 'JSON 请求体',
			name: 'jsonBody',
			type: 'json',
			default: '{}',
			displayOptions: { show: { method: ['POST'] } },
			hint: '需为 JSON 对象，原样作为请求体发送',
		},
	];

	const description: INodeProperties[] = updateDisplayOptions(
		{ show: { resource: ['generic'], operation: ['request'] } },
		properties,
	);

	const execute = async (
		ctx: IExecuteFunctions,
		itemIndex: number,
	): Promise<INodeExecutionData[]> => {
		const options = buildGenericApiRequest(ctx, itemIndex, examplePath);
		let result: INodeExecutionData;
		try {
			result = await request(ctx, options, { credentialType, resource: 'generic', itemIndex });
		} catch (error) {
			if (error instanceof NodeOperationError && error.message === nonJsonResponseMessage) {
				throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
					itemIndex,
					description: `${nonJsonResponseMessage}，${error.description}；${mediaGuide}`,
				});
			}
			throw error instanceof NodeApiError || error instanceof NodeOperationError
				? error
				: new NodeOperationError(ctx.getNode(), error as Error, { itemIndex });
		}
		if (result.binary) {
			throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
				itemIndex,
				description: `接口返回了文件附件；${mediaGuide}`,
			});
		}
		return [{ json: result.json }];
	};

	return { option, description, execute };
};
