import { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

/** 副标题表达式中的 $parameter 取值。 */
export type SubtitleParameters = Record<string, unknown>;

/** 取出 `={{` 与 `}}` 之间的表达式正文。 */
export const subtitleBody = (subtitle: string): string => {
	expect(subtitle.startsWith('={{')).toBe(true);
	expect(subtitle.endsWith('}}')).toBe(true);
	return subtitle.slice('={{'.length, -'}}'.length);
};

/** 以给定参数求值副标题表达式。 */
export const evaluateSubtitle = (subtitle: string, parameters: SubtitleParameters): unknown =>
	new Function('$parameter', 'return ' + subtitleBody(subtitle))(parameters);

/** 读取 options 类型参数的选项列表。 */
export const optionsOf = (property: INodeProperties): INodePropertyOptions[] =>
	(property.options ?? []) as INodePropertyOptions[];

/** 读取某资源模块 description 中所有 name 为 operation 的参数。 */
export const operationPropertiesOf = (description: INodeProperties[]): INodeProperties[] =>
	description.filter((property) => property.name === 'operation');
