import { INodeProperties } from 'n8n-workflow';
import * as sendBotMessage from './sendBotMessage.operation';

export { sendBotMessage };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'sendBotMessage',
		displayOptions: { show: { resource: ['webhook'] } },
		options: [sendBotMessage.option],
	},
	...sendBotMessage.description,
];
