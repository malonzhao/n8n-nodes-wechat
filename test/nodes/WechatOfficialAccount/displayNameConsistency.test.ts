import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
} from 'n8n-workflow';
import * as resources from '../../../nodes/WechatOfficialAccount/actions';
import { RequestBuilder } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.type';
import { createOfficialAccountContext } from '../../helpers/officialAccount';

/** 参与一致性检查的资源，后续资源在此追加。 */
const RESOURCES = [
	'comment',
	'customerService',
	'material',
	'draft',
	'publish',
	'menu',
	'template',
	'user',
	'response',
	'generic',
] as const;

/** 带 buildRequest 但没有任何引用参数标签的本地报错的操作。 */
const UNLABELED_OPERATIONS = new Set([
	'createDraft',
	'getPublish',
	'createCustomMenu',
	'createConditionalMenu',
	'getBlacklist',
]);

/** 操作模块中本测试用到的导出。 */
interface OperationModule {
	option: INodePropertyOptions;
	description: INodeProperties[];
	buildRequest?: RequestBuilder;
}

/** 形如 `中文(接口字段名)` 的参数标签。 */
const FIELD_LABEL = /^[^()]+\(([A-Za-z0-9_]+)\)$/;

/** 返回资源下全部带 buildRequest 的操作模块。 */
const operationsOf = (resource: string): Array<[string, OperationModule]> =>
	Object.entries((resources as unknown as Record<string, Record<string, unknown>>)[resource])
		.filter(([, value]) => (value as OperationModule)?.option?.value !== undefined)
		.map(([name, value]) => [name, value as OperationModule] as [string, OperationModule])
		.filter(([, module]) => module.buildRequest !== undefined);

/** 递归收集参数及 collection、fixedCollection 子参数的显示名。 */
const displayNamesOf = (properties: unknown[]): string[] =>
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
const labelsIn = (text: string | undefined): string[] =>
	(text?.match(LABEL_FRAGMENT) ?? [])
		.map((fragment) => fragment.replace(LABEL_LEAD, ''))
		.filter((label) => FIELD_LABEL.test(label));

/** 返回把默认值中的表达式替换为整数字符串后的参数默认值。 */
const defaultsOf = (properties: INodeProperties[]): IDataObject =>
	Object.fromEntries(
		properties.map((property) => {
			const value = property.default;
			const plain = typeof value === 'string' && value.startsWith('=') ? '1' : value;
			return [property.name, structuredClone(plain)];
		}),
	);

/** 本地校验错误的信息与说明。 */
interface LocalError {
	message: string;
	description?: string;
}

/** 调用 buildRequest，返回抛出的本地校验错误，没有报错时返回 undefined。 */
const tryBuild = async (
	module: OperationModule,
	resource: string,
	parameters: IDataObject,
): Promise<LocalError | undefined> => {
	const { ctx } = createOfficialAccountContext({
		parameters: { resource, operation: module.option.value, ...parameters },
	});
	try {
		await module.buildRequest!(ctx as unknown as IExecuteFunctions, 0);
		return undefined;
	} catch (error) {
		if (error instanceof NodeOperationError) {
			return { message: error.message, description: error.description ?? undefined };
		}
		throw error;
	}
};

/** 返回本地校验错误的信息与说明中的全部参数标签。 */
const labelsOf = (error: LocalError | undefined): string[] =>
	error ? [...labelsIn(error.message), ...labelsIn(error.description)] : [];

/** 返回参数默认值的非法候选值：非整数、0、空对象、把 collection 中的单个字段改为非整数，以及把多值集合中的条目重复一遍。 */
const invalidValuesOf = (value: unknown): IDataObject[string][] => {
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
const fillField = (container: unknown, field: string, order: 'first' | 'last'): boolean => {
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

/** 逐个把参数填为非法值，收集错误信息与说明中的标签。 */
const invalidValueLabels = async (module: OperationModule, resource: string): Promise<string[]> => {
	const base = defaultsOf(module.description);
	const labels: string[] = [];
	for (const name of Object.keys(base)) {
		for (const value of invalidValuesOf(base[name])) {
			const parameters = { ...structuredClone(base), [name]: value };
			labels.push(...labelsOf(await tryBuild(module, resource, parameters)));
		}
	}
	return labels;
};

/** 对每个选项参数的每个取值，按错误信息逐个补齐必填内容直到通过，收集途经的标签。 */
const requiredLabels = async (module: OperationModule, resource: string): Promise<string[]> => {
	const base = defaultsOf(module.description);
	const labels: string[] = [];
	const selectors = module.description.filter((property) => property.type === 'options');
	for (const selector of selectors) {
		for (const choice of (selector.options ?? []) as INodePropertyOptions[]) {
			for (const order of ['first', 'last'] as const) {
				const parameters = { ...structuredClone(base), [selector.name]: choice.value };
				const scope = parameters[String(choice.value)] ?? parameters;
				for (let attempt = 0; attempt < 20; attempt++) {
					const error = await tryBuild(module, resource, parameters);
					if (error === undefined || !error.message.endsWith('不能为空')) break;
					const found = labelsIn(error.message);
					labels.push(...labelsOf(error));
					const field = FIELD_LABEL.exec(found[found.length - 1] ?? '')?.[1];
					if (!field || !fillField(scope, field, order)) {
						throw new Error(`无法按「${error.message}」补齐 ${String(choice.value)} 的内容`);
					}
				}
				expect(await tryBuild(module, resource, parameters)).toBeUndefined();
			}
		}
	}
	return labels;
};

/** 全部参与检查的资源与操作。 */
const CASES = RESOURCES.flatMap((resource) =>
	operationsOf(resource).map(([name, module]) => [resource, name, module] as const),
);

describe('公众号：错误信息中的参数标签与显示名一致', () => {
	it('豁免清单中的操作都参与检查', () => {
		const names = CASES.map(([, name]) => name);
		for (const name of UNLABELED_OPERATIONS) expect(names).toContain(name);
	});

	it.each(CASES)(
		'%s.%s 报错时引用的参数标签都能在该操作的参数显示名中找到',
		async (resource, name, module) => {
			const labels = [
				...(await invalidValueLabels(module, resource)),
				...(await requiredLabels(module, resource)),
			];
			const displayNames = displayNamesOf(module.description);

			if (UNLABELED_OPERATIONS.has(name)) {
				expect(labels).toEqual([]);
				return;
			}
			expect(labels.length).toBeGreaterThan(0);
			for (const label of new Set(labels)) expect(displayNames).toContain(label);
		},
	);
});
