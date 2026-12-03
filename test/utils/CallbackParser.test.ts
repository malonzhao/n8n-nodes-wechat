import { xml2js } from 'xml-js';
import { parseCallbackXml } from '../../utils/CallbackParser';
import { growthRatio, MAX_LINEAR_RATIO, SCALE_FACTOR } from '../helpers/growthRatio';

/** 构造只含 Content 与 MsgId 的回调 XML，Content 的 CDATA 内容原样拼接。 */
const contentXml = (raw: string) =>
	`<xml><Content><![CDATA[${raw}]]></Content><MsgId>7225616052734251018</MsgId></xml>`;

describe('parseCallbackXml 字段名与取值转换', () => {
	it('普通文本消息：字段名转小写，去掉 xml 根节点，数字转为数值', () => {
		const xml = `<xml>
			<ToUserName><![CDATA[ww123]]></ToUserName>
			<FromUserName><![CDATA[zhangsan]]></FromUserName>
			<CreateTime>1348831860</CreateTime>
			<MsgType><![CDATA[text]]></MsgType>
			<Content><![CDATA[this is a test]]></Content>
			<MsgId>1234567890123456</MsgId>
			<AgentID>1000002</AgentID>
		</xml>`;
		expect(parseCallbackXml(xml)).toEqual({
			tousername: 'ww123',
			fromusername: 'zhangsan',
			createtime: 1348831860,
			msgtype: 'text',
			content: 'this is a test',
			msgid: 1234567890123456,
			agentid: 1000002,
		});
	});

	it('SendPicsInfo 多个 item 解析为数组，每个元素保留内部字段', () => {
		const xml = `<?xml version="1.0" encoding="utf-8"?><xml>
			<ToUserName><![CDATA[ww123]]></ToUserName>
			<MsgType><![CDATA[event]]></MsgType>
			<Event><![CDATA[pic_sysphoto]]></Event>
			<EventKey><![CDATA[6]]></EventKey>
			<SendPicsInfo>
				<Count>2</Count>
				<PicList>
					<item><PicMd5Sum><![CDATA[1b5f7c23b5bf75682a53e7b6d163e185]]></PicMd5Sum></item>
					<item><PicMd5Sum><![CDATA[2c6e8d34c6cf86793b64f8c7e274f296]]></PicMd5Sum></item>
				</PicList>
			</SendPicsInfo>
			<AgentID>1</AgentID>
		</xml>`;
		const data = parseCallbackXml(xml);
		expect(data.sendpicsinfo).toEqual({
			count: 2,
			piclist: {
				item: [
					{ picmd5sum: '1b5f7c23b5bf75682a53e7b6d163e185' },
					{ picmd5sum: '2c6e8d34c6cf86793b64f8c7e274f296' },
				],
			},
		});
		expect(data).not.toHaveProperty('xml');
		expect(data).not.toHaveProperty('_declaration');
	});

	it('CDATA 中的数字保持字符串', () => {
		const data = parseCallbackXml(
			'<xml><EventKey><![CDATA[6]]></EventKey><Content><![CDATA[12.5]]></Content></xml>',
		);
		expect(data).toEqual({ eventkey: '6', content: '12.5' });
	});

	it('小数、负数转为数值，前导零与非数字保留字符串，空元素为空字符串', () => {
		const data = parseCallbackXml(
			'<xml><Latitude>23.137466</Latitude><Offset>-5</Offset><Code>007</Code><Flag>true</Flag><Empty></Empty><Closed/></xml>',
		);
		expect(data).toEqual({
			latitude: 23.137466,
			offset: -5,
			code: '007',
			flag: 'true',
			empty: '',
			closed: '',
		});
	});

	it('单个 item 保留为对象，不强制转为数组', () => {
		const data = parseCallbackXml(
			'<xml><PicList><item><PicMd5Sum><![CDATA[a]]></PicMd5Sum></item></PicList></xml>',
		);
		expect(data).toEqual({ piclist: { item: { picmd5sum: 'a' } } });
	});
});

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

/** 解析一段 XML，返回解析结果或抛出的错误。 */
const parseOrError = (xml: string) => {
	try {
		return parseCallbackXml(xml);
	} catch (error) {
		return error;
	}
};

/** 由指定数量的不同名元素组成的 XML。 */
const distinctTags = (count: number) =>
	`<xml>${Array.from({ length: count }, (_, i) => `<t${i}>1</t${i}>`).join('')}</xml>`;

describe('parseCallbackXml 面对恶意输入时耗时线性', () => {
	const SIZE = 256 * 1024;
	const BASE = 48 * 1024;

	it.each([
		['大量未闭合的 CDATA 开头', '<a><![CDATA[x'],
		['大量 CDATA 后带空白的同名元素', '<a><![CDATA[x]]> </a>'],
		['大量触发容错但找不到结束位置的 CDATA', '<a><![CDATA[x]]> y</a>'],
		['大量需要容错还原的 CDATA', '<a><![CDATA[x ]]> y]]></a>'],
	])(
		`%s：输入放大 ${SCALE_FACTOR} 倍时耗时比低于 ${MAX_LINEAR_RATIO}（平方级约为 ${SCALE_FACTOR ** 2}）`,
		(_label, unit) => {
			const small = flood(unit, BASE);
			const large = flood(unit, BASE * SCALE_FACTOR);
			expect(
				growthRatio(
					() => parseOrError(small),
					() => parseOrError(large),
				),
			).toBeLessThan(MAX_LINEAR_RATIO);
		},
	);

	it(`大量不同名的元素：元素数放大 ${SCALE_FACTOR} 倍到 16000 个时耗时比低于 ${MAX_LINEAR_RATIO}`, () => {
		const small = distinctTags(16000 / SCALE_FACTOR);
		const large = distinctTags(16000);
		expect(large.length).toBeGreaterThan(SIZE);
		expect(
			growthRatio(
				() => parseCallbackXml(small),
				() => parseCallbackXml(large),
			),
		).toBeLessThan(MAX_LINEAR_RATIO);
		expect(Object.keys(parseCallbackXml(large))).toHaveLength(16000);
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
