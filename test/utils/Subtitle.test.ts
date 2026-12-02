import { INodeProperties } from 'n8n-workflow';
import { buildSubtitle, buildSubtitleTables } from '../../utils/Subtitle';
import { evaluateSubtitle, subtitleBody } from '../helpers/subtitle';

const properties: INodeProperties[] = [
	{
		displayName: '资源(Resource)',
		name: 'resource',
		type: 'options',
		default: 'a',
		displayOptions: { show: { '@version': [1] } },
		options: [{ name: '资源甲', value: 'a' }],
	},
	{
		displayName: '资源(Resource)',
		name: 'resource',
		type: 'options',
		default: 'a',
		displayOptions: { show: { '@version': [2] } },
		options: [
			{ name: '资源甲', value: 'a' },
			{ name: '资源乙', value: 'b' },
		],
	},
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		default: 'list',
		displayOptions: { show: { resource: ['a'], '@version': [1] } },
		options: [{ name: '列出甲', value: 'list' }],
	},
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		default: 'list',
		displayOptions: { show: { resource: ['a'], '@version': [2] } },
		options: [
			{ name: '列出甲', value: 'list' },
			{ name: '删除甲', value: 'remove' },
		],
	},
	{
		displayName: '操作(Operation)',
		name: 'operation',
		type: 'options',
		default: 'list',
		displayOptions: { show: { resource: ['b'] } },
		options: [{ name: '列出乙', value: 'list' }],
	},
	{
		displayName: '名称(name)',
		name: 'name',
		type: 'string',
		default: '',
		displayOptions: { show: { resource: ['a'] } },
	},
];

describe('节点副标题：生成资源与操作显示名表（buildSubtitleTables）', () => {
	it('合并多个资源参数的选项', () => {
		expect(buildSubtitleTables(properties).resources).toEqual({ a: '资源甲', b: '资源乙' });
	});

	it('以 资源:操作 为键合并同一资源的多个操作参数，同名操作值按资源区分', () => {
		expect(buildSubtitleTables(properties).operations).toEqual({
			'a:list': '列出甲',
			'a:remove': '删除甲',
			'b:list': '列出乙',
		});
	});
});

describe('节点副标题：生成副标题表达式（buildSubtitle）', () => {
	const subtitle = buildSubtitle(properties);

	it('显示「资源名: 操作名」', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'b', operation: 'list' })).toBe('资源乙: 列出乙');
		expect(evaluateSubtitle(subtitle, { resource: 'a', operation: 'remove' })).toBe(
			'资源甲: 删除甲',
		);
	});

	it('资源或操作没有显示名时回退为原始取值', () => {
		expect(evaluateSubtitle(subtitle, { resource: 'x', operation: 'list' })).toBe('x: list');
		expect(evaluateSubtitle(subtitle, { resource: 'b', operation: 'remove' })).toBe(
			'资源乙: remove',
		);
	});

	it('回退只用 ||，不用 ??', () => {
		expect(subtitle).not.toContain('??');
	});

	it('表达式正文中没有 }}', () => {
		expect(subtitleBody(subtitle)).not.toContain('}}');
	});
});
