import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { DEFAULT_BASE_URL } from '../../GenericFunctions';
import { loginRequest } from './loginRequest';

/** 查询扫码状态的客户端超时，略长于服务端约 30 秒的挂起时长。 */
export const QRCODE_STATUS_TIMEOUT = 40_000;

export const option: INodePropertyOptions = {
	name: '查询扫码状态',
	value: 'getQrcodeStatus',
	action: '查询扫码状态',
	description:
		'每次最多等待约 30 秒，期间状态没有变化时输出 status 为 wait；status 为 confirmed 时输出包含明文 bot_token，复制到凭证后应删除该次执行记录',
};

const properties: INodeProperties[] = [
	{
		displayName: '二维码(qrcode)',
		name: 'qrcode',
		type: 'string',
		default: '',
		required: true,
		hint: '「获取登录二维码」输出的 qrcode；本操作的输出包含明文 bot_token，复制到凭证后应删除该次执行记录',
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: '校验数字(verify_code)',
				name: 'verify_code',
				type: 'string',
				default: '',
				placeholder: '123456',
				hint: 'status 为 need_verifycode 时，填写手机微信上显示的数字后再次执行',
			},
			{
				displayName: '轮询地址(redirect_host)',
				name: 'redirect_host',
				type: 'string',
				default: '',
				placeholder: 'ilinkai.weixin.qq.com',
				hint: 'status 为 scaned_but_redirect 时，填写输出中的 redirect_host，之后的查询发往 https://<redirect_host>',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['login'], operation: ['getQrcodeStatus'] } },
	properties,
);

/** 把轮询地址整理为 https 基础地址，去掉用户误填的协议前缀与末尾斜杠，留空时返回默认地址。 */
export const resolvePollingBaseURL = (redirectHost: unknown): string => {
	const host = String(redirectHost ?? '')
		.trim()
		.replace(/^https?:\/\//i, '')
		.replace(/\/+$/, '');
	return host ? `https://${host}` : DEFAULT_BASE_URL;
};

/** 长轮询一次扫码状态，原样输出接口响应，客户端超时时输出 status 为 wait。 */
export const execute = async (ctx: IExecuteFunctions, itemIndex: number): Promise<IDataObject> => {
	const qrcode = String(ctx.getNodeParameter('qrcode', itemIndex, '')).trim();
	if (!qrcode) {
		throw new NodeOperationError(ctx.getNode(), '「二维码(qrcode)」不能为空', {
			itemIndex,
			description: '请填写「获取登录二维码」输出的 qrcode',
		});
	}
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const qs: IDataObject = { qrcode };
	const verifyCode = String(options.verify_code ?? '').trim();
	if (verifyCode) qs.verify_code = verifyCode;
	return loginRequest(
		ctx,
		itemIndex,
		{
			method: 'GET',
			url: '/ilink/bot/get_qrcode_status',
			qs,
			timeout: QRCODE_STATUS_TIMEOUT,
		},
		{
			action: '查询扫码状态',
			baseURL: resolvePollingBaseURL(options.redirect_host),
			timeoutResult: { status: 'wait' },
		},
	);
};
