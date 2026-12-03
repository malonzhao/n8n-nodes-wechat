import {
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodeType,
	INodeTypeDescription,
	NodeConnectionTypes,
} from 'n8n-workflow';

import { executeClawBot } from './GenericFunctions';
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
		default: 'message',
		noDataExpression: true,
		options: [
			{ name: '消息', value: 'message' },
			{ name: '登录', value: 'login' },
		],
	},
	...properties,
];

export class WechatClawBot implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Wechat ClawBot',
		name: 'wechatClawBot',
		icon: { light: 'file:WechatClawBot.svg', dark: 'file:WechatClawBot.svg' },
		group: ['transform'],
		version: 1,
		subtitle: buildSubtitle(nodeProperties),
		description: '通过 ClawBot 扫码绑定个人微信，在微信私聊中与工作流对话',
		defaults: { name: 'Wechat ClawBot' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'wechatClawBotApi',
				required: true,
				displayOptions: { show: { resource: ['message'] } },
			},
		],
		properties: nodeProperties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		return executeClawBot(this, resources as unknown as Record<string, unknown>);
	}
}
