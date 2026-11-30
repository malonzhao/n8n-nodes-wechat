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
const RESOURCES = ['comment', 'customerService'] as const;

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

/** 从本地校验的错误信息中提取参数标签。 */
const labelsIn = (message: string): string[] => {
	const integer = /^(.+) 必须是整数：/.exec(message);
	if (integer) return [integer[1]];
	const empty = /^(.+)不能为空$/.exec(message);
	if (empty) return empty[1].split('的').filter((segment) => FIELD_LABEL.test(segment));
	return [];
};

/** 返回把默认值中的表达式替换为整数字符串后的参数默认值。 */
const defaultsOf = (properties: INodeProperties[]): IDataObject =>
	Object.fromEntries(
		properties.map((property) => {
			const value = property.default;
			const plain = typeof value === 'string' && value.startsWith('=') ? '1' : value;
			return [property.name, structuredClone(plain)];
		}),
	);

/** 调用 buildRequest，返回抛出的本地校验错误信息，没有报错时返回 undefined。 */
const tryBuild = async (
	module: OperationModule,
	resource: string,
	parameters: IDataObject,
): Promise<string | undefined> => {
	const { ctx } = createOfficialAccountContext({
		parameters: { resource, operation: module.option.value, ...parameters },
	});
	try {
		await module.buildRequest!(ctx as unknown as IExecuteFunctions, 0);
		return undefined;
	} catch (error) {
		if (error instanceof NodeOperationError) return error.message;
		throw error;
	}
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

/** 逐个把整数候选参数填为非法值，收集错误信息中的标签。 */
const integerLabels = async (module: OperationModule, resource: string): Promise<string[]> => {
	const base = defaultsOf(module.description);
	const labels: string[] = [];
	for (const name of Object.keys(base)) {
		const message = await tryBuild(module, resource, { ...base, [name]: 'abc' });
		if (message?.includes(' 必须是整数：abc')) labels.push(...labelsIn(message));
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
					const message = await tryBuild(module, resource, parameters);
					if (message === undefined || !message.endsWith('不能为空')) break;
					const found = labelsIn(message);
					labels.push(...found);
					const field = FIELD_LABEL.exec(found[found.length - 1] ?? '')?.[1];
					if (!field || !fillField(scope, field, order)) {
						throw new Error(`无法按「${message}」补齐 ${String(choice.value)} 的内容`);
					}
				}
				expect(await tryBuild(module, resource, parameters)).toBeUndefined();
			}
		}
	}
	return labels;
};

describe.each(RESOURCES)('公众号 %s：错误信息中的参数标签与显示名一致', (resource) => {
	it.each(operationsOf(resource))(
		'%s 报错时引用的参数标签都能在该操作的参数显示名中找到',
		async (_, module) => {
			const labels = [
				...(await integerLabels(module, resource)),
				...(await requiredLabels(module, resource)),
			];
			const displayNames = displayNamesOf(module.description);

			expect(labels.length).toBeGreaterThan(0);
			for (const label of new Set(labels)) expect(displayNames).toContain(label);
		},
	);
});
