import {
	IDataObject,
	IExecuteFunctions,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
} from 'n8n-workflow';
import { WechatOfficialAccountApi } from '../../../credentials/WechatOfficialAccountApi.credentials';
import * as resources from '../../../nodes/WechatOfficialAccount/actions';
import { ERRCODE_HINTS } from '../../../nodes/WechatOfficialAccount/GenericFunctions';
import { RequestBuilder } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.type';
import { BINARY_FIELD_LABEL, BINARY_PROPERTY_SUFFIX } from '../../../utils/WechatExecutor';
import {
	defaultsOf,
	displayNamesOf,
	FIELD_LABEL,
	fillField,
	hintEntriesOf,
	hintLabelsOf,
	invalidValuesOf,
	labelsIn,
	labelsOf,
	LocalError,
} from '../../helpers/displayNameConsistency';
import { createOfficialAccountContext, nodeProperties } from '../../helpers/officialAccount';

/** 参与一致性检查的公众号资源。 */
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

/** 返回资源下全部带 buildRequest 的操作模块。 */
const operationsOf = (resource: string): Array<[string, OperationModule]> =>
	Object.entries((resources as unknown as Record<string, Record<string, unknown>>)[resource])
		.filter(([, value]) => (value as OperationModule)?.option?.value !== undefined)
		.map(([name, value]) => [name, value as OperationModule] as [string, OperationModule])
		.filter(([, module]) => module.buildRequest !== undefined);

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

/** 凭证中各字段的显示名。 */
const CREDENTIAL_DISPLAY_NAMES = displayNamesOf(new WechatOfficialAccountApi().properties);

/** 返回在指定资源下显示的参数，未指定资源时返回全部参数。 */
const propertiesIn = (resource: string | undefined) =>
	resource === undefined
		? nodeProperties
		: nodeProperties.filter((property) =>
				(property.displayOptions?.show?.resource as string[] | undefined)?.includes(resource),
			);

describe('公众号：errcode 提示中的参数标签与显示名一致', () => {
	it('上传操作的「二进制字段」显示名与执行器报错使用的常量一致', () => {
		const binaryFields = nodeProperties.filter((property) =>
			property.name.endsWith(BINARY_PROPERTY_SUFFIX),
		);
		const operations = binaryFields.flatMap(
			(property) => (property.displayOptions?.show?.operation as string[] | undefined) ?? [],
		);
		expect(new Set(operations)).toEqual(
			new Set(['uploadTempMedia', 'createMaterial', 'uploadImage']),
		);
		for (const property of binaryFields) expect(property.displayName).toBe(BINARY_FIELD_LABEL);
	});

	it('至少有一条提示引用了参数标签', () => {
		const labels = hintEntriesOf(ERRCODE_HINTS).flatMap(([, , hint]) =>
			hintLabelsOf(hint, [BINARY_FIELD_LABEL]),
		);
		expect(labels).toContain('素材类型(type)');
		expect(labels).toContain(BINARY_FIELD_LABEL);
	});

	it.each(hintEntriesOf(ERRCODE_HINTS))(
		'%s 在资源 %s 下的提示引用的参数标签都能在该资源的参数或凭证的显示名中找到',
		(_errcode, resource, hint) => {
			const displayNames = [...displayNamesOf(propertiesIn(resource)), ...CREDENTIAL_DISPLAY_NAMES];
			for (const label of hintLabelsOf(hint, [BINARY_FIELD_LABEL])) {
				expect(displayNames).toContain(label);
			}
		},
	);
});
