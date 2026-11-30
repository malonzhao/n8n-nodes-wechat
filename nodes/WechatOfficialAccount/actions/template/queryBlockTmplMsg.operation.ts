import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '查询拦截的模板消息',
	value: 'queryBlockTmplMsg',
	action: '查询拦截的模板消息',
	routing: {
		request: {
			method: 'POST',
			url: '/wxa/sec/queryblocktmplmsg',
			body: {
				tmpl_msg_id: '={{$parameter.tmpl_msg_id}}',
				largest_id: '={{$parameter.largest_id}}',
				limit: '={{$parameter.limit}}',
			},
		},
	},
};

const properties: INodeProperties[] = [
	{
		displayName: '模板消息ID',
		name: 'tmpl_msg_id',
		type: 'string',
		default: '',
		required: true,
	},
	returnAllProperty(
		'开启后从 largest_id 为 0 开始按「分页大小」逐页获取，每条拦截记录输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '上一页查询结果最大的ID',
		name: 'largest_id',
		type: 'number',
		default: 0,
		hint: '说明：用于翻页，第一次传0',
		required: true,
	}),
	{
		displayName: '分页大小',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		description: 'Max number of results to return',
		// eslint-disable-next-line n8n-nodes-base/node-param-default-wrong-for-limit
		default: 10,
		required: true,
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['template'], operation: ['queryBlockTmplMsg'] } },
	properties,
);

/** 本操作「返回全部」的翻页声明。 */
export const pagination: Pagination = {
	kind: 'maxId',
	itemsPath: 'msginfo',
	cursorParam: 'largest_id',
	idField: 'id',
	pageSizeParam: 'limit',
	firstCursor: 0,
};
