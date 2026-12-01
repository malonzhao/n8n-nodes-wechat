import { INodeProperties, INodePropertyOptions, updateDisplayOptions } from 'n8n-workflow';
import { Pagination } from '../../WechatOfficialAccount.type';
import { hideWhenReturnAll, returnAllProperty } from '../pagination';

export const option: INodePropertyOptions = {
	name: '查询拦截的模板消息',
	value: 'queryBlockTmplMsg',
	action: '查询拦截的模板消息',
	description: '仅已认证的服务号可用，每页最多 100 条',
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
		displayName: '模板消息ID(tmpl_msg_id)',
		name: 'tmpl_msg_id',
		type: 'string',
		default: '',
		required: true,
		hint: '被拦截的模板消息的 ID',
	},
	returnAllProperty(
		'开启后从 largest_id 为 0 开始按「分页大小(limit)」逐页获取，每条拦截记录输出为一个 item；关闭时只请求一页并原样输出响应',
	),
	hideWhenReturnAll({
		displayName: '上一页查询结果最大的ID(largest_id)',
		name: 'largest_id',
		type: 'number',
		default: 0,
		hint: '用于翻页，第一页填 0，之后填上一页结果中最大的 id',
		required: true,
	}),
	{
		displayName: '分页大小(limit)',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		description: 'Max number of results to return',
		hint: '每页最多 100 条',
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
