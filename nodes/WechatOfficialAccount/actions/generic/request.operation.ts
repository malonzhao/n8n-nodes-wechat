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
import { buildGenericApiRequest } from '../../../../utils/WechatExecutor';
import {
	NON_JSON_RESPONSE_MESSAGE,
	OFFICIAL_ACCOUNT_CREDENTIAL,
	officialAccountRequest,
} from '../../GenericFunctions';

/** 通用接口拒绝非 JSON 响应时的错误信息。 */
const JSON_ONLY_MESSAGE = '通用接口只支持 JSON 响应';

/** 引导用户改用素材下载操作的提示。 */
const MEDIA_GUIDE = '下载文件请改用「素材管理」中的获取素材操作（获取临时素材 / 获取永久素材）';

/** 接口路径报错说明中的示例路径。 */
const EXAMPLE_PATH = '/cgi-bin/ticket/getticket';

export const option: INodePropertyOptions = {
	name: '调用接口',
	value: 'request',
	action: '调用接口',
	description:
		'以 Wechat OfficialAccount API 凭证调用节点尚未覆盖的公众号服务端接口，自动附加 access_token',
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
		hint: 'POST 接口会真实修改公众号数据，建议先用测试号验证',
	},
	{
		displayName: '接口路径',
		name: 'path',
		type: 'string',
		default: '',
		required: true,
		placeholder: '/cgi-bin/ticket/getticket',
		hint: '以 / 开头，拼接在 https://api.weixin.qq.com 之后；access_token 由节点自动附加',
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

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['generic'], operation: ['request'] } },
	properties,
);

/** 在本地完成校验并构造通用接口的请求选项。 */
export const buildGenericRequest = (
	ctx: IExecuteFunctions,
	itemIndex: number,
): IHttpRequestOptions => buildGenericApiRequest(ctx, itemIndex, EXAMPLE_PATH);

/** 调用任意公众号服务端接口，只接受 JSON 响应。 */
export const execute = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData[]> => {
	const options = buildGenericRequest(ctx, itemIndex);
	let result: INodeExecutionData;
	try {
		result = await officialAccountRequest(ctx, options, {
			credentialType: OFFICIAL_ACCOUNT_CREDENTIAL,
			resource: 'generic',
			itemIndex,
		});
	} catch (error) {
		if (error instanceof NodeOperationError && error.message === NON_JSON_RESPONSE_MESSAGE) {
			throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
				itemIndex,
				description: `${NON_JSON_RESPONSE_MESSAGE}，${error.description}；${MEDIA_GUIDE}`,
			});
		}
		throw error instanceof NodeApiError || error instanceof NodeOperationError
			? error
			: new NodeOperationError(ctx.getNode(), error as Error, { itemIndex });
	}
	if (result.binary) {
		throw new NodeOperationError(ctx.getNode(), JSON_ONLY_MESSAGE, {
			itemIndex,
			description: `接口返回了文件附件；${MEDIA_GUIDE}`,
		});
	}
	return [{ json: result.json }];
};
