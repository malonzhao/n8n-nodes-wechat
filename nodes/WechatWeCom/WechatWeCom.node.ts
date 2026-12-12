import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
} from 'n8n-workflow';

import { executeWechatWeCom } from './GenericFunctions';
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
		default: 'messagePush',
		noDataExpression: true,
		// eslint-disable-next-line n8n-nodes-base/node-param-options-type-unsorted-items
		options: [
			{ name: '消息推送（原群机器人）', value: 'messagePush' },
			{ name: '应用消息', value: 'message' },
			{ name: '素材管理', value: 'media' },
			{ name: '客户联系', value: 'customer' },
			{ name: '通用接口', value: 'generic' },
			{ name: '被动回复', value: 'response' },
		],
	},
	...properties,
];

export class WechatWeCom implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat WeCom',
		name: 'wechatWeCom',
		icon: { light: 'file:WechatWeCom.svg', dark: 'file:WechatWeCom.svg' },
		group: ['transform'],
		version: 1,
		subtitle: buildSubtitle(nodeProperties),
		description: '调用企业微信服务端接口，向群聊推送消息，或被动回复成员消息',
		defaults: { name: 'Wechat WeCom' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'wechatWeComMessagePushApi',
				required: true,
				displayOptions: { show: { resource: ['messagePush'] } },
			},
			{
				name: 'wechatWeComApi',
				required: true,
				displayOptions: { show: { resource: ['message', 'media', 'customer', 'generic'] } },
			},
		],
		properties: nodeProperties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return executeWechatWeCom(this, resources as unknown as Record<string, unknown>);
	}
}
