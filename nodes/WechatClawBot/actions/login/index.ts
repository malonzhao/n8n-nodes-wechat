import { INodeProperties } from 'n8n-workflow';
import * as getLoginQrcode from './getLoginQrcode.operation';
import * as getQrcodeStatus from './getQrcodeStatus.operation';

export { getLoginQrcode, getQrcodeStatus };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'getLoginQrcode',
		displayOptions: { show: { resource: ['login'] } },
		options: [getLoginQrcode.option, getQrcodeStatus.option],
	},
	...getLoginQrcode.description,
	...getQrcodeStatus.description,
];
