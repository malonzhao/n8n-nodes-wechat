import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { DEFAULT_BASE_URL } from '../../GenericFunctions';
import { loginRequest } from './loginRequest';

/** 要求数字校验时提交的 bot_spam_business_data，为 {"verify_pin":1} 的 base64。 */
export const VERIFY_PIN_DATA = Buffer.from('{"verify_pin":1}', 'utf8').toString('base64');

export const option: INodePropertyOptions = {
	name: '获取登录二维码',
	value: 'getLoginQrcode',
	action: '获取登录二维码',
	description:
		'用浏览器打开输出中的 qrcode_img_content 显示二维码，用微信扫码后把 qrcode 填入「查询扫码状态」；二维码约 2 分钟后过期，不要把 qrcode 交给第三方服务渲染',
};

const properties: INodeProperties[] = [
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: '要求数字校验',
				name: 'requireVerifyCode',
				type: 'boolean',
				default: false,
				hint: '开启后扫码确认时还要校验手机微信上显示的数字：「查询扫码状态」输出 need_verifycode 时，在其「校验数字(verify_code)」中填写该数字',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['login'], operation: ['getLoginQrcode'] } },
	properties,
);

/** 申请本人绑定用的登录二维码，原样输出接口响应。 */
export const execute = async (ctx: IExecuteFunctions, itemIndex: number): Promise<IDataObject> => {
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const body: IDataObject = { local_token_list: [] };
	if (options.requireVerifyCode === true) body.bot_spam_business_data = VERIFY_PIN_DATA;
	return loginRequest(
		ctx,
		itemIndex,
		{ method: 'POST', url: '/ilink/bot/get_bot_qrcode', qs: { bot_type: 3 }, body },
		{ action: '获取登录二维码', baseURL: DEFAULT_BASE_URL },
	);
};
