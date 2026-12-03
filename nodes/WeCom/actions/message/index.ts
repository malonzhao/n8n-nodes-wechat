import { INodeProperties } from 'n8n-workflow';
import * as sendAppMessage from './sendAppMessage.operation';
import * as recallAppMessage from './recallAppMessage.operation';

export { sendAppMessage, recallAppMessage };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'sendAppMessage',
		displayOptions: { show: { resource: ['message'] } },
		options: [sendAppMessage.option, recallAppMessage.option],
	},
	...sendAppMessage.description,
	...recallAppMessage.description,
];
