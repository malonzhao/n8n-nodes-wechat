import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复文本',
	value: 'respondText',
	action: '被动回复文本消息',
};

const properties: INodeProperties[] = [
	{
		displayName: '消息内容',
		name: 'replyContent',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		hint: '最长 2048 字节',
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
