import { IDataObject, INodeProperties } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { createFakeContext, fullResponse } from './fakeExecuteFunctions';

/** 伪造上下文的构造参数。 */
export type OfficialAccountContextOptions = Parameters<typeof createFakeContext>[0];

/** 返回距过期还有 1 小时的公众号凭证。 */
export const freshCredential = () => ({
	baseURL: 'https://api.weixin.qq.com',
	appid: 'wx1',
	secret: 's1',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

/** v1 与 v2 请求合并 HttpRequest 基础配置后的固定字段。 */
export const BASE_OPTIONS = {
	baseURL: 'https://api.weixin.qq.com',
	returnFullResponse: true,
	json: true,
	encoding: 'arraybuffer',
	headers: {},
};

/** 构造公众号节点的伪造上下文，默认 v2 且凭证未过期。 */
export const createOfficialAccountContext = (options: OfficialAccountContextOptions = {}) =>
	createFakeContext({
		typeVersion: 2,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials: { wechatOfficialAccountApi: freshCredential() },
		...options,
	});

/** 以节点入口执行公众号节点。 */
export const run = (ctx: ReturnType<typeof createFakeContext>['ctx']) =>
	new WechatOfficialAccount().execute.call(ctx);

/** 返回按顺序逐次给出 JSON 响应的 HTTP mock。 */
export const respond = (...responses: IDataObject[]) => {
	const mock = jest.fn();
	for (const response of responses) mock.mockResolvedValueOnce(fullResponse(response));
	return mock;
};

/** 取出 HTTP mock 各次调用的请求选项。 */
export const sent = (mock: jest.Mock) => mock.mock.calls.map((call) => call[1] as IDataObject);

/** 节点 description 中的全部参数。 */
export const nodeProperties = new WechatOfficialAccount().description.properties;

/** 返回在指定资源与操作下声明的同名参数。 */
export const findProperties = (resource: string, operation: string, name: string) =>
	nodeProperties.filter(
		(property) =>
			property.name === name &&
			property.displayOptions?.show?.resource?.includes(resource) &&
			property.displayOptions?.show?.operation?.includes(operation),
	);

/** 返回在指定资源与操作下唯一声明的参数，不存在或不唯一时抛错。 */
export const findProperty = (resource: string, operation: string, name: string) => {
	const found = findProperties(resource, operation, name);
	if (found.length !== 1) {
		throw new Error(`${resource}.${operation} 下的 ${name} 有 ${found.length} 个`);
	}
	return found[0];
};

/** 返回 fixedCollection 或 collection 参数中按路径逐层查找到的子参数。 */
export const findNestedProperty = (property: INodeProperties, ...path: string[]) =>
	path.reduce<INodeProperties | undefined>((current, name) => {
		const options = (current?.options ?? []) as unknown as IDataObject[];
		for (const option of options) {
			if (option.name === name) return option as unknown as INodeProperties;
			const values = (option.values ?? []) as INodeProperties[];
			const match = values.find((value) => value.name === name);
			if (match) return match;
		}
		return undefined;
	}, property);
