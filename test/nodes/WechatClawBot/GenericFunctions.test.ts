import { ICredentialDataDecryptedObject } from 'n8n-workflow';
import {
	baseURLFromCredentials,
	buildIlinkHeaders,
	DEFAULT_BOT_AGENT,
	DEFAULT_CHANNEL_VERSION,
	describeIlinkError,
	encodeClientVersion,
	getErrcodeHint,
	ILINK_APP_ID,
	parseIlinkJson,
	readIlinkErrcode,
	resolveBaseURL,
	withBaseInfo,
} from '../../../nodes/WechatClawBot/GenericFunctions';

const credentials = (overrides: ICredentialDataDecryptedObject = {}) =>
	({
		bot_token: 'TOKEN',
		baseurl: 'https://ilinkai.weixin.qq.com',
		...overrides,
	}) as ICredentialDataDecryptedObject;

const decodeUin = (value: unknown) => Buffer.from(String(value), 'base64').toString('utf8');

describe('ClawBot 协议层：版本编码', () => {
	it.each([
		['2.4.10', String((2 << 16) | (4 << 8) | 10)],
		['v2.5.0-rc.1', String((2 << 16) | (5 << 8) | 0)],
		['2.4.10/n8n-nodes-wechat', String((2 << 16) | (4 << 8) | 10)],
		['n8n-nodes-wechat', '0'],
		['', '0'],
		['2.4', '0'],
	])('%s 编码为 %s', (version, expected) => {
		expect(encodeClientVersion(version)).toBe(expected);
	});

	it('2.4.10 编码为十进制 132106', () => {
		expect(encodeClientVersion('2.4.10')).toBe('132106');
	});
});

describe('ClawBot 协议层：请求头', () => {
	it('不传凭证时只含 iLink-App-Id 与按默认版本编码的 iLink-App-ClientVersion', () => {
		expect(buildIlinkHeaders()).toEqual({
			'iLink-App-Id': ILINK_APP_ID,
			'iLink-App-ClientVersion': encodeClientVersion(DEFAULT_CHANNEL_VERSION),
		});
	});

	it('传入凭证时追加 AuthorizationType 与 X-WECHAT-UIN，不含 Authorization', () => {
		const headers = buildIlinkHeaders(credentials());
		expect(headers).toMatchObject({
			'iLink-App-Id': 'bot',
			'iLink-App-ClientVersion': '132106',
			AuthorizationType: 'ilink_bot_token',
		});
		expect(headers).not.toHaveProperty('Authorization');
	});

	it('按凭证中的插件版本编码 iLink-App-ClientVersion，留空时用默认值', () => {
		expect(
			buildIlinkHeaders(credentials({ channel_version: '2.5.0/n8n-nodes-wechat' }))[
				'iLink-App-ClientVersion'
			],
		).toBe(String((2 << 16) | (5 << 8)));
		expect(
			buildIlinkHeaders(credentials({ channel_version: '   ' }))['iLink-App-ClientVersion'],
		).toBe('132106');
	});

	it('X-WECHAT-UIN 为随机 uint32 十进制字符串的 base64，两次调用独立生成', () => {
		const samples = Array.from(
			{ length: 20 },
			() => buildIlinkHeaders(credentials())['X-WECHAT-UIN'],
		);
		for (const sample of samples) {
			const decoded = decodeUin(sample);
			expect(decoded).toMatch(/^\d+$/);
			expect(Number(decoded)).toBeLessThanOrEqual(4294967295);
			expect(Buffer.from(decoded, 'utf8').toString('base64')).toBe(sample);
		}
		expect(new Set(samples).size).toBeGreaterThan(1);
	});
});

describe('ClawBot 协议层：base_info', () => {
	it('凭证留空时使用默认的 channel_version 与 bot_agent', () => {
		expect(withBaseInfo({ a: 1 }, credentials({ channel_version: '', bot_agent: ' ' }))).toEqual({
			a: 1,
			base_info: { channel_version: DEFAULT_CHANNEL_VERSION, bot_agent: DEFAULT_BOT_AGENT },
		});
	});

	it('凭证填写时使用凭证中的值，并保留请求体中已有的 base_info 字段', () => {
		expect(
			withBaseInfo(
				{ base_info: { extra: 'x' } },
				credentials({ channel_version: '2.5.0/n8n-nodes-wechat', bot_agent: 'Agent/2' }),
			),
		).toEqual({
			base_info: { extra: 'x', channel_version: '2.5.0/n8n-nodes-wechat', bot_agent: 'Agent/2' },
		});
	});

	it('默认值以官方插件的三段版本号开头并以后缀标明本包', () => {
		expect(DEFAULT_CHANNEL_VERSION).toMatch(/^\d+\.\d+\.\d+\/n8n-nodes-wechat$/);
		expect(DEFAULT_BOT_AGENT).toMatch(/^n8n-nodes-wechat\/\S+$/);
	});
});

describe('ClawBot 协议层：消息 ID 无损解析', () => {
	it.each(['message_id', 'msg_id', 'svr_id'])('超大 %s 保留全部位数且为字符串', (key) => {
		const json = parseIlinkJson(`{"ret":0,"${key}": 7225616052734251018}`);
		expect(json[key]).toBe('7225616052734251018');
		expect(json.ret).toBe(0);
	});

	it('嵌套对象与数组中的消息 ID 同样保留，负数保留负号', () => {
		const json = parseIlinkJson(
			'{"msgs":[{"message_id":7225616052734251018,"item_list":[{"msg_id" :\n-12345678901234567890}]}],"seq":7225616052734251018}',
		);
		expect(json).toEqual({
			msgs: [
				{ message_id: '7225616052734251018', item_list: [{ msg_id: '-12345678901234567890' }] },
			],
			seq: Number('7225616052734251018'),
		});
	});

	it('字符串值里出现 "message_id": 123 字样时不被改写', () => {
		const text = JSON.stringify({ text: '"message_id": 123', note: 'a\\"msg_id":1' });
		expect(parseIlinkJson(text)).toEqual({ text: '"message_id": 123', note: 'a\\"msg_id":1' });
	});

	it('消息 ID 为小数或指数时保持数字，不加引号', () => {
		expect(parseIlinkJson('{"message_id":1.5,"msg_id":2e3,"svr_id":-4E-1}')).toEqual({
			message_id: 1.5,
			msg_id: 2000,
			svr_id: -0.4,
		});
	});

	it('键名含转义字符时按解码后的键名识别', () => {
		expect(parseIlinkJson('{"message\\u005fid":7225616052734251018}')).toEqual({
			message_id: '7225616052734251018',
		});
	});

	it('已是字符串的消息 ID 与其他字段保持原样', () => {
		expect(parseIlinkJson('{"message_id":"123","client_id":12,"ok":true}')).toEqual({
			message_id: '123',
			client_id: 12,
			ok: true,
		});
	});

	it('非法 JSON 抛错', () => {
		expect(() => parseIlinkJson('<html></html>')).toThrow();
	});
});

describe('ClawBot 协议层：错误码读取', () => {
	it.each([
		['只有 ret', { ret: -14 }, -14, 'ret=-14'],
		['只有 errcode', { errcode: -2 }, -2, 'errcode=-2'],
		['ret 与 errcode 都不为 0 时取 ret', { ret: -14, errcode: -2 }, -14, 'ret=-14，errcode=-2'],
		['ret 为 0 且 errcode 不为 0', { ret: 0, errcode: -14 }, -14, 'ret=0，errcode=-14'],
		['都为 0', { ret: 0, errcode: 0 }, undefined, 'ret=0，errcode=0'],
		['都没有', { msgs: [] }, undefined, ''],
	])('%s', (_name, data, errcode, description) => {
		expect(readIlinkErrcode(data)).toBe(errcode);
		expect(describeIlinkError(data)).toBe(description);
	});

	it('非对象时返回 undefined 与空串', () => {
		expect(readIlinkErrcode('x')).toBeUndefined();
		expect(describeIlinkError(null)).toBe('');
	});

	it.each([
		[
			'令牌失效时 getconfig 只返回 errcode',
			'{"errcode":-14,"errmsg":"session timeout"}',
			-14,
			'errcode=-14',
		],
		['参数缺失时返回 ret=-2', '{"ret":-2,"errmsg":"ilink_user_id required"}', -2, 'ret=-2'],
		[
			'用户从未发过消息时 getconfig 返回 ret=-4',
			'{"ret":-4,"errmsg":"GetTypingTicket rpc failed"}',
			-4,
			'ret=-4',
		],
		['发送文本成功时只返回消息 ID', '{"message_id":7225616052734251018}', undefined, ''],
		['getupdates 没有 ret 字段', '{"sync_buf":"S","get_updates_buf":"B","msgs":[]}', undefined, ''],
	])('实测样本：%s', (_name, text, errcode, description) => {
		const data = parseIlinkJson(text);
		expect(readIlinkErrcode(data)).toBe(errcode);
		expect(describeIlinkError(data)).toBe(description);
	});

	it('实测样本：发送文本成功时的裸大数消息 ID 保留为字符串', () => {
		expect(parseIlinkJson('{"message_id":7225616052734251018}')).toEqual({
			message_id: '7225616052734251018',
		});
	});
});

describe('ClawBot 错误码提示', () => {
	it('登记了 -14、-2 与 -4 的排查提示', () => {
		expect(getErrcodeHint(-14)).toBe(
			'令牌失效：请在「登录」资源中重新扫码，把新的 bot_token 填入凭证的「Bot令牌(bot_token)」',
		);
		expect(getErrcodeHint(-2)).toBe(
			'请求参数缺失或无效：请检查「接收方(to_user_id)」「用户ID(ilink_user_id)」是否填写；如果是在主动发送，请让用户先在微信里给 ClawBot 发一条消息再重试',
		);
		expect(getErrcodeHint(-4)).toBe(
			'无法获取输入状态凭据：请让用户先在微信里给 ClawBot 发一条消息再重试',
		);
	});
});

describe('ClawBot 协议层：接口地址', () => {
	it.each([
		['凭证中的地址', 'https://custom.ilink.invalid', 'https://custom.ilink.invalid'],
		['去掉首尾空白与末尾斜杠', ' https://custom.ilink.invalid// ', 'https://custom.ilink.invalid'],
		['留空时回退默认地址', '', 'https://ilinkai.weixin.qq.com'],
		['未定义时回退默认地址', undefined, 'https://ilinkai.weixin.qq.com'],
	])('由凭证得出接口地址：%s', (_, baseurl, expected) => {
		expect(
			baseURLFromCredentials({ ...credentials(), baseurl } as ICredentialDataDecryptedObject),
		).toBe(expected);
	});

	it('resolveBaseURL 读取一次凭证并得出相同的地址', async () => {
		const getCredentials = jest.fn(async () =>
			credentials({ baseurl: 'https://custom.ilink.invalid/' }),
		);
		await expect(
			resolveBaseURL(
				{ getCredentials } as unknown as Parameters<typeof resolveBaseURL>[0],
				'wechatClawBotApi',
			),
		).resolves.toBe('https://custom.ilink.invalid');
		expect(getCredentials).toHaveBeenCalledTimes(1);
		expect(getCredentials).toHaveBeenCalledWith('wechatClawBotApi');
	});
});
