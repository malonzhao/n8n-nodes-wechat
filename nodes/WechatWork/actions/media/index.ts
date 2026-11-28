import { INodeProperties } from 'n8n-workflow';
import * as uploadTempMedia from './uploadTempMedia.operation';
import * as uploadImage from './uploadImage.operation';
import * as getTempMedia from './getTempMedia.operation';

export { uploadTempMedia, uploadImage, getTempMedia };

export const description: INodeProperties[] = [
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		default: 'uploadTempMedia',
		displayOptions: { show: { resource: ['media'] } },
		options: [uploadTempMedia.option, uploadImage.option, getTempMedia.option],
	},
	...uploadTempMedia.description,
	...uploadImage.description,
	...getTempMedia.description,
];
