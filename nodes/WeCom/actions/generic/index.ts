import { INodeProperties } from 'n8n-workflow';
import * as request from './request.operation';

export { request };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'request',
		displayOptions: { show: { resource: ['generic'] } },
		options: [request.option],
	},
	...request.description,
];
