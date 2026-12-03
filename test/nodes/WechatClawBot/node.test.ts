import { INodeProperties } from 'n8n-workflow';
import { WechatClawBot } from '../../../nodes/WechatClawBot/WechatClawBot.node';
import * as resources from '../../../nodes/WechatClawBot/actions';
import {
	evaluateSubtitle,
	operationPropertiesOf,
	optionsOf,
	subtitleBody,
} from '../../helpers/subtitle';

const description = new WechatClawBot().description;
const subtitle = description.subtitle as string;
const resourceProp = description.properties.find((p) => p.name === 'resource') as INodeProperties;
const resourceNames = new Map(optionsOf(resourceProp).map((o) => [o.value as string, o.name]));
const resourceModules = resources as unknown as Record<string, { description: INodeProperties[] }>;

const credentialsFor = (resource: string) =>
	(description.credentials ?? [])
		.filter((c) => (c.displayOptions?.show?.resource as string[]).includes(resource))
		.map((c) => c.name);

const cases = [...resourceNames.keys()].flatMap((resource) =>
	operationPropertiesOf(resourceModules[resource].description)
		.flatMap(optionsOf)
		.map((option) => ({
			resource,
			operation: option.value as string,
			expected: `${resourceNames.get(resource)}: ${option.name}`,
		})),
);

describe('Wechat ClawBot 节点描述', () => {
	it('节点名称、显示名、图标与默认名称符合约定', () => {
		expect(description.name).toBe('wechatClawBot');
		expect(description.displayName).toBe('Wechat ClawBot');
		expect(description.icon).toEqual({
			light: 'file:WechatClawBot.svg',
			dark: 'file:WechatClawBot.svg',
		});
		expect(description.defaults.name).toBe('Wechat ClawBot');
		expect(description.version).toBe(1);
		expect(description.usableAsTool).toBe(true);
	});

	it('前两个参数为资源与操作，均不允许表达式', () => {
		const [first, second] = description.properties;
		expect(first.displayName).toBe('资源(Resource)');
		expect(first.noDataExpression).toBe(true);
		expect(second.displayName).toBe('操作(Operation)');
		expect(second.noDataExpression).toBe(true);
	});

	it('资源下拉依次为「消息」「登录」，默认选中「消息」', () => {
		expect(resourceProp.default).toBe('message');
		expect(optionsOf(resourceProp).map((o) => [o.value, o.name])).toEqual([
			['message', '消息'],
			['login', '登录'],
		]);
	});

	it('「消息」资源的操作依次为发送文本消息、发送媒体消息、设置输入状态、发送工具调用进度，name 与 action 相同', () => {
		const [operation] = operationPropertiesOf(resourceModules.message.description);
		expect(operation.default).toBe('sendText');
		const options = optionsOf(operation);
		expect(options.map((o) => [o.value, o.name])).toEqual([
			['sendText', '发送文本消息'],
			['sendMedia', '发送媒体消息'],
			['setTyping', '设置输入状态'],
			['sendToolCallProgress', '发送工具调用进度'],
		]);
		for (const option of options) {
			expect(option.action).toBe(option.name);
			expect(option.description).toBeTruthy();
			expect(option.description).not.toMatch(/。$/);
		}
	});

	it('「登录」资源不显示也不要求凭证，「消息」资源要求 Wechat ClawBot API 凭证', () => {
		expect(credentialsFor('login')).toEqual([]);
		expect(credentialsFor('message')).toEqual(['wechatClawBotApi']);
		for (const credential of description.credentials ?? []) {
			expect(credential.displayOptions?.show?.resource).not.toContain('login');
		}
	});

	it('「登录」资源的操作依次为获取登录二维码、查询扫码状态，name 与 action 相同', () => {
		const [operation] = operationPropertiesOf(resourceModules.login.description);
		expect(operation.default).toBe('getLoginQrcode');
		const options = optionsOf(operation);
		expect(options.map((o) => [o.value, o.name])).toEqual([
			['getLoginQrcode', '获取登录二维码'],
			['getQrcodeStatus', '查询扫码状态'],
		]);
		for (const option of options) {
			expect(option.action).toBe(option.name);
			expect(option.description).toBeTruthy();
			expect(option.description).not.toMatch(/。$/);
		}
	});

	it('说明与选项中只用「ClawBot」「上下文令牌」等统一用词，不出现第三方二维码渲染链接', () => {
		const text = JSON.stringify(description);
		expect(text).not.toMatch(/Clawbot|clawbot|龙虾|微信机器人|会话令牌|上下文 token/);
		expect(text).not.toMatch(/qrserver|quickchart|qr-code-generator|chart\.googleapis/i);
	});
});

describe('Wechat ClawBot 画布副标题', () => {
	it('每个资源都有操作参与生成', () => {
		const covered = new Set(cases.map((c) => c.resource));
		expect([...covered].sort()).toEqual([...resourceNames.keys()].sort());
	});

	it.each(cases)('$resource:$operation 显示为 $expected', ({ resource, operation, expected }) => {
		expect(evaluateSubtitle(subtitle, { resource, operation })).toBe(expected);
	});

	it('「登录」资源的两个操作分别显示为「资源名: 操作名」', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'login', operation: 'getLoginQrcode' })).toBe(
			'登录: 获取登录二维码',
		);
		expect(evaluateSubtitle(subtitle, { resource: 'login', operation: 'getQrcodeStatus' })).toBe(
			'登录: 查询扫码状态',
		);
	});

	it('「消息」资源的操作显示为「资源名: 操作名」', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'message', operation: 'sendText' })).toBe(
			'消息: 发送文本消息',
		);
		expect(evaluateSubtitle(subtitle, { resource: 'message', operation: 'sendMedia' })).toBe(
			'消息: 发送媒体消息',
		);
		expect(evaluateSubtitle(subtitle, { resource: 'message', operation: 'setTyping' })).toBe(
			'消息: 设置输入状态',
		);
		expect(
			evaluateSubtitle(subtitle, { resource: 'message', operation: 'sendToolCallProgress' }),
		).toBe('消息: 发送工具调用进度');
	});

	it('资源或操作未知时回退为原始取值', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'unknownResource', operation: 'foo' })).toBe(
			'unknownResource: foo',
		);
		expect(evaluateSubtitle(subtitle, { resource: 'login', operation: 'unknownOp' })).toBe(
			'登录: unknownOp',
		);
	});

	it('表达式正文中没有多余的 }}', () => {
		expect(subtitleBody(subtitle)).not.toContain('}}');
	});
});
