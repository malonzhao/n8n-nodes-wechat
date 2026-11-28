import { IDataObject } from 'n8n-workflow';
import { xml2js } from 'xml-js';

/** 解析结果中的值：字符串、数值、对象或数组。 */
type CallbackValue = string | number | IDataObject | CallbackValue[];

/** 可以无损转换为数值的数字文本：不含前导零的整数或小数。 */
const NUMERIC_TEXT = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/** 把纯文本转换为数值，超出安全整数范围或不是数字时保留字符串。 */
const parseText = (text: string): string | number => {
	if (!NUMERIC_TEXT.test(text)) return text;
	const value = Number(text);
	if (text.includes('.')) return Number.isFinite(value) ? value : text;
	return Number.isSafeInteger(value) ? value : text;
};

/** 把 xml-js 产出的 _text 或 _cdata 值拼接为字符串。 */
const joinText = (value: unknown): string =>
	Array.isArray(value) ? value.map(String).join('') : String(value ?? '');

/** 把 xml-js compact 模式产出的单个元素递归转换为回调数据。 */
const convertElement = (element: unknown): CallbackValue => {
	if (Array.isArray(element)) return element.map(convertElement);
	if (element === null || typeof element !== 'object') return '';
	const node = element as Record<string, unknown>;
	const childKeys = Object.keys(node).filter((key) => !key.startsWith('_'));
	if (childKeys.length) {
		return childKeys.reduce(
			(result, key) => ({ ...result, [key.toLowerCase()]: convertElement(node[key]) }),
			{} as IDataObject,
		);
	}
	if (node._cdata !== undefined) return joinText(node._cdata);
	if (node._text !== undefined) return parseText(joinText(node._text));
	return '';
};

/** 把企业微信回调解密后的 XML 明文转换为键名小写、去掉根节点的对象。 */
export const parseCallbackXml = (xml: string): IDataObject => {
	const parsed = xml2js(xml, { compact: true }) as Record<string, unknown>;
	const root = parsed.xml;
	if (root === null || typeof root !== 'object' || Array.isArray(root)) {
		throw new Error('回调明文不是以 <xml> 为根节点的 XML');
	}
	const result = convertElement(root);
	return typeof result === 'object' && !Array.isArray(result) ? result : {};
};
