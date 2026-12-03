import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { buttonProperty, collapsedMenuRequest } from './buttons';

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
	buttonProperty,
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
export const buildRequest: RequestBuilder = collapsedMenuRequest({ option, description });
