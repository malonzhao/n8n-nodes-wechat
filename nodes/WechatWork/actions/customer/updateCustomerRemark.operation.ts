import {
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { pruneEmpty } from '../../GenericFunctions';
import { splitList } from '../messagePush/sendMessage.operation';

/** 原样传递的可选备注字段。 */
const OPTIONAL_FIELDS = ['remark', 'description', 'remark_company', 'remark_pic_mediaid'];

export const option: INodePropertyOptions = {
	name: '修改客户备注',
	value: 'updateCustomerRemark',
	action: '修改客户备注',
	description:
		'「备注名(remark)」「描述(description)」「备注企业名称(remark_company)」「备注手机号列表(remark_mobiles)」与「备注图片媒体文件ID(remark_pic_mediaid)」不能同时为空，未填写的字段保持不变',
};

const properties: INodeProperties[] = [
	{
		displayName: '成员UserID(userid)',
		name: 'userid',
		type: 'string',
		default: '',
		required: true,
		hint: '添加了该客户的成员的 UserID',
	},
	{
		displayName: '客户ID(external_userid)',
		name: 'external_userid',
		type: 'string',
		default: '',
		required: true,
	},
	{
		displayName: '备注名(remark)',
		name: 'remark',
		type: 'string',
		default: '',
		hint: '最多 20 个字符；不填时不修改',
	},
	{
		displayName: '描述(description)',
		name: 'description',
		type: 'string',
		default: '',
		hint: '最多 150 个字符；不填时不修改',
	},
	{
		displayName: '备注企业名称(remark_company)',
		name: 'remark_company',
		type: 'string',
		default: '',
		hint: '最多 20 个字符，仅客户为微信用户时生效；不填时不修改',
	},
	{
		displayName: '备注手机号列表(remark_mobiles)',
		name: 'remark_mobiles',
		type: 'string',
		default: '',
		placeholder: '13800000000,13900000000',
		hint: '多个手机号用逗号分隔，填写后覆盖原有的备注手机号；不填时不修改',
	},
	{
		displayName: '备注图片媒体文件ID(remark_pic_mediaid)',
		name: 'remark_pic_mediaid',
		type: 'string',
		default: '',
		hint: '通过「素材管理 - 上传临时素材」获得的 media_id；不填时不修改',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['updateCustomerRemark'] } },
	properties,
);

/** 构造修改客户备注的请求，未填写的可选字段不出现在请求体中。 */
export const buildRequest = (ctx: IExecuteFunctions, itemIndex: number): IHttpRequestOptions => {
	const optional = OPTIONAL_FIELDS.reduce(
		(p, field) => ({ ...p, [field]: ctx.getNodeParameter(field, itemIndex, '') }),
		{},
	);
	const body = {
		userid: ctx.getNodeParameter('userid', itemIndex),
		external_userid: ctx.getNodeParameter('external_userid', itemIndex),
		...optional,
		remark_mobiles: splitList(ctx.getNodeParameter('remark_mobiles', itemIndex, '')),
	};
	return {
		method: 'POST',
		url: '/cgi-bin/externalcontact/remark',
		body: pruneEmpty(body) ?? {},
	};
};
