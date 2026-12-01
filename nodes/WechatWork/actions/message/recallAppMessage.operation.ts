import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '撤回应用消息',
	value: 'recallAppMessage',
	action: '撤回应用消息',
	description: '只能撤回 24 小时内发送的应用消息，微信插件端收到的消息不会被撤回',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/message/recall',
			body: { msgid: '={{$parameter.msgid}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '消息ID(msgid)',
		name: 'msgid',
		type: 'string',
		default: '',
		required: true,
		hint: '「发送应用消息」输出中的 msgid，只能撤回 24 小时内发送的消息',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['recallAppMessage'] } },
	properties,
);
