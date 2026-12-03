import {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

/** iLink Bot 接口的默认基础地址。 */
const DEFAULT_BASE_URL = 'https://ilinkai.weixin.qq.com';

/** 凭证未填写插件版本时声明的 channel_version。 */
const DEFAULT_CHANNEL_VERSION = '2.4.10/n8n-nodes-wechat';

/** 凭证未填写 Bot 标识时声明的 bot_agent。 */
const DEFAULT_BOT_AGENT = 'n8n-nodes-wechat/1';

/** 默认插件版本 2.4.10 编码后的 iLink-App-ClientVersion。 */
const DEFAULT_CLIENT_VERSION = '132106';

/** 凭证测试使用的固定 X-WECHAT-UIN，为十进制字符串 1234567890 的 base64。 */
const TEST_WECHAT_UIN = 'MTIzNDU2Nzg5MA==';

/** 凭证测试判定令牌失效时的提示。 */
const TOKEN_EXPIRED_MESSAGE =
	'凭证测试失败：errcode=-14，令牌已失效。请在 Wechat ClawBot 节点「登录」资源中重新扫码，并用新的 bot_token 更新「Bot令牌(bot_token)」';

/** 返回读取凭证文本字段、留空时取默认值的表达式。 */
const settingOrDefault = (field: string, fallback: string): string =>
	`={{ String($credentials.${field} || '').trim() || '${fallback}' }}`;

export class WechatClawBotApi implements ICredentialType {
	displayName = 'Wechat ClawBot API';
	name = 'wechatClawBotApi';
	icon: Icon = { light: 'file:WechatClawBot.svg', dark: 'file:WechatClawBot.svg' };
	documentationUrl = 'https://github.com/malonzhao/n8n-nodes-wechat/blob/main/docs/clawbot.md';
	properties: INodeProperties[] = [
		{
			displayName: 'Bot令牌(bot_token)',
			name: 'bot_token',
			hint: '填写 Wechat ClawBot 节点「登录」资源中「查询扫码状态」输出的 bot_token；同一微信号重新扫码后旧令牌立即失效，需要换成新的值',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
		{
			displayName: '接口地址(baseurl)',
			name: 'baseurl',
			hint: '填写 Wechat ClawBot 节点「登录」资源中「查询扫码状态」输出的 baseurl；扫码结果返回的地址与默认地址不同时，以扫码结果为准',
			type: 'string',
			default: DEFAULT_BASE_URL,
			placeholder: DEFAULT_BASE_URL,
		},
		{
			displayName: '扫码用户ID(ilink_user_id)',
			name: 'ilink_user_id',
			hint: '填写 Wechat ClawBot 节点「登录」资源中「查询扫码状态」输出的 ilink_user_id，即扫码绑定的微信用户；用于凭证测试，发送消息时作为接收方的最后备选，可留空',
			type: 'string',
			default: '',
			placeholder: 'xxxxxxxx@im.wechat',
		},
		{
			displayName: '插件版本(channel_version)',
			name: 'channel_version',
			hint: '向服务端声明的插件版本，留空时使用默认值；腾讯提高最低支持版本、接口提示版本过低时，再改为更新的版本号',
			type: 'string',
			default: '',
			placeholder: DEFAULT_CHANNEL_VERSION,
		},
		{
			displayName: 'Bot标识(bot_agent)',
			name: 'bot_agent',
			hint: '向服务端声明的客户端标识，只用于服务端统计，留空时使用默认值',
			type: 'string',
			default: '',
			placeholder: DEFAULT_BOT_AGENT,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: { Authorization: "=Bearer {{ String($credentials.bot_token || '').trim() }}" },
		},
	};

	test: ICredentialTestRequest = {
		request: {
			method: 'POST',
			baseURL: `={{ (String($credentials.baseurl || '').trim() || '${DEFAULT_BASE_URL}').replace(/\\/+$/, '') }}`,
			url: '/ilink/bot/getconfig',
			headers: {
				'iLink-App-Id': 'bot',
				'iLink-App-ClientVersion': DEFAULT_CLIENT_VERSION,
				AuthorizationType: 'ilink_bot_token',
				'X-WECHAT-UIN': TEST_WECHAT_UIN,
			},
			body: {
				ilink_user_id: "={{ String($credentials.ilink_user_id || '').trim() }}",
				base_info: {
					channel_version: settingOrDefault('channel_version', DEFAULT_CHANNEL_VERSION),
					bot_agent: settingOrDefault('bot_agent', DEFAULT_BOT_AGENT),
				},
			},
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'errcode',
					value: -14,
					message: TOKEN_EXPIRED_MESSAGE,
				},
			},
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'ret',
					value: -14,
					message: TOKEN_EXPIRED_MESSAGE,
				},
			},
		],
	};
}
