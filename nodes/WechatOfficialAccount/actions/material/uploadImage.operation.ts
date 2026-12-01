import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';

export const option: INodePropertyOptions = {
	name: '上传图文消息图片',
	value: 'uploadImage',
	action: '上传图文消息图片',
	description: '仅支持 jpg、png 格式且小于 1MB，返回的 URL 用于草稿正文，不占用素材库的数量上限',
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
		hint: '输入 item 中存放要上传文件的二进制字段名，默认为 data',
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['material'], operation: ['uploadImage'] } },
	properties,
);
