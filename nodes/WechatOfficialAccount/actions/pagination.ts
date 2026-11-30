import { INodeProperties } from 'n8n-workflow';

/** 返回仅 v2 显示的「返回全部」参数，hint 为该操作的中文说明。 */
export const returnAllProperty = (hint: string): INodeProperties => ({
	displayName: '返回全部',
	name: 'returnAll',
	type: 'boolean',
	default: false,
	displayOptions: { show: { '@version': [2] } },
	description: 'Whether to return all results or only up to a given limit',
	hint,
});

/** 给参数加上开启「返回全部」时隐藏的条件，保留已有的 displayOptions。 */
export const hideWhenReturnAll = (property: INodeProperties): INodeProperties => ({
	...property,
	displayOptions: {
		...property.displayOptions,
		hide: { ...property.displayOptions?.hide, returnAll: [true] },
	},
});
