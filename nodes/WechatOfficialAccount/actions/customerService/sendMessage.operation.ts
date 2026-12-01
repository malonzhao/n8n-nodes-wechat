import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest, isPlainObject, pruneEmpty } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';

export const option: INodePropertyOptions = {
	name: '发送客服消息',
	value: 'sendMessage',
	action: '发送客服消息',
	description: '仅已认证的公众号可用，只能在用户最近一次互动后的 48 小时内发送',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/message/custom/send',
			body: {
				customservice: '={{$parameter.customservice}}',
				touser: '={{$parameter.touser}}',
				msgtype: '={{$parameter.msgtype}}',
				text: '={{$parameter.text}}',
				image: '={{$parameter.image}}',
				voice: '={{$parameter.voice}}',
				video: '={{$parameter.video}}',
				music: '={{$parameter.music}}',
				news: '={{$parameter.news}}',
				mpnews: '={{$parameter.mpnews}}',
				mpnewsarticle: '={{$parameter.mpnewsarticle}}',
				msgmenu: '={{$parameter.msgmenu}}',
				wxcard: '={{$parameter.wxcard}}',
				miniprogrampage: '={{$parameter.miniprogrampage}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '客服信息(customservice)',
		name: 'customservice',
		type: 'collection',
		default: { kf_account: '' },
		options: [
			{
				displayName: '客服账号(kf_account)',
				name: 'kf_account',
				type: 'string',
				hint: '需要以指定客服账号发送时填写，格式为 账号前缀@公众号微信号，例如 test1@test',
				default: '',
			},
		],
	},
	{
		displayName: '用户OpenID(touser)',
		name: 'touser',
		type: 'string',
		required: true,
		default: '',
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
	{
		displayName: '消息类型(msgtype)',
		name: 'msgtype',
		type: 'options',
		required: true,
		default: 'text',
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '文本消息', value: 'text' },
			{ name: '图片消息', value: 'image' },
			{ name: '语音消息', value: 'voice' },
			{ name: '视频消息', value: 'video' },
			{ name: '音乐消息', value: 'music' },
			{ name: '图文消息(跳转到外链)', value: 'news' },
			{ name: '图文消息(跳转到图文消息页面)', value: 'mpnewsarticle' },
			{ name: '菜单消息', value: 'msgmenu' },
			{ name: '卡券消息', value: 'wxcard' },
			{ name: '小程序消息', value: 'miniprogrampage' },
		],
	},
	{
		displayName: '文本消息(text)',
		name: 'text',
		type: 'collection',
		default: { content: '' },
		options: [{ displayName: '内容(content)', name: 'content', type: 'string', default: '' }],
		displayOptions: { show: { msgtype: ['text'] } },
	},
	{
		displayName: '图片消息(image)',
		name: 'image',
		type: 'collection',
		default: { media_id: '' },
		options: [
			{
				displayName: '媒体文件ID(media_id)',
				name: 'media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传图片后返回的 media_id',
			},
		],
		displayOptions: { show: { msgtype: ['image'] } },
	},
	{
		displayName: '语音消息(voice)',
		name: 'voice',
		type: 'collection',
		default: { media_id: '' },
		options: [
			{
				displayName: '媒体文件ID(media_id)',
				name: 'media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传语音后返回的 media_id',
			},
		],
		displayOptions: { show: { msgtype: ['voice'] } },
	},
	{
		displayName: '视频消息(video)',
		name: 'video',
		type: 'collection',
		default: { media_id: '', thumb_media_id: '', title: '', description: '' },
		options: [
			{
				displayName: '媒体文件ID(media_id)',
				name: 'media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传视频后返回的 media_id',
			},
			{
				displayName: '缩略图媒体文件ID(thumb_media_id)',
				name: 'thumb_media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传缩略图后返回的 media_id',
			},
			{ displayName: '标题(title)', name: 'title', type: 'string', default: '' },
			{ displayName: '描述(description)', name: 'description', type: 'string', default: '' },
		],
		displayOptions: { show: { msgtype: ['video'] } },
	},
	{
		displayName: '音乐消息(music)',
		name: 'music',
		type: 'collection',
		default: { title: '', description: '', musicurl: '', hqmusicurl: '', thumb_media_id: '' },
		// eslint-disable-next-line n8n-nodes-base/node-param-collection-type-unsorted-items
		options: [
			{ displayName: '标题(title)', name: 'title', type: 'string', default: '' },
			{ displayName: '描述(description)', name: 'description', type: 'string', default: '' },
			{ displayName: '音乐链接(musicurl)', name: 'musicurl', type: 'string', default: '' },
			{
				displayName: '高质量音乐链接(hqmusicurl)',
				name: 'hqmusicurl',
				type: 'string',
				default: '',
			},
			{
				displayName: '缩略图媒体文件ID(thumb_media_id)',
				name: 'thumb_media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传缩略图后返回的 media_id',
			},
		],
		displayOptions: { show: { msgtype: ['music'] } },
	},
	{
		displayName: '图文消息(news)',
		name: 'news',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: { articles: [{ title: '', description: '', picurl: '', url: '' }] },
		hint: '最多 1 条图文',
		options: [
			{
				displayName: '图文消息',
				name: 'articles',
				values: [
					{
						displayName: '标题(title)',
						name: 'title',
						type: 'string',
						default: '',
						required: true,
					},
					{
						displayName: '描述(description)',
						name: 'description',
						type: 'string',
						default: '',
						required: true,
					},
					{
						displayName: '封面链接(picurl)',
						name: 'picurl',
						type: 'string',
						default: '',
						required: true,
						hint: '封面图片的链接地址',
					},
					{
						displayName: '跳转链接(url)',
						name: 'url',
						type: 'string',
						default: '',
						required: true,
						hint: '用户点击图文消息后打开的链接地址',
					},
				],
			},
		],
		displayOptions: { show: { msgtype: ['news'] } },
	},
	{
		displayName: '图文消息(mpnewsarticle)',
		name: 'mpnewsarticle',
		type: 'collection',
		default: { article_id: '' },
		options: [
			{
				displayName: '文章ID(article_id)',
				name: 'article_id',
				type: 'string',
				default: '',
				hint: '在「发布管理」中发布文章后获得的 article_id',
			},
		],
		displayOptions: { show: { msgtype: ['mpnewsarticle'] } },
	},
	{
		displayName: '菜单消息(msgmenu)',
		name: 'msgmenu',
		type: 'collection',
		default: { head_content: '', list: { list: [{ id: '', content: '' }] }, tail_content: '' },
		options: [
			{
				displayName: '菜单描述(head_content)',
				name: 'head_content',
				type: 'string',
				default: '',
				hint: '显示在菜单项前面的文字',
			},
			{
				displayName: '菜单结尾(tail_content)',
				name: 'tail_content',
				type: 'string',
				default: '',
				hint: '显示在菜单项后面的文字',
			},
			{
				displayName: '菜单内容(list)',
				name: 'list',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: '添加菜单项',
				hint: '至少添加一个菜单项，菜单值与菜单项文字都留空的菜单项不会发送',
				default: { list: [{ id: '', content: '' }] },
				options: [
					{
						displayName: '菜单内容',
						name: 'list',
						values: [
							// eslint-disable-next-line n8n-nodes-base/node-param-display-name-miscased-id
							{ displayName: '菜单值(id)', name: 'id', type: 'string', default: '' },
							{ displayName: '菜单项文字(content)', name: 'content', type: 'string', default: '' },
						],
					},
				],
			},
		],
		displayOptions: { show: { msgtype: ['msgmenu'] } },
	},
	{
		displayName: '卡券消息(wxcard)',
		name: 'wxcard',
		type: 'collection',
		default: { card_id: '' },
		options: [{ displayName: '卡券ID(card_id)', name: 'card_id', type: 'string', default: '' }],
		displayOptions: { show: { msgtype: ['wxcard'] } },
	},
	{
		displayName: '小程序消息(miniprogrampage)',
		name: 'miniprogrampage',
		type: 'collection',
		default: { title: '', appid: '', pagepath: '', thumb_media_id: '' },
		options: [
			{ displayName: '小程序卡片标题(title)', name: 'title', type: 'string', default: '' },
			{ displayName: '小程序AppID(appid)', name: 'appid', type: 'string', default: '' },
			{
				displayName: '小程序页面路径(pagepath)',
				name: 'pagepath',
				type: 'string',
				default: '',
				hint: '与小程序 app.json 中的页面路径一致，可带参数，例如 pages/index/index?foo=bar',
			},
			{
				displayName: '封面媒体文件ID(thumb_media_id)',
				name: 'thumb_media_id',
				type: 'string',
				default: '',
				hint: '在「素材管理」中上传图片后返回的 media_id，建议尺寸为 520*416',
			},
		],
		displayOptions: { show: { msgtype: ['miniprogrampage'] } },
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['sendMessage'] } },
	properties,
);

/** 消息内容中按路径取值的必填字段及其「显示名(接口字段名)」。 */
type RequiredField = [path: Array<string | number>, label: string];

/** 各消息类型在本地校验的必填字段，只列出新旧两版接口文档都标为必填的内容。 */
const REQUIRED_FIELDS: Record<string, RequiredField[]> = {
	text: [[['content'], '内容(content)']],
	image: [[['media_id'], '媒体文件ID(media_id)']],
	voice: [[['media_id'], '媒体文件ID(media_id)']],
	video: [
		[['media_id'], '媒体文件ID(media_id)'],
		[['thumb_media_id'], '缩略图媒体文件ID(thumb_media_id)'],
	],
	music: [
		[['musicurl'], '音乐链接(musicurl)'],
		[['thumb_media_id'], '缩略图媒体文件ID(thumb_media_id)'],
	],
	news: [
		[['articles', 0, 'title'], '标题(title)'],
		[['articles', 0, 'url'], '跳转链接(url)'],
	],
	mpnewsarticle: [[['article_id'], '文章ID(article_id)']],
	wxcard: [[['card_id'], '卡券ID(card_id)']],
	miniprogrampage: [
		[['title'], '小程序卡片标题(title)'],
		[['appid'], '小程序AppID(appid)'],
		[['pagepath'], '小程序页面路径(pagepath)'],
		[['thumb_media_id'], '封面媒体文件ID(thumb_media_id)'],
	],
};

/** 菜单消息中每个菜单项必填的字段及其「显示名(接口字段名)」。 */
const MENU_ITEM_FIELDS: Array<[key: string, label: string]> = [
	['id', '菜单值(id)'],
	['content', '菜单项文字(content)'],
];

/** 按路径读取消息内容中的字段，路径中途不是对象或数组时返回 undefined。 */
const readField = (content: unknown, path: Array<string | number>): unknown =>
	path.reduce<unknown>(
		(value, key) =>
			isPlainObject(value) || Array.isArray(value)
				? (value as Record<string | number, unknown>)[key]
				: undefined,
		content,
	);

/** 判断字段是否已填写，去掉首尾空白后为空的字符串视为未填写。 */
const isFilled = (value: unknown): boolean =>
	value !== undefined && value !== null && String(value).trim() !== '';

/** 返回消息内容中第一个缺失的必填字段说明，全部已填写时返回 undefined。 */
const findMissingField = (msgtype: string, content: unknown): string | undefined => {
	if (msgtype === 'msgmenu') {
		const list = readField(content, ['list']);
		if (!Array.isArray(list) || !list.length) return '「菜单内容(list)」';
		for (let i = 0; i < list.length; i++) {
			const missing = MENU_ITEM_FIELDS.find(([key]) => !isFilled(readField(list[i], [key])));
			if (missing) return `第 ${i + 1} 个「菜单内容」的「${missing[1]}」`;
		}
		return undefined;
	}
	const label = (REQUIRED_FIELDS[msgtype] ?? []).find(
		([path]) => !isFilled(readField(content, path)),
	)?.[1];
	return label === undefined ? undefined : `「${label}」`;
};

/** 返回消息类型在表单中的选项名，找不到时返回消息类型本身。 */
const msgtypeLabel = (msgtype: string): string => {
	const options = (properties.find((property) => property.name === 'msgtype')?.options ??
		[]) as INodePropertyOptions[];
	return options.find((entry) => entry.value === msgtype)?.name ?? msgtype;
};

/** 所选消息类型缺少必填内容时抛出指出字段的 NodeOperationError。 */
const assertRequiredFields = (
	ctx: IExecuteFunctions,
	msgtype: string,
	content: unknown,
	itemIndex: number,
): void => {
	const missing = findMissingField(msgtype, content);
	if (missing === undefined) return;
	const typeLabel = msgtypeLabel(msgtype);
	throw new NodeOperationError(ctx.getNode(), `${typeLabel}的${missing}不能为空`, {
		itemIndex,
		description: `请填写${missing}后重试`,
	});
};

/** v2 按 routing 取参后校验所选消息类型的必填内容，请求体只保留 touser、msgtype、该类型的内容与客服账号。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const params = options.body as IDataObject;
	const msgtype = String(params.msgtype ?? '');
	const content = params[msgtype];
	assertRequiredFields(ctx, msgtype, content, itemIndex);
	const kfAccount = (params.customservice as IDataObject | undefined)?.kf_account;
	const body = pruneEmpty({
		touser: params.touser,
		msgtype,
		[msgtype]: content,
		customservice: isFilled(kfAccount) ? { kf_account: kfAccount } : undefined,
	}) as IDataObject;
	return { ...options, body: body ?? {} };
};
