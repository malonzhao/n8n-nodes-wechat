import { createHash } from 'crypto';
import FormData from 'form-data';
import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	jsonParse,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import {
	isPlainObject,
	pruneEmpty,
	MESSAGE_PUSH_CREDENTIAL,
	wechatWeComRequest,
} from '../../GenericFunctions';

/** 图片消息允许的原始内容上限（字节）。 */
export const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

/** 图文消息允许的文章数量上限。 */
export const MAX_ARTICLES = 8;

/** 单个消息类型构造出的消息体与需要附加到输出的字段。 */
export interface BuiltMessage {
	payload: unknown;
	output?: IDataObject;
}

/** 按消息类型构造消息体的函数。 */
export type MessageBuilder = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	msgtype: string,
) => Promise<BuiltMessage>;

export const option: INodePropertyOptions = {
	name: '推送群消息',
	value: 'sendMessage',
	action: '推送群消息',
	description: '通过内部群聊中的「消息推送」向该群发送消息，每个消息推送每分钟最多发送 20 条',
};

const properties: INodeProperties[] = [
	{
		displayName: '消息类型(msgtype)',
		name: 'msgtype',
		type: 'options',
		default: 'text',
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '文本', value: 'text' },
			{ name: 'Markdown', value: 'markdown' },
			{ name: 'MarkdownV2', value: 'markdown_v2' },
			{ name: '图片', value: 'image' },
			{ name: '图文', value: 'news' },
			{ name: '文件', value: 'file' },
			{ name: '语音', value: 'voice' },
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
		displayOptions: { show: { msgtype: ['text', 'markdown', 'markdown_v2'] } },
		hint: '文本最长 2048 字节，Markdown 与 MarkdownV2 最长 4096 字节，必须是 UTF-8 编码；MarkdownV2 不支持 <@userid> 与字体颜色',
	},
	{
		displayName: '提醒成员列表(mentioned_list)',
		name: 'mentioned_list',
		type: 'string',
		default: '',
		placeholder: 'zhangsan,@all',
		displayOptions: { show: { msgtype: ['text'] } },
		hint: '多个 UserID 用逗号分隔，填写 @all 提醒群内所有人；不填则不提醒',
	},
	{
		displayName: '提醒手机号列表(mentioned_mobile_list)',
		name: 'mentioned_mobile_list',
		type: 'string',
		default: '',
		placeholder: '13800001111,@all',
		displayOptions: { show: { msgtype: ['text'] } },
		hint: '多个手机号用逗号分隔，填写 @all 提醒群内所有人；不填则不提醒',
	},
	{
		displayName: '图片二进制字段',
		name: 'imageBinaryField',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: { show: { msgtype: ['image'] } },
		hint: '输入 item 中存放图片的二进制字段名，默认为 data；图片不能超过 2MB，支持 JPG、PNG 格式',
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
						hint: '点击文章后跳转的链接',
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
		displayName: '媒体来源',
		name: 'mediaSource',
		type: 'options',
		default: 'binary',
		displayOptions: { show: { msgtype: ['file', 'voice'] } },
		options: [
			{ name: '二进制字段（自动上传）', value: 'binary' },
			{ name: '已有媒体文件ID', value: 'mediaId' },
		],
	},
	{
		displayName: '媒体二进制字段',
		name: 'mediaBinaryField',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: { show: { msgtype: ['file', 'voice'], mediaSource: ['binary'] } },
		hint: '输入 item 中存放文件的二进制字段名，默认为 data；执行时先上传再发送，文件不超过 20MB；语音只支持 AMR 格式，不超过 2MB 且播放长度不超过 60 秒',
	},
	{
		displayName: '媒体文件ID(media_id)',
		name: 'media_id',
		type: 'string',
		default: '',
		required: true,
		displayOptions: { show: { msgtype: ['file', 'voice'], mediaSource: ['mediaId'] } },
		hint: '只能使用同一个消息推送上传得到的 media_id，3 天内有效；「素材管理」上传得到的 media_id 不能用于消息推送',
	},
	{
		displayName: '模板卡片内容(template_card)',
		name: 'template_card',
		type: 'json',
		default: '{}',
		required: true,
		displayOptions: { show: { msgtype: ['template_card'] } },
		hint: '填写 template_card 对象的 JSON，原样发送；card_type 只支持 text_notice（文本通知）与 news_notice（图文展示），格式见企业微信「消息推送配置说明」',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['messagePush'], operation: ['sendMessage'] } },
	properties,
);

/** 把逗号分隔的字符串或数组拆成去空白、去空项的列表。 */
export const splitList = (value: unknown): string[] =>
	(Array.isArray(value) ? value : String(value ?? '').split(/[,，\n]/))
		.map((v) => String(v).trim())
		.filter(Boolean);

/** 读取当前 item 指定二进制字段的元数据与原始内容，字段不存在时报错。 */
const readBinary = async (ctx: IExecuteFunctions, itemIndex: number, field: string) => {
	const item = ctx.getInputData()[itemIndex];
	if (!field || !item?.binary?.[field]) {
		throw new NodeOperationError(ctx.getNode(), `输入数据中不存在二进制字段「${field}」`, {
			itemIndex,
			description: '请在左侧输入面板中确认二进制字段名',
		});
	}
	const metadata = ctx.helpers.assertBinaryData(itemIndex, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(itemIndex, field);
	return { metadata, buffer };
};

/** 把二进制字段上传到消息推送文件接口并返回 media_id。 */
const uploadMedia = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
	type: string,
	field: string,
): Promise<string> => {
	const { metadata, buffer } = await readBinary(ctx, itemIndex, field);
	const form = new FormData();
	form.append('media', buffer, {
		filename: metadata.fileName || `${type}.${metadata.fileExtension || 'bin'}`,
		contentType: metadata.mimeType,
		knownLength: buffer.length,
	});
	const { json } = await wechatWeComRequest(
		ctx,
		{
			method: 'POST',
			url: '/cgi-bin/webhook/upload_media',
			qs: { type },
			headers: form.getHeaders(),
			body: form,
		},
		{ credentialType: MESSAGE_PUSH_CREDENTIAL, itemIndex },
	);
	if (!json.media_id) {
		throw new NodeOperationError(ctx.getNode(), '消息推送上传文件接口未返回 media_id', {
			itemIndex,
		});
	}
	return json.media_id as string;
};

/** 构造文本消息体。 */
const buildText: MessageBuilder = async (ctx, itemIndex) => ({
	payload: pruneEmpty({
		content: ctx.getNodeParameter('content', itemIndex, ''),
		mentioned_list: splitList(ctx.getNodeParameter('mentioned_list', itemIndex, '')),
		mentioned_mobile_list: splitList(ctx.getNodeParameter('mentioned_mobile_list', itemIndex, '')),
	}),
});

/** 构造 Markdown 与 MarkdownV2 消息体。 */
const buildMarkdown: MessageBuilder = async (ctx, itemIndex) => ({
	payload: pruneEmpty({ content: ctx.getNodeParameter('content', itemIndex, '') }),
});

/** 构造图片消息体，图片超过 2MB 时报错。 */
const buildImage: MessageBuilder = async (ctx, itemIndex) => {
	const field = ctx.getNodeParameter('imageBinaryField', itemIndex, 'data') as string;
	const { buffer } = await readBinary(ctx, itemIndex, field);
	if (buffer.length > MAX_IMAGE_SIZE) {
		throw new NodeOperationError(ctx.getNode(), '图片不能超过 2MB', {
			itemIndex,
			description: `二进制字段「${field}」的大小为 ${buffer.length} 字节`,
		});
	}
	return {
		payload: {
			base64: buffer.toString('base64'),
			md5: createHash('md5').update(buffer).digest('hex'),
		},
	};
};

/** 构造图文消息体，文章数量须为 1 到 8 篇且每篇都有标题与链接。 */
export const buildNews: MessageBuilder = async (ctx, itemIndex) => {
	const { article = [] } = ctx.getNodeParameter('articles', itemIndex, {}) as {
		article?: IDataObject[];
	};
	if (article.length < 1 || article.length > MAX_ARTICLES) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「文章列表(articles)」需要 1 到 ${MAX_ARTICLES} 篇文章，当前为 ${article.length} 篇`,
			{ itemIndex },
		);
	}
	article.forEach((a, index) => {
		if (!a.title || !a.url) {
			throw new NodeOperationError(
				ctx.getNode(),
				`第 ${index + 1} 篇文章缺少「标题(title)」或「跳转链接(url)」`,
				{
					itemIndex,
				},
			);
		}
	});
	return {
		payload: {
			articles: article.map((a) =>
				pruneEmpty({ title: a.title, description: a.description, url: a.url, picurl: a.picurl }),
			),
		},
	};
};

/** 构造文件与语音消息体，选择二进制字段时先上传。 */
const buildMedia: MessageBuilder = async (ctx, itemIndex, msgtype) => {
	const source = ctx.getNodeParameter('mediaSource', itemIndex, 'binary') as string;
	const mediaId =
		source === 'mediaId'
			? (ctx.getNodeParameter('media_id', itemIndex, '') as string)
			: await uploadMedia(
					ctx,
					itemIndex,
					msgtype,
					ctx.getNodeParameter('mediaBinaryField', itemIndex, 'data') as string,
				);
	return { payload: { media_id: mediaId }, output: { media_id: mediaId } };
};

/** 构造模板卡片消息体，内容须为合法的 JSON 对象。 */
export const buildTemplateCard: MessageBuilder = async (ctx, itemIndex) => {
	const raw = ctx.getNodeParameter('template_card', itemIndex, '');
	let card: unknown = raw;
	if (typeof raw === 'string') {
		try {
			card = jsonParse(raw);
		} catch (error) {
			throw new NodeOperationError(ctx.getNode(), '「模板卡片内容(template_card)」不是合法 JSON', {
				itemIndex,
				description: error.message,
			});
		}
	}
	if (!isPlainObject(card)) {
		throw new NodeOperationError(
			ctx.getNode(),
			'「模板卡片内容(template_card)」不是合法 JSON：需要是一个 JSON 对象',
			{
				itemIndex,
			},
		);
	}
	return { payload: card };
};

/** 消息类型到构造函数的映射。 */
const BUILDERS: Record<string, MessageBuilder> = {
	text: buildText,
	markdown: buildMarkdown,
	markdown_v2: buildMarkdown,
	image: buildImage,
	news: buildNews,
	file: buildMedia,
	voice: buildMedia,
	template_card: buildTemplateCard,
};

/** 按消息类型构造请求体并调用消息推送发送接口。 */
export const execute = async (ctx: IExecuteFunctions, itemIndex: number): Promise<IDataObject> => {
	const msgtype = ctx.getNodeParameter('msgtype', itemIndex) as string;
	const build = BUILDERS[msgtype];
	if (!build) {
		throw new NodeOperationError(ctx.getNode(), `不支持的消息类型：${msgtype}`, { itemIndex });
	}
	const { payload, output = {} } = await build(ctx, itemIndex, msgtype);
	const { json } = await wechatWeComRequest(
		ctx,
		{ method: 'POST', url: '/cgi-bin/webhook/send', body: { msgtype, [msgtype]: payload } },
		{ credentialType: MESSAGE_PUSH_CREDENTIAL, itemIndex },
	);
	return { ...json, ...output };
};
