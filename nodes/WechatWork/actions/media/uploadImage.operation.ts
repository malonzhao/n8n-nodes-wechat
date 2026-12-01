import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传图片',
	value: 'uploadImage',
	action: '上传图片',
	description:
		'返回永久有效的图片链接，只能用于图文消息正文、客户欢迎语等企业微信内的场景，每个企业每天最多上传 1000 张',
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
		hint: '输入 item 中存放图片的二进制字段名，默认为 data；图片大小在 5 字节到 2MB 之间，支持 JPG、PNG 格式',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['media'], operation: ['uploadImage'] } },
	properties,
);
