import { performance } from 'perf_hooks';
import { xml2js } from 'xml-js';
import { parseCallbackXml } from '../../utils/CallbackParser';

/** 构造只含 Content 与 MsgId 的回调 XML，Content 的 CDATA 内容原样拼接。 */
const contentXml = (raw: string) =>
	`<xml><Content><![CDATA[${raw}]]></Content><MsgId>7225616052734251018</MsgId></xml>`;

describe('parseCallbackXml 容错未拆分的 ]]>', () => {
	it.each([
		['后面是普通文字', 'a ]]> b'],
		['后面是 <', 'a ]]> b < c'],
		['后面是 &', 'a ]]> b & c'],
		['后面是换行', 'a ]]>\n\nb'],
		['后面紧跟闭合标签形式的文字', 'a ]]></Other> b'],
		['在开头', ']]> a'],
		['前面是 ]', 'a ]]]> b'],
	])('%s时完整保留原文', (_label, text) => {
		expect(parseCallbackXml(contentXml(text))).toEqual({
			content: text,
			msgid: '7225616052734251018',
		});
	});

	it('一段文本中有多个 ]]> 时完整保留原文', () => {
		const text = 'a ]]> b < c ]]> d & e ]]>\nf';
		expect(parseCallbackXml(contentXml(text)).content).toBe(text);
	});

	it('多个字段都含未拆分的 ]]> 时各自完整保留', () => {
		const xml =
			'<xml><Title><![CDATA[t ]]> < 1]]></Title><Content><![CDATA[c ]]> & 2]]></Content></xml>';
		expect(parseCallbackXml(xml)).toEqual({ title: 't ]]> < 1', content: 'c ]]> & 2' });
	});

	it('未拆分的 ]]> 与标准拆分序列混合时都还原为 ]]>', () => {
		const xml = contentXml('a]]]]><![CDATA[>b ]]> < c');
		expect(parseCallbackXml(xml).content).toBe('a]]>b ]]> < c');
	});
});

describe('parseCallbackXml 合法 XML 结果不变', () => {
	it('按标准拆分的 CDATA 合并为原文', () => {
		expect(parseCallbackXml(contentXml('a]]]]><![CDATA[>b < c]]]]><![CDATA[>d')).content).toBe(
			'a]]>b < c]]>d',
		);
	});

	it('多段相邻的 CDATA 直接拼接', () => {
		expect(parseCallbackXml(contentXml('x]]><![CDATA[y')).content).toBe('xy');
	});

	it('CDATA 中的 <、&、换行与空白原样保留', () => {
		const text = '  a < b & c > d\n\n<e/>  ';
		expect(parseCallbackXml(contentXml(text)).content).toBe(text);
	});

	it('嵌套元素与多个 item 转换为数组，数字字段转为数值', () => {
		const xml =
			'<xml><ToUserName><![CDATA[gh_abc]]></ToUserName><CreateTime>1408090816</CreateTime>' +
			'<Event><![CDATA[pic_photo_or_album]]></Event><EventKey><![CDATA[6]]></EventKey>' +
			'<SendPicsInfo><Count>2</Count><PicList>' +
			'<item><PicMd5Sum><![CDATA[1b5f7c23]]></PicMd5Sum></item>' +
			'<item><PicMd5Sum><![CDATA[6a3e8f2c]]></PicMd5Sum></item>' +
			'</PicList></SendPicsInfo><MsgId>7225616052734251018</MsgId></xml>';
		expect(parseCallbackXml(xml)).toEqual({
			tousername: 'gh_abc',
			createtime: 1408090816,
			event: 'pic_photo_or_album',
			eventkey: '6',
			sendpicsinfo: {
				count: 2,
				piclist: { item: [{ picmd5sum: '1b5f7c23' }, { picmd5sum: '6a3e8f2c' }] },
			},
			msgid: '7225616052734251018',
		});
	});

	it('带缩进与换行的多行 XML 解析结果不变', () => {
		const xml = `<xml>
			<ToUserName><![CDATA[gh_abc]]></ToUserName>
			<CreateTime>1348831860</CreateTime>
			<Content><![CDATA[你好]]></Content>
		</xml>`;
		expect(parseCallbackXml(xml)).toEqual({
			tousername: 'gh_abc',
			createtime: 1348831860,
			content: '你好',
		});
	});

	it('CDATA 段之间夹空白时与标准解析一致，直接拼接', () => {
		expect(parseCallbackXml('<xml><A><![CDATA[a]]> <![CDATA[b]]></A></xml>')).toEqual({ a: 'ab' });
	});

	it('同名元素的 CDATA 后带空白时不跨元素合并', () => {
		expect(
			parseCallbackXml('<xml><item><![CDATA[a]]> </item><item><![CDATA[b]]></item></xml>'),
		).toEqual({ item: ['a', 'b'] });
	});

	it('同名元素嵌套时不抛错，结果与标准解析一致', () => {
		const xml = '<xml><A><![CDATA[x]]><A><![CDATA[y]]></A></A></xml>';
		expect(xml2js(xml, { compact: true })).toEqual({
			xml: { A: { _cdata: 'x', A: { _cdata: 'y' } } },
		});
		expect(parseCallbackXml(xml)).toEqual({ a: { a: 'y' } });
	});

	it.each(['<html><Content><![CDATA[a ]]> b]]></Content></html>', '<root/>'])(
		'非 <xml> 根节点时抛错：%s',
		(xml) => {
			expect(() => parseCallbackXml(xml)).toThrow('回调明文不是以 <xml> 为根节点的 XML');
		},
	);
});

/** 把片段重复到约指定字节数，并包在 <xml> 根节点中。 */
const flood = (unit: string, bytes: number) =>
	`<xml>${unit.repeat(Math.ceil(bytes / unit.length))}</xml>`;

/** 取三次解析中最短的耗时（毫秒），解析抛错也计入。 */
const fastest = (xml: string): number => {
	const timings = [0, 1, 2].map(() => {
		const started = performance.now();
		try {
			parseCallbackXml(xml);
		} catch {
			return performance.now() - started;
		}
		return performance.now() - started;
	});
	return Math.min(...timings);
};

describe('parseCallbackXml 面对恶意输入时耗时线性', () => {
	const SIZE = 256 * 1024;

	it.each([
		['大量未闭合的 CDATA 开头', '<a><![CDATA[x'],
		['大量 CDATA 后带空白的同名元素', '<a><![CDATA[x]]> </a>'],
		['大量触发容错但找不到结束位置的 CDATA', '<a><![CDATA[x]]> y</a>'],
		['大量需要容错还原的 CDATA', '<a><![CDATA[x ]]> y]]></a>'],
	])('%s：256KB 在 400 毫秒内完成（平方级实现需要 1 秒以上）', (_label, unit) => {
		expect(fastest(flood(unit, SIZE))).toBeLessThan(400);
	});

	it('大量不同名的元素：256KB 在 400 毫秒内完成', () => {
		const tags = Array.from({ length: 16000 }, (_, i) => `<t${i}>1</t${i}>`).join('');
		const xml = `<xml>${tags}</xml>`;
		expect(xml.length).toBeGreaterThan(SIZE);
		expect(fastest(xml)).toBeLessThan(400);
		expect(Object.keys(parseCallbackXml(xml))).toHaveLength(16000);
	});

	it('大量需要容错还原的 CDATA 逐个完整还原', () => {
		const unit = '<a><![CDATA[x ]]> y]]></a>';
		const xml = flood(unit, SIZE);
		const count = (xml.length - '<xml></xml>'.length) / unit.length;
		expect(parseCallbackXml(xml)).toEqual({ a: Array(count).fill('x ]]> y') });
	});

	it('大量 CDATA 后带空白的同名元素按标准解析为数组', () => {
		const xml = flood('<a><![CDATA[x]]> </a>', SIZE);
		const count = (xml.length - '<xml></xml>'.length) / '<a><![CDATA[x]]> </a>'.length;
		expect(parseCallbackXml(xml)).toEqual({ a: Array(count).fill('x') });
	});
});
