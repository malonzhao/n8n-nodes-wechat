import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
} from 'n8n-workflow';

import { executeOfficialAccount, executeV1 } from './GenericFunctions';
import * as resources from './actions';
import { buildSubtitle } from '../../utils/Subtitle';
type ResourceKey = keyof typeof resources;
const properties = Object.keys(resources).reduce(
	(p, c) => p.concat(resources[c as ResourceKey].description as INodeProperties[]),
	[] as INodeProperties[],
);

/** 节点的全部参数，资源参数在前、各资源的操作与字段在后。 */
const nodeProperties: INodeProperties[] = [
	{
		displayName: '资源(Resource)',
		name: 'resource',
		type: 'options',
		default: 'response',
		noDataExpression: true,
		displayOptions: { show: { '@version': [1] } },
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '被动回复', value: 'response' },
			{ name: '留言管理', value: 'comment' },
			{ name: '客服消息', value: 'customerService' },
			{ name: '素材管理', value: 'material' },
			{ name: '草稿管理', value: 'draft' },
			{ name: '菜单管理', value: 'menu' },
			{ name: '发布管理', value: 'publish' },
			{ name: '模板消息', value: 'template' },
			{ name: '用户管理', value: 'user' },
		],
	},
	{
		displayName: '资源(Resource)',
		name: 'resource',
		type: 'options',
		default: 'response',
		noDataExpression: true,
		displayOptions: { show: { '@version': [2] } },
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '被动回复', value: 'response' },
			{ name: '留言管理', value: 'comment' },
			{ name: '客服消息', value: 'customerService' },
			{ name: '素材管理', value: 'material' },
			{ name: '草稿管理', value: 'draft' },
			{ name: '菜单管理', value: 'menu' },
			{ name: '发布管理', value: 'publish' },
			{ name: '模板消息', value: 'template' },
			{ name: '用户管理', value: 'user' },
			{ name: '通用接口', value: 'generic' },
		],
	},
	...properties,
];

export class WechatOfficialAccount implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat OfficialAccount',
		name: 'wechatOfficialAccount',
		icon: { light: 'file:WechatOfficialAccount.svg', dark: 'file:WechatOfficialAccount.svg' },
		group: ['transform'],
		version: [1, 2],
		subtitle: buildSubtitle(nodeProperties),
		description: '调用微信公众号服务端接口，或被动回复用户消息',
		defaults: { name: 'Wechat OfficialAccount' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'wechatOfficialAccountApi', required: true }],
		properties: nodeProperties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const resourceMap = resources as unknown as Record<string, unknown>;
		if (this.getNode().typeVersion < 2) return executeV1(this, resourceMap);
		return executeOfficialAccount(this, resourceMap);
	}
}
