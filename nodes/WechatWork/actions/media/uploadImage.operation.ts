import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传图片',
	value: 'uploadImage',
	action: '上传图片',
	description: '上传图片并获得永久有效的图片 URL',
	routing: {
		request: {
			method: 'POST',
			url: '/cgi-bin/media/uploadimg',
			body: { mediaBINARY_PROPERTY_NAME: '={{$parameter.mediaBINARY_PROPERTY_NAME}}' },
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '二进制字段',
		name: 'mediaBINARY_PROPERTY_NAME',
		type: 'string',
		default: 'data',
		required: true,
		hint: '填写左侧输入面板中图片所在的二进制字段名，默认为 "data"；图片不超过 2MB，支持 JPG、PNG 格式',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['uploadImage'] } },
	properties,
);
