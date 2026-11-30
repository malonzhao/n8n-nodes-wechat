import { INodeProperties } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import * as resources from '../../../nodes/WechatOfficialAccount/actions';
import {
	evaluateSubtitle,
	operationPropertiesOf,
	optionsOf,
	subtitleBody,
} from '../../helpers/subtitle';

const description = new WechatOfficialAccount().description;
const subtitle = description.subtitle as string;
const resourceProperties = description.properties.filter((p) => p.name === 'resource');
const resourceOf = (version: number) =>
	resourceProperties.find((p) =>
		(p.displayOptions?.show?.['@version'] as number[]).includes(version),
	) as INodeProperties;
const v1Values = optionsOf(resourceOf(1)).map((o) => o.value as string);
const v2Values = optionsOf(resourceOf(2)).map((o) => o.value as string);
const resourceNames = new Map(
	resourceProperties.flatMap(optionsOf).map((o) => [o.value as string, o.name]),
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

describe('Wechat OfficialAccount 画布副标题', () => {
	it('v1 与 v2 的资源都参与生成，包括 v2 独有的资源', () => {
		const v2Only = v2Values.filter((value) => !v1Values.includes(value));
		expect(v2Only.length).toBeGreaterThan(0);
		const covered = new Set(cases.map((c) => c.resource));
		for (const value of [...v1Values, ...v2Values]) expect(covered.has(value)).toBe(true);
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
		expect(evaluateSubtitle(subtitle, { resource: 'comment', operation: 'unknownOp' })).toBe(
			`${resourceNames.get('comment')}: unknownOp`,
		);
	});

	it('表达式正文中没有多余的 }}', () => {
		expect(subtitleBody(subtitle)).not.toContain('}}');
	});
});
