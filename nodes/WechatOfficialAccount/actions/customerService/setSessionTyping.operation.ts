import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '设置客服输入状态',
	value: 'setSessionTyping',
	action: '设置客服输入状态',
	description:
		'仅已认证的公众号可用，需在 30 秒内与该用户有过消息交互，已处于正在输入状态时不能重复下发',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/message/custom/typing',
			body: {
				touser: '={{$parameter.touser}}',
				command: '={{$parameter.command}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '用户OpenID(touser)',
		name: 'touser',
		type: 'string',
		required: true,
		default: '',
		hint: '用户在本公众号下的 OpenID，例如 Trigger 输出中的 fromusername',
	},
	{
		displayName: '命令(command)',
		name: 'command',
		type: 'options',
		required: true,
		default: 'Typing',
		options: [
			{ name: '正在输入', value: 'Typing' },
			{ name: '取消正在输入', value: 'CancelTyping' },
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['customerService'], operation: ['setSessionTyping'] } },
	properties,
);
