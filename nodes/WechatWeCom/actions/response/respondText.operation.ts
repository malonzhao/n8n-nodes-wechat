import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复文本消息',
	value: 'respondText',
	action: '回复文本消息',
	description:
		'须在 5 秒内应答上游 Wechat WeCom Trigger 收到的这次回调，Trigger 的「响应方式」需设为「被动回复」',
};

const properties: INodeProperties[] = [
	{
		displayName: '文本内容(Content)',
		name: 'replyContent',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		hint: '回复给成员的文字，最长 2048 字节，超过会被截断',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondText'] } },
	properties,
);

/** 构造文本回复的消息类型与内容字段。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => ({
	MsgType: 'text',
	Content: ctx.getNodeParameter('replyContent', itemIndex) as string,
});
