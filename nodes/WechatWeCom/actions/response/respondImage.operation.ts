import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复图片消息',
	value: 'respondImage',
	action: '回复图片消息',
	description:
		'须在 5 秒内应答上游 Wechat WeCom Trigger 收到的这次回调，Trigger 的「响应方式」需设为「被动回复」',
};

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID(MediaId)',
		name: 'mediaId',
		type: 'string',
		default: '',
		required: true,
		hint: '通过「素材管理 - 上传临时素材」获得的图片 media_id，3 天内有效',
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
