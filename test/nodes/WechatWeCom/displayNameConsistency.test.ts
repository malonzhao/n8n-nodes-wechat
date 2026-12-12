import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
	NodeTypeAndVersion,
} from 'n8n-workflow';
import { WechatWeComApi } from '../../../credentials/WechatWeComApi.credentials';
import { WechatWeComMessagePushApi } from '../../../credentials/WechatWeComMessagePushApi.credentials';
import * as resources from '../../../nodes/WechatWeCom/actions';
import { ERRCODE_HINTS } from '../../../nodes/WechatWeCom/GenericFunctions';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { BINARY_FIELD_LABEL, BINARY_PROPERTY_SUFFIX } from '../../../utils/WechatExecutor';
import {
	defaultsOf,
	displayNamesOf,
	hintEntriesOf,
	hintLabelsOf,
	invalidValuesOf,
	labelsOf,
	LocalError,
} from '../../helpers/displayNameConsistency';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';
import { AES_KEY } from '../../helpers/wechatWeComCrypto';

const node = new WechatWeCom();

/** 带本地校验但没有任何引用参数标签的报错的操作。 */
const UNLABELED_OPERATIONS = new Set([
	'updateCustomerRemark',
	'getGroupChatList',
	'getGroupChatDetail',
	'request',
]);

/** 让执行越过前置校验、进入各消息类型分支所需的参数。 */
const FIXTURES: Record<string, IDataObject> = {
	sendAppMessage: { touser: 'zhangsan' },
};

/** 响应方式为被动回复的上游 Wechat WeCom Trigger。 */
const passiveTrigger = {
	name: '回调',
	type: 'n8n-nodes-wechat.wechatWeComTrigger',
	typeVersion: 1,
	disabled: false,
	parameters: { token: 'TOKEN', aesKey: AES_KEY, responseMode: 'passive' },
} as NodeTypeAndVersion;

/** 两种凭证都已配置且 token 未过期的凭证集合。 */
const CREDENTIALS = {
	wechatWeComApi: {
		baseURL: 'https://qyapi.weixin.qq.com',
		corpid: 'ww1',
		corpsecret: 's1',
		agentid: '1000002',
		sessionToken: 'T',
		expiresAt: Date.now() + 3600 * 1000,
	},
	wechatWeComMessagePushApi: { key: 'k' },
};

/** 操作模块中本测试用到的导出。 */
interface OperationModule {
	option: INodePropertyOptions;
	execute?: unknown;
	buildRequest?: unknown;
}

/** 返回资源下有自定义执行或 buildRequest 的操作，资源本身带 execute 时返回全部操作。 */
const operationsOf = (resource: string): Array<[string, OperationModule]> => {
	const exports = (resources as unknown as Record<string, Record<string, unknown>>)[resource];
	return Object.entries(exports)
		.filter(([, value]) => (value as OperationModule)?.option?.value !== undefined)
		.map(([name, value]) => [name, value as OperationModule] as [string, OperationModule])
		.filter(
			([, module]) =>
				exports.execute !== undefined ||
				module.execute !== undefined ||
				module.buildRequest !== undefined,
		);
};

/** 返回节点中在指定资源与操作下显示的参数，不含资源与操作本身。 */
const propertiesOf = (resource: string, operation: string): INodeProperties[] =>
	node.description.properties.filter((property) => {
		const show = property.displayOptions?.show;
		return (
			!['resource', 'operation'].includes(property.name) &&
			(show?.resource as string[] | undefined)?.includes(resource) &&
			(!show?.operation || (show.operation as string[]).includes(operation))
		);
	});

/** 返回多值 fixedCollection 只含一个空条目时的取值，其他参数返回空列表。 */
const emptyEntryOf = (property: INodeProperties): IDataObject[] =>
	property.type === 'fixedCollection' && property.typeOptions?.multipleValues
		? ((property.options ?? []) as Array<{ name: string; values: INodeProperties[] }>).map(
				(option) => ({ [option.name]: [defaultsOf(option.values)] }),
			)
		: [];

/** 以节点入口执行一次，返回抛出的本地校验错误，没有报错时返回 undefined。 */
const tryRun = async (
	resource: string,
	operation: string,
	parameters: IDataObject,
): Promise<LocalError | undefined> => {
	const { ctx, httpRequestWithAuthentication } = createFakeContext({
		parameters: { resource, operation, ...parameters },
		credentials: CREDENTIALS,
		parentNodes: [passiveTrigger],
	});
	httpRequestWithAuthentication.mockResolvedValue(
		fullResponse({ errcode: 0, errmsg: 'ok', media_id: 'M' }),
	);
	try {
		await node.execute.call(ctx);
		return undefined;
	} catch (error) {
		if (error instanceof NodeOperationError && !error.message.includes('未定义的')) {
			return { message: error.message, description: error.description ?? undefined };
		}
		throw error;
	}
};

/** 依次以默认值、每个选项取值以及每个参数的非法值执行，收集错误信息与说明中的标签。 */
const collectLabels = async (resource: string, operation: string): Promise<string[]> => {
	const properties = propertiesOf(resource, operation);
	const defaults = defaultsOf(properties);
	const base = { ...defaults, ...FIXTURES[operation] };
	const labels = labelsOf(await tryRun(resource, operation, defaults));
	const selectors = properties.filter((property) => property.type === 'options');
	const scenarios: IDataObject[] = [
		{},
		...selectors.flatMap((selector) =>
			((selector.options ?? []) as INodePropertyOptions[]).map((choice) => ({
				[selector.name]: choice.value,
			})),
		),
	];
	for (const scenario of scenarios) {
		const parameters = { ...structuredClone(base), ...scenario };
		labels.push(...labelsOf(await tryRun(resource, operation, parameters)));
		for (const property of properties) {
			const candidates = [...invalidValuesOf(base[property.name]), ...emptyEntryOf(property)];
			for (const value of candidates) {
				const invalid = { ...structuredClone(parameters), [property.name]: value };
				labels.push(...labelsOf(await tryRun(resource, operation, invalid)));
			}
		}
	}
	return labels;
};

/** 全部参与检查的资源与操作。 */
const CASES = Object.keys(resources).flatMap((resource) =>
	operationsOf(resource).map(([name, module]) => [resource, name, module] as const),
);

describe('企业微信：错误信息中的参数标签与显示名一致', () => {
	it('豁免清单中的操作都参与检查', () => {
		const names = CASES.map(([, name]) => name);
		for (const name of UNLABELED_OPERATIONS) expect(names).toContain(name);
	});

	it.each(CASES)(
		'%s.%s 报错时引用的参数标签都能在该操作的参数显示名中找到',
		async (resource, name) => {
			const labels = await collectLabels(resource, name);
			const displayNames = displayNamesOf(propertiesOf(resource, name));

			if (UNLABELED_OPERATIONS.has(name)) {
				expect(labels).toEqual([]);
				return;
			}
			expect(labels.length).toBeGreaterThan(0);
			for (const label of new Set(labels)) expect(displayNames).toContain(label);
		},
	);
});

/** 两种凭证中各字段的显示名。 */
const CREDENTIAL_DISPLAY_NAMES = displayNamesOf([
	...new WechatWeComApi().properties,
	...new WechatWeComMessagePushApi().properties,
]);

/** 返回在指定资源下显示的参数，未指定资源时返回全部参数。 */
const propertiesIn = (resource: string | undefined) =>
	resource === undefined
		? node.description.properties
		: node.description.properties.filter((property) =>
				(property.displayOptions?.show?.resource as string[] | undefined)?.includes(resource),
			);

describe('企业微信：errcode 提示中的参数标签与显示名一致', () => {
	it('素材管理上传操作的「二进制字段」显示名与执行器报错使用的常量一致', () => {
		const binaryFields = node.description.properties.filter((property) =>
			property.name.endsWith(BINARY_PROPERTY_SUFFIX),
		);
		const operations = binaryFields.flatMap(
			(property) => (property.displayOptions?.show?.operation as string[] | undefined) ?? [],
		);
		expect(new Set(operations)).toEqual(new Set(['uploadTempMedia', 'uploadImage']));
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
