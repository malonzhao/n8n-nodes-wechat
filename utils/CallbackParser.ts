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

/** 叶子元素以 CDATA 开头的开始标签。 */
const LEAF_CDATA_OPEN = /<([A-Za-z_][\w.-]*)><!\[CDATA\[/g;

/** 紧跟闭合标签的 CDATA 结束符。 */
const LEAF_CDATA_CLOSE = /\]\]><\/([A-Za-z_][\w.-]*)>/g;

/** 按 XML 标准拆分 ]]> 后得到的序列。 */
const SPLIT_CDATA_END = ']]]]><![CDATA[>';

/** 后面没有紧跟另一段 CDATA 开头的 ]]>，即未拆分的 CDATA 结束符。 */
const BARE_CDATA_END = /\]\]>(?!<!\[CDATA\[)/;

/** 把 CDATA 内容中未拆分的 ]]> 按标准重新拆分，已是合法多段 CDATA 的内容原样返回。 */
const splitCdataEnd = (content: string): string =>
	BARE_CDATA_END.test(content)
		? content.split(SPLIT_CDATA_END).join(']]>').split(']]>').join(SPLIT_CDATA_END)
		: content;

/** 某个标签全部 CDATA 结束符的位置，以及只前进的读取指针。 */
interface CloseCursor {
	positions: number[];
	next: number;
}

/** 一次扫描收集所有紧跟闭合标签的 ]]> 的位置，按标签名分组且各组位置递增。 */
const collectCloses = (xml: string): Map<string, CloseCursor> => {
	const closes = new Map<string, CloseCursor>();
	const pattern = new RegExp(LEAF_CDATA_CLOSE.source, 'g');
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(xml)) !== null) {
		const cursor = closes.get(match[1]) ?? { positions: [], next: 0 };
		cursor.positions.push(match.index);
		closes.set(match[1], cursor);
	}
	return closes;
};

/** 以线性扫描修复叶子元素 CDATA 中未拆分的 ]]>，每个开头以其后第一个紧跟同名闭合标签的 ]]> 作为结束。 */
const repairCdata = (xml: string): string => {
	const closes = collectCloses(xml);
	const pattern = new RegExp(LEAF_CDATA_OPEN.source, 'g');
	let output = '';
	let copied = 0;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(xml)) !== null) {
		const tag = match[1];
		const start = match.index + match[0].length;
		const cursor = closes.get(tag);
		if (!cursor) continue;
		while (cursor.next < cursor.positions.length && cursor.positions[cursor.next] < start) {
			cursor.next++;
		}
		if (cursor.next === cursor.positions.length) continue;
		const end = cursor.positions[cursor.next];
		output += xml.slice(copied, start) + splitCdataEnd(xml.slice(start, end));
		copied = end;
		pattern.lastIndex = end + `]]></${tag}>`.length;
	}
	return output + xml.slice(copied);
};

/** 把 xml-js 产出的 _text 或 _cdata 值拼接为字符串。 */
const joinText = (value: unknown): string =>
	Array.isArray(value) ? value.map(String).join('') : String(value ?? '');

/** 判断解析树中是否有未拆分 ]]> 的特征：元素同时含 CDATA 与非空白文本，或文本中出现 ]]>。 */
const hasBareCdataEnd = (element: unknown): boolean => {
	if (Array.isArray(element)) return element.some(hasBareCdataEnd);
	if (element === null || typeof element !== 'object') return false;
	const node = element as Record<string, unknown>;
	const text = node._text === undefined ? '' : joinText(node._text);
	if (text.includes(']]>') || (node._cdata !== undefined && text.trim() !== '')) return true;
	return Object.keys(node).some((key) => !key.startsWith('_') && hasBareCdataEnd(node[key]));
};

/** 以 xml-js 的 compact 模式解析 XML。 */
const parseXml = (xml: string) => xml2js(xml, { compact: true }) as Record<string, unknown>;

/** 先按标准解析，解析失败或有未拆分 ]]> 的特征时才在容错预处理后重新解析。 */
const parseTolerant = (xml: string): Record<string, unknown> => {
	let standard: Record<string, unknown>;
	try {
		standard = parseXml(xml);
	} catch {
		return parseXml(repairCdata(xml));
	}
	if (!hasBareCdataEnd(standard)) return standard;
	try {
		return parseXml(repairCdata(xml));
	} catch {
		return standard;
	}
};

/** 把 xml-js compact 模式产出的单个元素递归转换为回调数据。 */
const convertElement = (element: unknown): CallbackValue => {
	if (Array.isArray(element)) return element.map(convertElement);
	if (element === null || typeof element !== 'object') return '';
	const node = element as Record<string, unknown>;
	const childKeys = Object.keys(node).filter((key) => !key.startsWith('_'));
	if (childKeys.length) {
		const result: IDataObject = {};
		for (const key of childKeys) result[key.toLowerCase()] = convertElement(node[key]);
		return result;
	}
	if (node._cdata !== undefined) return joinText(node._cdata);
	if (node._text !== undefined) return parseText(joinText(node._text));
	return '';
};

/** 把回调 XML 明文转换为键名小写、去掉根节点的对象。 */
export const parseCallbackXml = (xml: string): IDataObject => {
	const root = parseTolerant(xml).xml;
	if (root === null || typeof root !== 'object' || Array.isArray(root)) {
		throw new Error('回调明文不是以 <xml> 为根节点的 XML');
	}
	const result = convertElement(root);
	return typeof result === 'object' && !Array.isArray(result) ? result : {};
};
