import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
} from 'n8n-workflow';

import { executeWechatWork, testWechatWorkApiCredential } from '@nodes/WechatWork/GenericFunctions';
import * as resources from '@nodes/WechatWork/actions';
type ResourceKey = keyof typeof resources;
const properties = Object.keys(resources).reduce(
	(p, c) => p.concat(resources[c as ResourceKey].description as INodeProperties[]),
	[] as INodeProperties[],
);

export class WechatWork implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat Work',
		name: 'wechatWork',
		icon: 'file:WechatWork.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{ $parameter["resource"] + ": " + $parameter["operation"] }}',
		description: 'Wechat Work',
		defaults: { name: 'Wechat Work' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'wechatWorkWebhookApi',
				required: true,
				displayOptions: { show: { resource: ['webhook'] } },
			},
			{
				name: 'wechatWorkApi',
				required: true,
				testedBy: 'wechatWorkApiTest',
				displayOptions: { show: { resource: ['message', 'media', 'customer'] } },
			},
		],
		properties: [
			{
				displayName: '资源(Resource)',
				name: 'resource',
				type: 'options',
				default: 'webhook',
				noDataExpression: true,
				// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
				options: [
					{ name: '消息推送（群机器人）', value: 'webhook' },
					{ name: '应用消息', value: 'message' },
					{ name: '素材管理', value: 'media' },
					{ name: '客户联系', value: 'customer' },
					{ name: '被动回复', value: 'response' },
				],
			},
			...properties,
		],
	};

	methods = {
		credentialTest: { wechatWorkApiTest: testWechatWorkApiCredential },
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return executeWechatWork(this, resources as unknown as Record<string, unknown>);
	}
}
