import { IDataObject } from 'n8n-workflow';
import { WechatClawBotApi } from '../../credentials/WechatClawBotApi.credentials';
import {
	DEFAULT_BASE_URL,
	DEFAULT_BOT_AGENT,
	DEFAULT_CHANNEL_VERSION,
	encodeClientVersion,
} from '../../nodes/WechatClawBot/GenericFunctions';

const cred = new WechatClawBotApi();
const byName = Object.fromEntries(cred.properties.map((p) => [p.name, p]));

/** 以给定凭证值求值 `={{ ... }}` 形式的表达式。 */
const evaluate = (expression: unknown, credentials: IDataObject): unknown => {
	const text = String(expression);
	expect(text.startsWith('={{')).toBe(true);
	expect(text.endsWith('}}')).toBe(true);
	const body = text.slice('={{'.length, -'}}'.length);
	return new Function('$credentials', `return ${body}`)(credentials);
};

/** 以给定凭证值求值 `=` 开头、内嵌 `{{ ... }}` 的模板表达式。 */
const evaluateTemplate = (expression: string, credentials: IDataObject): string => {
	expect(expression.startsWith('=')).toBe(true);
	return expression
		.slice(1)
		.replace(/\{\{(.*?)\}\}/g, (_, body: string) =>
			String(new Function('$credentials', `return ${body}`)(credentials)),
		);
};

describe('Wechat ClawBot API 凭证', () => {
	it('名称、显示名与图标符合约定', () => {
		expect(cred.name).toBe('wechatClawBotApi');
		expect(cred.displayName).toBe('Wechat ClawBot API');
		expect(cred.icon).toEqual({ light: 'file:WechatClawBot.svg', dark: 'file:WechatClawBot.svg' });
		expect(cred.documentationUrl).toContain('docs/clawbot.md');
	});

	it('表单依次展示五个字段，显示名带接口字段名', () => {
		expect(cred.properties.map((p) => [p.name, p.displayName])).toEqual([
			['bot_token', 'Bot令牌(bot_token)'],
			['baseurl', '接口地址(baseurl)'],
			['ilink_user_id', '扫码用户ID(ilink_user_id)'],
			['channel_version', '插件版本(channel_version)'],
			['bot_agent', 'Bot标识(bot_agent)'],
		]);
		expect(cred.properties.every((p) => p.type === 'string')).toBe(true);
	});

	it('Bot令牌为必填密码框，其余字段可留空，接口地址预填默认地址', () => {
		expect(byName.bot_token.required).toBe(true);
		expect(byName.bot_token.typeOptions?.password).toBe(true);
		for (const name of ['baseurl', 'ilink_user_id', 'channel_version', 'bot_agent']) {
			expect(byName[name].required).toBeFalsy();
			expect(byName[name].typeOptions?.password).toBeFalsy();
		}
		expect(byName.baseurl.default).toBe(DEFAULT_BASE_URL);
		expect(byName.ilink_user_id.default).toBe('');
		expect(byName.channel_version.default).toBe('');
		expect(byName.bot_agent.default).toBe('');
	});

	it('版本与标识的示例值为默认值', () => {
		expect(byName.channel_version.placeholder).toBe(DEFAULT_CHANNEL_VERSION);
		expect(byName.bot_agent.placeholder).toBe(DEFAULT_BOT_AGENT);
	});

	it('说明写在 hint 中，前三个字段写明来自「查询扫码状态」的输出', () => {
		for (const property of cred.properties) {
			expect(property.description).toBeUndefined();
			expect(property.hint).toBeTruthy();
			expect(property.hint).not.toMatch(/^(注意|说明)：/);
			expect(property.hint).not.toMatch(/。$/);
		}
		for (const name of ['bot_token', 'baseurl', 'ilink_user_id']) {
			expect(byName[name].hint).toContain('Wechat ClawBot 节点「登录」资源中「查询扫码状态」');
		}
		expect(byName.baseurl.hint).toContain('以扫码结果为准');
		expect(byName.channel_version.hint).toContain('留空时使用默认值');
		expect(byName.channel_version.hint).toContain('提高最低支持版本');
	});

	it('说明中只用「ClawBot」「上下文令牌」等统一用词', () => {
		const text = JSON.stringify([cred.displayName, cred.properties, cred.test.rules]);
		expect(text).not.toMatch(/Clawbot|clawbot|龙虾|微信机器人|会话令牌|上下文 token/);
	});

	it('authenticate 以 Bearer 形式在请求头注入去掉首尾空白的 bot_token', () => {
		const authorization = "=Bearer {{ String($credentials.bot_token || '').trim() }}";
		expect(cred.authenticate).toEqual({
			type: 'generic',
			properties: { headers: { Authorization: authorization } },
		});
		expect(evaluateTemplate(authorization, { bot_token: 'TOKEN' })).toBe('Bearer TOKEN');
		expect(evaluateTemplate(authorization, { bot_token: '  TOKEN \n' })).toBe('Bearer TOKEN');
	});

	it('凭证测试以固定请求头 POST getconfig，不收取也不发送消息', () => {
		const { request } = cred.test;
		expect(request.method).toBe('POST');
		expect(request.url).toBe('/ilink/bot/getconfig');
		expect(request.url).not.toMatch(/getupdates|sendmessage/);
		expect(request.headers).toEqual({
			'iLink-App-Id': 'bot',
			'iLink-App-ClientVersion': encodeClientVersion(DEFAULT_CHANNEL_VERSION),
			AuthorizationType: 'ilink_bot_token',
			'X-WECHAT-UIN': Buffer.from('1234567890').toString('base64'),
		});
		expect(request.headers?.['iLink-App-ClientVersion']).toBe('132106');
	});

	it.each([
		['凭证中的地址', 'https://custom.ilink.invalid', 'https://custom.ilink.invalid'],
		['去掉末尾斜杠', 'https://custom.ilink.invalid//', 'https://custom.ilink.invalid'],
		['留空时回退默认地址', '', DEFAULT_BASE_URL],
		['只有空白时回退默认地址', '  ', DEFAULT_BASE_URL],
		['未定义时回退默认地址', undefined, DEFAULT_BASE_URL],
	])('凭证测试的基础地址：%s', (_, baseurl, expected) => {
		expect(evaluate(cred.test.request.baseURL, { baseurl })).toBe(expected);
	});

	it('凭证测试的请求体带扫码用户ID与 base_info，留空时使用默认版本与标识', () => {
		const body = cred.test.request.body as IDataObject;
		const baseInfo = body.base_info as IDataObject;
		const empty = { ilink_user_id: '', channel_version: '', bot_agent: ' ' };
		expect(evaluate(body.ilink_user_id, empty)).toBe('');
		expect(evaluate(baseInfo.channel_version, empty)).toBe(DEFAULT_CHANNEL_VERSION);
		expect(evaluate(baseInfo.bot_agent, empty)).toBe(DEFAULT_BOT_AGENT);
		expect(evaluate(baseInfo.channel_version, {})).toBe(DEFAULT_CHANNEL_VERSION);

		const filled = {
			ilink_user_id: ' user_a@im.wechat ',
			channel_version: '2.5.0/n8n-nodes-wechat',
			bot_agent: 'custom/2',
		};
		expect(evaluate(body.ilink_user_id, filled)).toBe('user_a@im.wechat');
		expect(evaluate(baseInfo.channel_version, filled)).toBe('2.5.0/n8n-nodes-wechat');
		expect(evaluate(baseInfo.bot_agent, filled)).toBe('custom/2');
		expect(Object.keys(body).sort()).toEqual(['base_info', 'ilink_user_id']);
	});

	it('只把 errcode 或 ret 为 -14 判为失败并提示重新扫码，ret 为 -4、-2、0 都视为通过', () => {
		const message =
			'凭证测试失败：errcode=-14，令牌已失效。请在 Wechat ClawBot 节点「登录」资源中重新扫码，并用新的 bot_token 更新「Bot令牌(bot_token)」';
		expect(cred.test.rules).toEqual([
			{ type: 'responseSuccessBody', properties: { key: 'errcode', value: -14, message } },
			{ type: 'responseSuccessBody', properties: { key: 'ret', value: -14, message } },
		]);
		const fails = (response: IDataObject) =>
			(cred.test.rules ?? []).some((rule) => {
				const { key, value } = rule.properties as { key: string; value: unknown };
				return response[key] === value;
			});
		expect(fails({ errcode: -14, errmsg: 'session timeout' })).toBe(true);
		expect(fails({ ret: -14, errmsg: 'session timeout' })).toBe(true);
		expect(fails({ ret: -4, errmsg: 'GetTypingTicket rpc failed' })).toBe(false);
		expect(fails({ ret: -2, errmsg: 'ilink_user_id required' })).toBe(false);
		expect(fails({ ret: 0, typing_ticket: 'T' })).toBe(false);
	});

	it('没有 preAuthentication', () => {
		expect((cred as unknown as Record<string, unknown>).preAuthentication).toBeUndefined();
	});
});
