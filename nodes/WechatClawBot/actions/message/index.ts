import { INodeProperties } from 'n8n-workflow';
import * as sendText from './sendText.operation';
import * as sendMedia from './sendMedia.operation';
import * as setTyping from './setTyping.operation';
import * as sendToolCallProgress from './sendToolCallProgress.operation';

export { sendText, sendMedia, setTyping, sendToolCallProgress };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'sendText',
		displayOptions: { show: { resource: ['message'] } },
		options: [sendText.option, sendMedia.option, setTyping.option, sendToolCallProgress.option],
	},
	...sendText.description,
	...sendMedia.description,
	...setTyping.description,
	...sendToolCallProgress.description,
];
