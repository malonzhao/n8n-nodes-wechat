import { INodeProperties } from 'n8n-workflow';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import * as resources from '../../../nodes/WechatWeCom/actions';
import {
	evaluateSubtitle,
	operationPropertiesOf,
	optionsOf,
	subtitleBody,
} from '../../helpers/subtitle';

const description = new WechatWeCom().description;
const subtitle = description.subtitle as string;
const resourceNames = new Map(
	description.properties
		.filter((p) => p.name === 'resource')
		.flatMap(optionsOf)
		.map((o) => [o.value as string, o.name]),
);
const resourceModules = resources as unknown as Record<string, { description: INodeProperties[] }>;

const cases = [...resourceNames.keys()].flatMap((resource) =>
	operationPropertiesOf(resourceModules[resource].description)
		.flatMap(optionsOf)
		.map((option) => ({
			resource,
			operation: option.value as string,
			expected: `${resourceNames.get(resource)}: ${option.name}`,
		})),
);

describe('Wechat WeCom 画布副标题', () => {
	it('每个资源都有操作参与生成', () => {
		const covered = new Set(cases.map((c) => c.resource));
		expect([...covered].sort()).toEqual([...resourceNames.keys()].sort());
	});

	it.each(cases)('$resource:$operation 显示为 $expected', ({ resource, operation, expected }) => {
		expect(evaluateSubtitle(subtitle, { resource, operation })).toBe(expected);
	});

	it('资源未知时回退为原始取值', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'unknownResource', operation: 'foo' })).toBe(
			'unknownResource: foo',
		);
	});

	it('操作未知时回退为原始取值', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'messagePush', operation: 'unknownOp' })).toBe(
			`${resourceNames.get('messagePush')}: unknownOp`,
		);
	});

	it('表达式正文中没有多余的 }}', () => {
		expect(subtitleBody(subtitle)).not.toContain('}}');
	});
});
