import { parseCallbackXml } from '../../../nodes/WechatWork/CallbackParser';

describe('企业微信回调 XML 解析（parseCallbackXml）', () => {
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

	it('MsgId 7225616052734251018 超出安全整数范围，保留为字符串', () => {
		const data = parseCallbackXml('<xml><MsgId>7225616052734251018</MsgId></xml>');
		expect(data.msgid).toBe('7225616052734251018');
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

	it('根节点不是 xml 时报错', () => {
		expect(() => parseCallbackXml('<root><A>1</A></root>')).toThrow('<xml>');
	});
});
