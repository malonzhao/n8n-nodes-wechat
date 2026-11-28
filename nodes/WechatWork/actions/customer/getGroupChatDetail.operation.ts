import {
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '获取客户群详情',
	value: 'getGroupChatDetail',
	action: '获取客户群详情',
	description: '按客户群 ID 获取群名、群主、群成员等详情',
};

const properties: INodeProperties[] = [
	{
		displayName: '客户群ID',
		name: 'chat_id',
		type: 'string',
		default: '',
		required: true,
		hint: '「获取客户群列表」输出中的 chat_id',
	},
	{
		displayName: '返回群成员名字',
		name: 'need_name',
		type: 'boolean',
		default: false,
		hint: '开启后群成员信息中包含成员名字',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customer'], operation: ['getGroupChatDetail'] } },
	properties,
);

/** 构造获取客户群详情的请求，need_name 开关映射为 1 或 0。 */
export const buildRequest = (ctx: IExecuteFunctions, itemIndex: number): IHttpRequestOptions => ({
	method: 'POST',
	url: '/cgi-bin/externalcontact/groupchat/get',
	body: {
		chat_id: ctx.getNodeParameter('chat_id', itemIndex),
		need_name: ctx.getNodeParameter('need_name', itemIndex, false) ? 1 : 0,
	},
});
