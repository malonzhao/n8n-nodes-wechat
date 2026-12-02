import { IDataObject, INodeProperties } from 'n8n-workflow';
import { ErrcodeHints } from '../../utils/WechatExecutor';

/** 形如 `中文(接口字段名)` 的参数标签。 */
export const FIELD_LABEL = /^[^()]+\(([A-Za-z0-9_]+)\)$/;

/** 递归收集参数及 collection、fixedCollection 子参数的显示名。 */
export const displayNamesOf = (properties: unknown[]): string[] =>
	properties.flatMap((entry) => {
		const property = entry as IDataObject;
		const names = typeof property.displayName === 'string' ? [property.displayName] : [];
		const nested = [
			...(Array.isArray(property.options) ? property.options : []),
			...(Array.isArray(property.values) ? property.values : []),
		];
		return [...names, ...displayNamesOf(nested)];
	});

/** 文本中以 `(接口字段名)` 结尾、不跨越空白与标点的片段。 */
const LABEL_FRAGMENT = /[^\s「」，。：；、()]+\([A-Za-z0-9_]+\)/g;

/** 片段中位于参数标签之前、需要去掉的引导词。 */
const LABEL_LEAD = /^.*(?:的|填写|请把)/;

/** 从错误信息或说明中提取所有 `中文(接口字段名)` 形式的参数标签。 */
export const labelsIn = (text: string | undefined): string[] =>
	(text?.match(LABEL_FRAGMENT) ?? [])
		.map((fragment) => fragment.replace(LABEL_LEAD, ''))
		.filter((label) => FIELD_LABEL.test(label));

/** 返回把默认值中的表达式替换为整数字符串后的参数默认值。 */
export const defaultsOf = (properties: INodeProperties[]): IDataObject =>
	Object.fromEntries(
		properties.map((property) => {
			const value = property.default;
			const plain = typeof value === 'string' && value.startsWith('=') ? '1' : value;
			return [property.name, structuredClone(plain)];
		}),
	);

/** 本地校验错误的信息与说明。 */
export interface LocalError {
	message: string;
	description?: string;
}

/** 返回本地校验错误的信息与说明中的全部参数标签。 */
export const labelsOf = (error: LocalError | undefined): string[] =>
	error ? [...labelsIn(error.message), ...labelsIn(error.description)] : [];

/** 返回文本中「」包裹的全部片段。 */
export const quotedIn = (text: string): string[] =>
	[...text.matchAll(/「([^」]+)」/g)].map((match) => match[1]);

/** 返回 errcode 提示引用的参数标签：`中文(接口字段名)` 形式的标签，以及「」中属于 plainLabels 的无字段名显示名。 */
export const hintLabelsOf = (hint: string, plainLabels: string[]): string[] => [
	...labelsIn(hint),
	...quotedIn(hint).filter((text) => plainLabels.includes(text)),
];

/** 把 errcode 登记表展开为 [errcode, 资源, 提示] 列表，未限定资源的条目资源记为 undefined。 */
export const hintEntriesOf = (hints: ErrcodeHints): Array<[number, string | undefined, string]> =>
	Object.entries(hints).flatMap(([errcode, entry]) =>
		(Array.isArray(entry) ? entry : [entry]).map(
			(rule) => [Number(errcode), rule.resource, rule.hint] as [number, string | undefined, string],
		),
	);

/** 返回参数默认值的非法候选值：非整数、0、空对象、把 collection 中的单个字段改为非整数，以及把多值集合中的条目重复一遍。 */
export const invalidValuesOf = (value: unknown): IDataObject[string][] => {
	const candidates: IDataObject[string][] = ['abc', 0, {}];
	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		for (const [key, entry] of Object.entries(value)) {
			if (!Array.isArray(entry)) candidates.push({ ...structuredClone(value), [key]: 'abc' });
		}
		const doubled = Object.fromEntries(
			Object.entries(value).map(([key, entries]) => [
				key,
				Array.isArray(entries) ? [...entries, ...structuredClone(entries)] : entries,
			]),
		);
		candidates.push(doubled as IDataObject);
	}
	return candidates;
};

/** 按顺序取第一个或最后一个空字符串叶子并填上值，填写成功时返回 true。 */
const fillEmptyLeaf = (container: unknown, order: 'first' | 'last'): boolean => {
	if (container === null || typeof container !== 'object') return false;
	const record = container as Record<string, unknown>;
	const keys = Object.keys(record);
	for (const key of order === 'first' ? keys : [...keys].reverse()) {
		if (record[key] === '') {
			record[key] = 'x';
			return true;
		}
		if (fillEmptyLeaf(record[key], order)) return true;
	}
	return false;
};

/** 在参数中查找名为 field 的字段并填上值，字段是对象或数组时填写其中一个空叶子。 */
export const fillField = (container: unknown, field: string, order: 'first' | 'last'): boolean => {
	if (container === null || typeof container !== 'object') return false;
	const record = container as Record<string, unknown>;
	if (field in record) {
		if (record[field] === '' || record[field] === undefined) {
			record[field] = 'x';
			return true;
		}
		if (fillEmptyLeaf(record[field], order)) return true;
	}
	return Object.values(record).some((value) => fillField(value, field, order));
};
