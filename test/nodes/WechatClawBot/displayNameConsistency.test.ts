import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import {
	IDataObject,
	INodeProperties,
	INodePropertyOptions,
	NodeOperationError,
} from 'n8n-workflow';
import { WechatClawBotApi } from '../../../credentials/WechatClawBotApi.credentials';
import * as resources from '../../../nodes/WechatClawBot/actions';
import { ERRCODE_HINTS } from '../../../nodes/WechatClawBot/GenericFunctions';
import { WechatClawBot } from '../../../nodes/WechatClawBot/WechatClawBot.node';
import { WechatClawBotTrigger } from '../../../nodes/WechatClawBot/WechatClawBotTrigger.node';
import {
	defaultsOf,
	displayNamesOf,
	invalidValuesOf,
	labelsOf,
	LocalError,
} from '../../helpers/displayNameConsistency';
import { binaryItem, createFakeContext } from '../../helpers/fakeExecuteFunctions';

const node = new WechatClawBot();
const credential = new WechatClawBotApi();

/** 不得出现在 ClawBot 文案中的旧称。 */
const FORBIDDEN_TERMS = /Clawbot|clawbot|龙虾|微信机器人|会话令牌|上下文 token/;

/** 去掉文本中的链接，链接路径中的小写文件名不属于界面文案。 */
const withoutUrls = (text: string): string => text.replace(/https?:\/\/[^\s"'`]+/g, '');

/** 带本地校验但没有任何引用参数标签的报错的操作。 */
const UNLABELED_OPERATIONS = new Set(['getLoginQrcode']);

/** 凭证字段的显示名，错误信息可以引用它们。 */
const CREDENTIAL_LABELS = displayNamesOf(credential.properties);

/** 操作模块中本测试用到的导出。 */
interface OperationModule {
	option: INodePropertyOptions;
	execute?: unknown;
	buildRequest?: unknown;
}

/** 返回资源下有自定义执行或 buildRequest 的操作。 */
const operationsOf = (resource: string): Array<[string, OperationModule]> =>
	Object.entries((resources as unknown as Record<string, Record<string, unknown>>)[resource])
		.filter(([, value]) => (value as OperationModule)?.option?.value !== undefined)
		.map(([name, value]) => [name, value as OperationModule] as [string, OperationModule])
		.filter(([, module]) => module.execute !== undefined || module.buildRequest !== undefined);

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

/** 带默认二进制字段 data 的输入 item。 */
const INPUT_ITEM = binaryItem('data', Buffer.from('png'), {
	fileName: 'a.png',
	mimeType: 'image/png',
});

/** 以节点入口执行一次，返回抛出的本地校验错误，没有报错时返回 undefined。 */
const tryRun = async (
	resource: string,
	operation: string,
	parameters: IDataObject,
): Promise<LocalError | undefined> => {
	const { ctx, httpRequestWithAuthentication, httpRequest } = createFakeContext({
		parameters: { resource, operation, ...parameters },
		credentials: {
			wechatClawBotApi: {
				bot_token: 'TOKEN',
				baseurl: 'https://ilinkai.weixin.qq.com',
				ilink_user_id: '',
				channel_version: '',
				bot_agent: '',
			},
		},
		items: [INPUT_ITEM],
		nodeName: 'Wechat ClawBot',
		nodeType: 'n8n-nodes-wechat.wechatClawBot',
	});
	Object.assign(ctx, { getWorkflowStaticData: () => ({}) });
	httpRequestWithAuthentication.mockResolvedValue(
		Buffer.from('{"ret":0,"typing_ticket":"T","message_id":"1"}'),
	);
	httpRequest.mockResolvedValue({ ret: 0, status: 'wait' });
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

/** 依次以默认值、每个选项取值以及每个参数的非法值执行，收集全部本地校验错误。 */
const collectErrors = async (resource: string, operation: string): Promise<LocalError[]> => {
	const properties = propertiesOf(resource, operation);
	const base = defaultsOf(properties);
	const errors: Array<LocalError | undefined> = [];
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
		errors.push(await tryRun(resource, operation, parameters));
		for (const property of properties) {
			for (const value of invalidValuesOf(base[property.name])) {
				const invalid = { ...structuredClone(parameters), [property.name]: value };
				errors.push(await tryRun(resource, operation, invalid));
			}
		}
	}
	return errors.filter((error): error is LocalError => error !== undefined);
};

/** 全部参与检查的资源与操作。 */
const CASES = Object.keys(resources).flatMap((resource) =>
	operationsOf(resource).map(([name]) => [resource, name] as const),
);

/** 读取目录下全部 TypeScript 源文件的内容。 */
const sourcesIn = (dir: string): Array<[string, string]> =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sourcesIn(path);
		return entry.name.endsWith('.ts')
			? [[path, readFileSync(path, 'utf8')] as [string, string]]
			: [];
	});

describe('ClawBot：错误信息中的参数标签与显示名一致', () => {
	it('「消息」资源的全部操作都参与检查', () => {
		expect(CASES.filter(([resource]) => resource === 'message').map(([, name]) => name)).toEqual([
			'sendText',
			'sendMedia',
			'setTyping',
			'sendToolCallProgress',
		]);
	});

	it.each(CASES)(
		'%s.%s 报错时引用的参数标签都能在该操作的参数或凭证字段显示名中找到',
		async (resource, name) => {
			const errors = await collectErrors(resource, name);
			const labels = errors.flatMap(labelsOf);
			const displayNames = [...displayNamesOf(propertiesOf(resource, name)), ...CREDENTIAL_LABELS];

			if (UNLABELED_OPERATIONS.has(name)) {
				expect(labels).toEqual([]);
				return;
			}
			expect(labels.length).toBeGreaterThan(0);
			for (const label of new Set(labels)) expect(displayNames).toContain(label);
			for (const error of errors) {
				expect(`${error.message}\n${error.description ?? ''}`).not.toMatch(FORBIDDEN_TERMS);
			}
		},
	);
});

describe('ClawBot：统一用词', () => {
	it('节点、Trigger、凭证的描述与 errcode 提示只用「ClawBot」「上下文令牌」', () => {
		const texts = [
			JSON.stringify(node.description),
			JSON.stringify(new WechatClawBotTrigger().description),
			JSON.stringify(credential),
			JSON.stringify(ERRCODE_HINTS),
		];
		for (const text of texts) expect(withoutUrls(text)).not.toMatch(FORBIDDEN_TERMS);
	});

	it('ClawBot 源码中的文案与错误信息不出现旧称，缓存键名、去重键前缀与链接除外', () => {
		const sources = [
			...sourcesIn(join(__dirname, '../../../nodes/WechatClawBot')),
			...sourcesIn(join(__dirname, '../../../credentials')).filter(([path]) =>
				path.endsWith('WechatClawBotApi.credentials.ts'),
			),
		];
		expect(sources.length).toBeGreaterThan(5);
		for (const [path, text] of sources) {
			const content = withoutUrls(text)
				.replace("CONTEXT_TOKEN_CACHE_KEY = 'clawbot'", '')
				.replace("DEDUPLICATION_KEY_PREFIX = 'clawbot:'", '');
			expect([path, FORBIDDEN_TERMS.exec(content)?.[0]]).toEqual([path, undefined]);
		}
	});

	it('「消息」资源中的上下文令牌参数都叫「上下文令牌(context_token)」', () => {
		const names = displayNamesOf(
			node.description.properties.filter((property) =>
				(property.displayOptions?.show?.resource as string[] | undefined)?.includes('message'),
			),
		).filter((name) => name.includes('context_token'));
		expect(names.length).toBeGreaterThanOrEqual(3);
		expect(new Set(names)).toEqual(new Set(['上下文令牌(context_token)']));
	});
});
