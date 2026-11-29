import { INodeProperties } from 'n8n-workflow';
import * as sendMessage from './sendMessage.operation';

export { sendMessage };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'sendMessage',
		displayOptions: { show: { resource: ['messagePush'] } },
		options: [sendMessage.option],
	},
	...sendMessage.description,
];
