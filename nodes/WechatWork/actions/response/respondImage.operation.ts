import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复图片',
	value: 'respondImage',
	action: '被动回复图片消息',
};

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID(MediaId)',
		name: 'mediaId',
		type: 'string',
		default: '',
		required: true,
		hint: '通过上传临时素材接口获得的图片 media_id',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondImage'] } },
	properties,
);

/** 构造图片回复的消息类型与媒体字段。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => ({
	MsgType: 'image',
	Image: { MediaId: ctx.getNodeParameter('mediaId', itemIndex) as string },
});
