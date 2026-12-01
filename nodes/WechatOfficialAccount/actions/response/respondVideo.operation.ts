import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { pruneEmpty } from '../../../../utils/WechatExecutor';

export const option: INodePropertyOptions = {
	name: '回复视频消息',
	value: 'respondVideo',
	action: '回复视频消息',
	description:
		'须在 5 秒内应答上游 Wechat OfficialAccount Trigger 收到的这次消息，v2 Trigger 的「响应方式」需设为「被动回复」',
};

const properties: INodeProperties[] = [
	{
		displayName: '接收方(ToUserName)',
		name: 'ToUserName',
		type: 'string',
		default: '={{$json.fromusername}}',
		hint: '用户的 OpenID，默认取 Trigger 输出中的 fromusername',
		required: true,
	},
	{
		displayName: '发送方(FromUserName)',
		name: 'FromUserName',
		type: 'string',
		default: '={{$json.tousername}}',
		hint: '公众号的原始 ID，默认取 Trigger 输出中的 tousername',
		required: true,
	},
	{
		displayName: '创建时间(CreateTime)',
		name: 'CreateTime',
		type: 'hidden',
		default: '={{Math.round($now.toSeconds())}}',
		required: true,
	},
	{
		displayName: '消息类型(MsgType)',
		name: 'MsgType',
		type: 'hidden',
		default: 'video',
		required: true,
	},
	{
		displayName: '媒体文件ID(MediaId)',
		name: 'MediaId',
		type: 'string',
		default: '',
		hint: '在「素材管理」中上传视频素材后返回的 media_id',
	},
	{
		displayName: '标题(Title)',
		name: 'Title',
		type: 'string',
		default: '',
	},
	{
		displayName: '描述(Description)',
		name: 'Description',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['response'], operation: ['respondVideo'] } },
	properties,
);

/** 构造视频回复的消息类型与消息体，剔除空字段。 */
export const build = (ctx: IExecuteFunctions, itemIndex: number): IDataObject =>
	pruneEmpty({
		MsgType: 'video',
		Video: {
			MediaId: ctx.getNodeParameter('MediaId', itemIndex, ''),
			Title: ctx.getNodeParameter('Title', itemIndex, ''),
			Description: ctx.getNodeParameter('Description', itemIndex, ''),
		},
	}) as IDataObject;
