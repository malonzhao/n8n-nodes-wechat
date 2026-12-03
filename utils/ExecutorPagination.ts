import { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { isPlainObject } from './ExecutorRequest';
import { LegacyPagination, Pagination } from './ExecutorTypes';

/** 按点号路径读取对象中的字段，路径中途不是对象时返回 undefined。 */
export const readPath = (data: unknown, path: string): unknown =>
	path
		.split('.')
		.reduce<unknown>((value, key) => (isPlainObject(value) ? value[key] : undefined), data);

/** 把记录字段的值统一为记录列表，数组原样返回，单个对象视为一条记录，其他值视为没有记录。 */
export const toRecordList = (value: unknown): unknown[] => {
	if (Array.isArray(value)) return value;
	if (isPlainObject(value)) return [value];
	return [];
};

/** 判断游标是否为空。 */
const isEmptyCursor = (value: unknown): boolean =>
	value === undefined || value === null || value === '';

/** 从请求参数中读取每页大小，未声明或不是正数时返回 undefined。 */
const readPageSize = (params: IDataObject, pageSizeParam?: string): number | undefined => {
	if (!pageSizeParam) return undefined;
	const size = Number(params[pageSizeParam]);
	return Number.isFinite(size) && size > 0 ? size : undefined;
};

/** 返回本页记录中 idField 按数值取的最大值，没有可用的数值时返回 undefined。 */
const maxRecordId = (list: unknown[], idField: string): number | undefined => {
	const ids = list
		.map((record) => (isPlainObject(record) ? Number(record[idField]) : NaN))
		.filter((id) => Number.isFinite(id));
	return ids.length ? Math.max(...ids) : undefined;
};

/** 声明了 kind 的分页在翻完一页后的结果：结束，或携带下一页的游标及其来源说明。 */
type PageStep = { done: true } | { done: false; cursor: unknown; source: string };

/** 按分页声明计算第一页的游标，undefined 表示第一页不携带游标参数。 */
export const firstPageCursor = (pagination: Exclude<Pagination, LegacyPagination>): unknown => {
	if (pagination.kind === 'offset') return 0;
	return pagination.firstCursor;
};

/** 按分页声明返回存放游标或偏移量的请求参数名。 */
export const cursorParamOf = (pagination: Exclude<Pagination, LegacyPagination>): string =>
	pagination.kind === 'offset' ? pagination.offsetParam : pagination.cursorParam;

/** 按分页声明与本页响应判定是否结束，未结束时给出下一页的游标。 */
export const nextPageStep = (
	pagination: Exclude<Pagination, LegacyPagination>,
	json: IDataObject,
	list: unknown[],
	params: IDataObject,
	cursor: unknown,
	fetched: number,
): PageStep => {
	if (pagination.kind === 'offset') {
		const total = Number(readPath(json, pagination.totalField));
		if (fetched >= total) return { done: true };
		return {
			done: false,
			cursor: Number(cursor) + list.length,
			source: `计算出的 ${pagination.offsetParam} `,
		};
	}
	const pageSize = readPageSize(params, pagination.pageSizeParam);
	if (pageSize !== undefined && list.length < pageSize) return { done: true };
	if (pagination.kind === 'maxId') {
		const next = maxRecordId(list, pagination.idField);
		if (next === undefined) return { done: true };
		return { done: false, cursor: next, source: `返回记录中 ${pagination.idField} 的最大值` };
	}
	const next = readPath(json, pagination.nextCursorField);
	if (isEmptyCursor(next)) return { done: true };
	return { done: false, cursor: next, source: `返回的 ${pagination.nextCursorField} ` };
};

/** 把单条记录转换为输出 item，字符串记录在声明了 wrapKey 时包装为对象。 */
export const toPageRecord = (record: unknown, wrapKey?: string): INodeExecutionData => {
	if (typeof record === 'string' && wrapKey) return { json: { [wrapKey]: record } };
	return { json: (record ?? {}) as IDataObject };
};
