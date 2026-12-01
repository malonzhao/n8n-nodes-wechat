import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { API_CREDENTIAL, pruneEmpty, wechatWorkRequest } from '../../GenericFunctions';
import {
	buildNews,
	buildTemplateCard,
	MessageBuilder,
	splitList,
} from '../messagePush/sendMessage.operation';

/** 接收范围参数名与请求字段名。 */
const RECEIVER_FIELDS = ['touser', 'toparty', 'totag'] as const;

/** 发送选项中按开关映射为 0 或 1 的字段。 */
const SWITCH_OPTIONS = ['safe', 'enable_id_trans', 'enable_duplicate_check'];

export const option: INodePropertyOptions = {
	name: '发送应用消息',
	value: 'sendAppMessage',
	action: '发送应用消息',
	description: '以凭证中的自建应用身份发送，接收人须在该应用的可见范围内',
};

const properties: INodeProperties[] = [
	{
		displayName: '成员UserID列表(touser)',
		name: 'touser',
		type: 'string',
		default: '',
		placeholder: 'zhangsan,lisi',
		hint: '多个 UserID 用逗号分隔，最多 1000 个，填写 @all 发送给应用可见范围内的全部成员；成员、部门、标签至少填写一项',
	},
	{
		displayName: '部门ID列表(toparty)',
		name: 'toparty',
		type: 'string',
		default: '',
		placeholder: '1,2',
		hint: '多个部门 ID 用逗号分隔，最多 100 个；「成员UserID列表(touser)」为 @all 时忽略',
	},
	{
		displayName: '标签ID列表(totag)',
		name: 'totag',
		type: 'string',
		default: '',
		placeholder: '1,2',
		hint: '多个标签 ID 用逗号分隔，最多 100 个；「成员UserID列表(touser)」为 @all 时忽略',
	},
	{
		displayName: '消息类型(msgtype)',
		name: 'msgtype',
		type: 'options',
		default: 'text',
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '文本', value: 'text' },
			{ name: 'Markdown', value: 'markdown' },
			{ name: '图片', value: 'image' },
			{ name: '语音', value: 'voice' },
			{ name: '视频', value: 'video' },
			{ name: '文件', value: 'file' },
			{ name: '文本卡片', value: 'textcard' },
			{ name: '图文', value: 'news' },
			{ name: '模板卡片', value: 'template_card' },
		],
	},
	{
		displayName: '消息内容(content)',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['text', 'markdown'] } },
		hint: '文本最长 2048 字节，超过会被截断；Markdown 最长 2048 字节，必须是 UTF-8 编码',
	},
	{
		displayName: '媒体文件ID(media_id)',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['image', 'voice', 'video', 'file'] } },
		hint: '通过「素材管理 - 上传临时素材」获得的 media_id，有效期 3 天',
	},
	{
		displayName: '视频标题(title)',
		name: 'video_title',
		type: 'string',
		default: '',
		displayOptions: { show: { msgtype: ['video'] } },
		hint: '不超过 128 个字节，超过会自动截断',
	},
	{
		displayName: '视频描述(description)',
		name: 'video_description',
		type: 'string',
		default: '',
		displayOptions: { show: { msgtype: ['video'] } },
		hint: '不超过 512 个字节，超过会自动截断',
	},
	{
		displayName: '卡片标题(title)',
		name: 'title',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['textcard'] } },
		hint: '不超过 128 个字符，超过会自动截断',
	},
	{
		displayName: '卡片描述(description)',
		name: 'description',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['textcard'] } },
		hint: '不超过 512 个字符，超过会自动截断，支持企业微信文本卡片的 div 标签样式',
	},
	{
		displayName: '跳转链接(url)',
		name: 'url',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['textcard'] } },
		hint: '点击卡片后跳转的链接，最长 2048 字节，需包含 http:// 或 https://',
	},
	{
		displayName: '按钮文字(btntxt)',
		name: 'btntxt',
		type: 'string',
		default: '',
		displayOptions: { show: { msgtype: ['textcard'] } },
		hint: '不填时为「详情」，不超过 4 个文字，超过会自动截断',
	},
	{
		displayName: '文章列表(articles)',
		name: 'articles',
		type: 'fixedCollection',
		placeholder: '添加文章',
		default: {},
		typeOptions: { multipleValues: true, multipleValueButtonText: '添加文章', sortable: true },
		displayOptions: { show: { msgtype: ['news'] } },
		hint: '支持 1 到 8 篇文章',
		options: [
			{
				displayName: '文章',
				name: 'article',
				values: [
					{
						displayName: '标题(title)',
						name: 'title',
						type: 'string',
						default: '',
						required: true,
						hint: '不超过 128 个字节，超过会自动截断',
					},
					{
						displayName: '描述(description)',
						name: 'description',
						type: 'string',
						default: '',
						hint: '不超过 512 个字节，超过会自动截断',
					},
					{
						displayName: '跳转链接(url)',
						name: 'url',
						type: 'string',
						default: '',
						required: true,
						hint: '点击文章后跳转的链接，最长 2048 字节，需包含 http:// 或 https://',
					},
					{
						displayName: '图片链接(picurl)',
						name: 'picurl',
						type: 'string',
						default: '',
						hint: '支持 JPG、PNG 格式，较好的效果为大图 1068*455，小图 150*150',
					},
				],
			},
		],
	},
	{
		displayName: '模板卡片内容(template_card)',
		name: 'template_card',
		type: 'json',
		default: '{}',
		required: true,
		displayOptions: { show: { msgtype: ['template_card'] } },
		hint: '填写 template_card 对象的 JSON，原样发送；card_type 支持 text_notice、news_notice、button_interaction、vote_interaction、multiple_interaction，格式见企业微信「发送应用消息」文档',
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: '保密消息(safe)',
				name: 'safe',
				type: 'boolean',
				default: false,
				hint: '开启后消息不能分享且内容显示水印，仅文本、图片、视频、文件消息支持',
			},
			{
				displayName: 'ID转译(enable_id_trans)',
				name: 'enable_id_trans',
				type: 'boolean',
				default: false,
				hint: '开启后消息中的 UserID、部门 ID 会转译为名称，仅文本、文本卡片、图文、模板卡片消息支持',
			},
			{
				displayName: '重复消息检查(enable_duplicate_check)',
				name: 'enable_duplicate_check',
				type: 'boolean',
				default: false,
				hint: '开启后在检查间隔内重复发送相同内容的消息会被拦截',
			},
			{
				displayName: '重复消息检查间隔(duplicate_check_interval)',
				name: 'duplicate_check_interval',
				type: 'number',
				default: 1800,
				typeOptions: { minValue: 1, maxValue: 14400 },
				hint: '单位为秒，开启「重复消息检查(enable_duplicate_check)」后生效，默认 1800 秒，最长 4 小时',
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['sendAppMessage'] } },
	properties,
);

/** 读取凭证中的 AgentId 并转为数值，缺失或不是数字时报错。 */
const readAgentId = async (ctx: IExecuteFunctions, itemIndex: number): Promise<number> => {
	const { agentid } = await ctx.getCredentials(API_CREDENTIAL, itemIndex);
	const raw = String(agentid ?? '').trim();
	if (!/^\d+$/.test(raw)) {
		throw new NodeOperationError(ctx.getNode(), '发送应用消息需要在凭证中填写「应用ID(agentid)」', {
			itemIndex,
			description:
				'请在 Wechat Work API 凭证的「应用ID(agentid)」中填写自建应用的 AgentId（纯数字），可在管理后台「应用管理 - 应用」中打开对应应用查看',
		});
	}
	return Number(raw);
};

/** 读取成员、部门、标签并以 | 连接，三者都为空时报错。 */
const readReceivers = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const receivers = RECEIVER_FIELDS.reduce((p, field) => {
		const value = splitList(ctx.getNodeParameter(field, itemIndex, '')).join('|');
		return value ? { ...p, [field]: value } : p;
	}, {} as IDataObject);
	if (!Object.keys(receivers).length) {
		throw new NodeOperationError(
			ctx.getNode(),
			'至少需要指定一种接收范围：「成员UserID列表(touser)」「部门ID列表(toparty)」「标签ID列表(totag)」至少填写一项',
			{
				itemIndex,
				description: '「成员UserID列表(touser)」填写 @all 可发送给应用可见范围内的全部成员',
			},
		);
	}
	return receivers;
};

/** 读取发送选项，开关映射为 0 或 1，未设置的选项不输出。 */
const readSendOptions = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	return Object.entries(options).reduce((p, [key, value]) => {
		if (value === undefined || value === null || value === '') return p;
		return { ...p, [key]: SWITCH_OPTIONS.includes(key) ? (value ? 1 : 0) : value };
	}, {} as IDataObject);
};

/** 构造文本与 Markdown 消息体。 */
const buildContent: MessageBuilder = async (ctx, itemIndex) => ({
	payload: { content: ctx.getNodeParameter('content', itemIndex, '') },
});

/** 构造图片、语音、文件消息体。 */
const buildMedia: MessageBuilder = async (ctx, itemIndex) => ({
	payload: { media_id: ctx.getNodeParameter('media_id', itemIndex, '') },
});

/** 构造视频消息体。 */
const buildVideo: MessageBuilder = async (ctx, itemIndex) => ({
	payload: pruneEmpty({
		media_id: ctx.getNodeParameter('media_id', itemIndex, ''),
		title: ctx.getNodeParameter('video_title', itemIndex, ''),
		description: ctx.getNodeParameter('video_description', itemIndex, ''),
	}),
});

/** 构造文本卡片消息体。 */
const buildTextCard: MessageBuilder = async (ctx, itemIndex) => ({
	payload: pruneEmpty({
		title: ctx.getNodeParameter('title', itemIndex, ''),
		description: ctx.getNodeParameter('description', itemIndex, ''),
		url: ctx.getNodeParameter('url', itemIndex, ''),
		btntxt: ctx.getNodeParameter('btntxt', itemIndex, ''),
	}),
});

/** 消息类型到构造函数的映射。 */
const BUILDERS: Record<string, MessageBuilder> = {
	text: buildContent,
	markdown: buildContent,
	image: buildMedia,
	voice: buildMedia,
	video: buildVideo,
	file: buildMedia,
	textcard: buildTextCard,
	news: buildNews,
	template_card: buildTemplateCard,
};

/** 校验接收范围与 AgentId，按消息类型构造请求体并调用发送应用消息接口。 */
export const execute = async (ctx: IExecuteFunctions, itemIndex: number): Promise<IDataObject> => {
	const receivers = readReceivers(ctx, itemIndex);
	const agentid = await readAgentId(ctx, itemIndex);
	const msgtype = ctx.getNodeParameter('msgtype', itemIndex) as string;
	const build = BUILDERS[msgtype];
	if (!build) {
		throw new NodeOperationError(ctx.getNode(), `不支持的消息类型：${msgtype}`, { itemIndex });
	}
	const { payload } = await build(ctx, itemIndex, msgtype);
	const body = {
		...receivers,
		msgtype,
		agentid,
		[msgtype]: payload,
		...readSendOptions(ctx, itemIndex),
	};
	const { json } = await wechatWorkRequest(
		ctx,
		{ method: 'POST', url: '/cgi-bin/message/send', body },
		{ credentialType: API_CREDENTIAL, itemIndex },
	);
	return json;
};
