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
type ResourceKey = keyof typeof resources;
const properties = Object.keys(resources).reduce(
	(p, c) => p.concat(resources[c as ResourceKey].description as INodeProperties[]),
	[] as INodeProperties[],
);

export class WechatOfficialAccount implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat OfficialAccount',
		name: 'wechatOfficialAccount',
		icon: 'file:WechatOfficialAccount.svg',
		group: ['transform'],
		version: [1, 2],
		subtitle: '={{ $parameter["resource"] + ": " + $parameter["operation"] }}',
		description: 'Wechat OfficialAccount',
		defaults: { name: 'Wechat OfficialAccount' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'wechatOfficialAccountApi', required: true }],
		properties: [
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
					{ name: '消息模板管理', value: 'template' },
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
					{ name: '消息模板管理', value: 'template' },
					{ name: '用户管理', value: 'user' },
					{ name: '通用接口', value: 'generic' },
				],
			},
			...properties,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const resourceMap = resources as unknown as Record<string, unknown>;
		if (this.getNode().typeVersion < 2) return executeV1(this, resourceMap);
		return executeOfficialAccount(this, resourceMap);
	}
}
