import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { RequestBuilder } from '../../WechatOfficialAccount.type';
import { buttonProperty, collapsedMenuRequest } from './buttons';

export const option: INodePropertyOptions = {
	name: '创建自定义菜单',
	value: 'createCustomMenu',
	action: '创建自定义菜单',
	description:
		'未认证的订阅号不可用；用户进入会话时距上次拉取菜单超过 5 分钟才会更新，取消关注后重新关注可立即看到',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/menu/create',
			body: {
				button: '={{$parameter.button}}',
			},
		},
	},
};

const properties: INodeProperties[] = [buttonProperty];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['menu'], operation: ['createCustomMenu'] } },
	properties,
);

/** v2 按 routing 取参后让带二级菜单的一级菜单只发送 name 与 sub_button。 */
export const buildRequest: RequestBuilder = collapsedMenuRequest({ option, description });
