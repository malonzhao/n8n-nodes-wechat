import { INodeProperties, INodePropertyOptions } from 'n8n-workflow';

/** 画布副标题使用的两张扁平显示名表。 */
export interface SubtitleTables {
	resources: Record<string, string>;
	operations: Record<string, string>;
}

/** 读取 options 类型参数中的取值与显示名。 */
const optionEntries = (property: INodeProperties): INodePropertyOptions[] =>
	((property.options ?? []) as INodePropertyOptions[]).filter(
		(option) => option.value !== undefined && typeof option.name === 'string',
	);

/** 从资源参数与各资源的操作参数生成资源显示名表与 `资源:操作` 显示名表。 */
export const buildSubtitleTables = (properties: INodeProperties[]): SubtitleTables => {
	const resources: Record<string, string> = {};
	const operations: Record<string, string> = {};
	for (const property of properties) {
		if (property.name === 'resource') {
			for (const option of optionEntries(property)) {
				resources[String(option.value)] ??= option.name;
			}
		} else if (property.name === 'operation') {
			const scopes = (property.displayOptions?.show?.resource ?? []) as unknown[];
			for (const resource of scopes) {
				for (const option of optionEntries(property)) {
					operations[`${String(resource)}:${String(option.value)}`] ??= option.name;
				}
			}
		}
	}
	return { resources, operations };
};

/** 从节点参数生成显示「资源名: 操作名」并在缺少显示名时回退为原始取值的副标题表达式。 */
export const buildSubtitle = (properties: INodeProperties[]): string => {
	const { resources, operations } = buildSubtitleTables(properties);
	return (
		`={{ (${JSON.stringify(resources)}[$parameter["resource"]] || $parameter["resource"])` +
		` + ": " + ` +
		`(${JSON.stringify(operations)}[$parameter["resource"] + ":" + $parameter["operation"]] || $parameter["operation"]) }}`
	);
};
