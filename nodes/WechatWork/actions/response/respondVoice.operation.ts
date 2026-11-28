import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '回复语音',
	value: 'respondVoice',
	action: '被动回复语音消息',
};

const properties: INodeProperties[] = [
	{
		displayName: '媒体文件ID(MediaId)',
		name: 'mediaId',
		type: 'string',
		default: '',
		required: true,
		hint: '通过上传临时素材接口获得的语音 media_id，仅支持 AMR 格式',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondVoice'] } },
	properties,
);

/** 构造语音回复的消息类型与媒体字段。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => ({
	MsgType: 'voice',
	Voice: { MediaId: ctx.getNodeParameter('mediaId', itemIndex) as string },
});
