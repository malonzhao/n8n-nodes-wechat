import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	updateDisplayOptions,
} from 'n8n-workflow';
import { buildRoutingRequest } from '../../../../utils/WechatExecutor';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { collapseParentButtons } from './buttons';

export const option: INodePropertyOptions = {
	name: '创建个性化菜单',
	value: 'createConditionalMenu',
	action: '创建个性化菜单',
	description: '需先创建自定义菜单作为默认菜单，仅已认证的公众号可用，每天最多调用 2000 次',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/menu/addconditional',
			body: {
				button: '={{$parameter.button}}',
				matchrule: '={{$parameter.matchrule}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '一级菜单(button)',
		name: 'button',
		hint: '最多 3 个',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: { button: [{ name: '', type: 'click', key: '' }] },
		placeholder: '添加一级菜单',
		options: [
			{
				displayName: '菜单配置',
				name: 'button',
				// eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
				values: [
					{
						displayName: '菜单类型(type)',
						name: 'type',
						type: 'options',
						default: 'click',
						// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
						options: [
							{ name: '点击事件', value: 'click' },
							{ name: '查看网页', value: 'view' },
							{ name: '扫码推事件', value: 'scancode_push' },
							{ name: '扫码推事件且弹出提示框', value: 'scancode_waitmsg' },
							{ name: '系统拍照发图', value: 'pic_sysphoto' },
							{ name: '拍照或者相册发图', value: 'pic_photo_or_album' },
							{ name: '微信相册发图', value: 'pic_weixin' },
							{ name: '发送位置', value: 'location_select' },
							{ name: '下发消息', value: 'media_id', description: '下发图片、语音或视频永久素材' },
							{
								name: '图文消息',
								value: 'article_id',
								description: '以卡片形式下发已发布的文章',
							},
							{
								name: '图文消息(仅查看)',
								value: 'article_view_limited',
								description:
									'跳转到已发布的文章，仅可查看、无法分享，专为第三方平台旗下未认证的公众号提供',
							},
							{ name: '小程序', value: 'miniprogram' },
						],
					},
					{
						displayName: '菜单名称(name)',
						name: 'name',
						type: 'string',
						default: '',
						hint: '不超过 16 个字节',
						required: true,
					},
					{
						displayName: '菜单KEY值(key)',
						name: 'key',
						type: 'string',
						default: '',
						displayOptions: {
							show: {
								type: [
									'click',
									'scancode_push',
									'scancode_waitmsg',
									'pic_sysphoto',
									'pic_photo_or_album',
									'pic_weixin',
									'location_select',
								],
							},
						},
						hint: '用户点击菜单时随事件推送的 EventKey，不超过 128 个字节',
					},
					{
						displayName: '网页链接(url)',
						name: 'url',
						type: 'string',
						default: '',
						hint: '必填，用户点击菜单时打开的链接，不超过 1024 个字节；菜单类型为小程序时，在不支持小程序的旧版客户端中打开',
						displayOptions: { show: { type: ['view', 'miniprogram'] } },
					},
					{
						displayName: '媒体文件ID(media_id)',
						name: 'media_id',
						type: 'string',
						default: '',
						displayOptions: { show: { type: ['media_id'] } },
						hint: '在「素材管理」中上传永久素材后返回的 media_id，支持图片、语音、视频',
					},
					{
						displayName: '小程序AppID(appid)',
						name: 'appid',
						type: 'string',
						default: '',
						hint: '必填，仅已认证的账号可配置',
						displayOptions: { show: { type: ['miniprogram'] } },
					},
					{
						displayName: '小程序页面路径(pagepath)',
						name: 'pagepath',
						type: 'string',
						default: '',
						hint: '必填，要打开的小程序页面路径，仅已认证的账号可配置',
						displayOptions: { show: { type: ['miniprogram'] } },
					},
					{
						displayName: '文章ID(article_id)',
						name: 'article_id',
						hint: '在「发布管理」中发布文章后获得的 article_id',
						type: 'string',
						default: '',
						displayOptions: { show: { type: ['article_id', 'article_view_limited'] } },
					},
					{
						displayName: '二级菜单(sub_button)',
						name: 'sub_button',
						hint: '每个一级菜单最多 5 个',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						default: { sub_button: [] },
						placeholder: '添加二级菜单',
						options: [
							{
								displayName: '二级菜单配置',
								name: 'sub_button',
								// eslint-disable-next-line n8n-nodes-base/node-param-fixed-collection-type-unsorted-items
								values: [
									{
										displayName: '菜单类型(type)',
										name: 'type',
										type: 'options',
										default: 'click',
										// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
										options: [
											{ name: '点击事件', value: 'click' },
											{ name: '查看网页', value: 'view' },
											{ name: '扫码推事件', value: 'scancode_push' },
											{ name: '扫码推事件且弹出提示框', value: 'scancode_waitmsg' },
											{ name: '系统拍照发图', value: 'pic_sysphoto' },
											{ name: '拍照或者相册发图', value: 'pic_photo_or_album' },
											{ name: '微信相册发图', value: 'pic_weixin' },
											{ name: '发送位置', value: 'location_select' },
											{
												name: '下发消息',
												value: 'media_id',
												description: '下发图片、语音或视频永久素材',
											},
											{
												name: '图文消息',
												value: 'article_id',
												description: '以卡片形式下发已发布的文章',
											},
											{
												name: '图文消息(仅查看)',
												value: 'article_view_limited',
												description:
													'跳转到已发布的文章，仅可查看、无法分享，专为第三方平台旗下未认证的公众号提供',
											},
											{ name: '小程序', value: 'miniprogram' },
										],
									},
									{
										displayName: '菜单名称(name)',
										name: 'name',
										type: 'string',
										default: '',
										hint: '不超过 60 个字节',
										required: true,
									},
									{
										displayName: '菜单KEY值(key)',
										name: 'key',
										type: 'string',
										default: '',
										hint: '用户点击菜单时随事件推送的 EventKey，不超过 128 个字节',
										displayOptions: {
											show: {
												type: [
													'click',
													'scancode_push',
													'scancode_waitmsg',
													'pic_sysphoto',
													'pic_photo_or_album',
													'pic_weixin',
													'location_select',
												],
											},
										},
									},
									{
										displayName: '网页链接(url)',
										name: 'url',
										type: 'string',
										default: '',
										hint: '必填，用户点击菜单时打开的链接，不超过 1024 个字节；菜单类型为小程序时，在不支持小程序的旧版客户端中打开',
										displayOptions: { show: { type: ['view', 'miniprogram'] } },
									},
									{
										displayName: '媒体文件ID(media_id)',
										name: 'media_id',
										type: 'string',
										default: '',
										displayOptions: { show: { type: ['media_id'] } },
										hint: '在「素材管理」中上传永久素材后返回的 media_id，支持图片、语音、视频',
									},
									{
										displayName: '小程序AppID(appid)',
										name: 'appid',
										type: 'string',
										default: '',
										hint: '必填，仅已认证的账号可配置',
										displayOptions: { show: { type: ['miniprogram'] } },
									},
									{
										displayName: '小程序页面路径(pagepath)',
										name: 'pagepath',
										type: 'string',
										default: '',
										hint: '必填，要打开的小程序页面路径，仅已认证的账号可配置',
										displayOptions: { show: { type: ['miniprogram'] } },
									},
									{
										displayName: '文章ID(article_id)',
										name: 'article_id',
										hint: '在「发布管理」中发布文章后获得的 article_id',
										type: 'string',
										default: '',
										displayOptions: { show: { type: ['article_id', 'article_view_limited'] } },
									},
								],
							},
						],
					},
				],
			},
		],
	},
	{
		displayName: '菜单匹配规则(matchrule)',
		name: 'matchrule',
		type: 'collection',
		hint: '至少填写一项匹配条件',
		default: { tag_id: '', client_platform_type: '' },
		options: [
			{
				displayName: '标签ID(tag_id)',
				name: 'tag_id',
				type: 'string',
				hint: '在「用户管理」的「获取标签」中获得的标签 ID',
				default: '',
			},
			{
				displayName: '客户端类型(client_platform_type)',
				name: 'client_platform_type',
				type: 'options',
				default: '',
				options: [
					{ name: '全部', value: '' },
					{ name: 'IOS', value: '1' },
					{ name: 'Android', value: '2' },
					{ name: '其他', value: '3' },
				],
			},
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['createConditionalMenu'] } },
	properties,
);

/** v2 按 routing 取参后让带二级菜单的一级菜单只发送 name 与 sub_button。 */
export const buildRequest: RequestBuilder = (ctx, itemIndex) => {
	const options = buildRoutingRequest(ctx, { option, description }, itemIndex);
	const body = options.body as IDataObject;
	if (body.button === undefined) return options;
	return {
		...options,
		body: { ...body, button: collapseParentButtons(body.button) as IDataObject[] },
	};
};
