import { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { Pagination } from '@nodes/WechatWork/WechatWork.type';

/** 返回「返回全部」、单页数量与分页游标三个参数，单页数量上限由接口决定。 */
export const pageProperties = (maxLimit: number): INodeProperties[] => [
	{
		displayName: '返回全部',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		hint: '开启后按 next_cursor 自动翻页直到最后一页，每条记录输出为一个 item；关闭时只请求一页并原样输出响应',
	},
	{
		displayName: '单页数量',
		name: 'limit',
		type: 'number',
		// eslint-disable-next-line n8n-nodes-base/node-param-type-options-max-value-present
		typeOptions: { minValue: 1, maxValue: maxLimit },
		description: 'Max number of results to return',
		default: 50,
		hint: `每次请求返回的记录数，取值范围 1 ~ ${maxLimit}；开启「返回全部」时作为每页大小`,
	},
	{
		displayName: '分页游标',
		name: 'cursor',
		type: 'string',
		default: '',
		displayOptions: { hide: { returnAll: [true] } },
		hint: '上一页响应中的 next_cursor，首次请求不填',
	},
];

/** 读取单页数量与分页游标，开启返回全部时忽略游标。 */
export const readPageParams = (ctx: IExecuteFunctions, itemIndex: number): IDataObject => {
	const returnAll = ctx.getNodeParameter('returnAll', itemIndex, false) === true;
	return {
		cursor: returnAll ? '' : ctx.getNodeParameter('cursor', itemIndex, ''),
		limit: ctx.getNodeParameter('limit', itemIndex, 50),
	};
};

/** 按 next_cursor 翻页、在请求体中传 cursor 的分页声明。 */
export const cursorPagination = (itemsField: string): Pagination => ({
	itemsField,
	cursorParam: 'cursor',
	nextCursorField: 'next_cursor',
});
