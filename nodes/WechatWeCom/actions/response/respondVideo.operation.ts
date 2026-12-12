import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复视频消息',
	value: 'respondVideo',
	action: '回复视频消息',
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
		hint: '通过「素材管理 - 上传临时素材」获得的视频 media_id，3 天内有效',
	},
	{
		displayName: '视频标题(Title)',
		name: 'videoTitle',
		type: 'string',
		default: '',
		hint: '不超过 128 个字节，超过会自动截断',
	},
	{
		displayName: '视频描述(Description)',
		name: 'videoDescription',
		type: 'string',
		default: '',
		hint: '不超过 512 个字节，超过会自动截断',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondVideo'] } },
	properties,
);

/** 构造视频回复的消息类型与媒体字段。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => ({
	MsgType: 'video',
	Video: {
		MediaId: ctx.getNodeParameter('mediaId', itemIndex) as string,
		Title: ctx.getNodeParameter('videoTitle', itemIndex, '') as string,
		Description: ctx.getNodeParameter('videoDescription', itemIndex, '') as string,
	},
});
