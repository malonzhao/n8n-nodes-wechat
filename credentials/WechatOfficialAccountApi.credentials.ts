import {
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestHelper,
	INodeProperties,
	IAuthenticateGeneric,
} from 'n8n-workflow';
import {
	IP_WHITELIST_HINT,
	TOKEN_ERRCODE_HINTS,
} from '../nodes/WechatOfficialAccount/GenericFunctions';

export class WechatOfficialAccountApi implements ICredentialType {
	displayName = 'Wechat OfficialAccount API';
	name = 'wechatOfficialAccountApi';
	icon: Icon = { light: 'file:WechatOfficialAccount.svg', dark: 'file:WechatOfficialAccount.svg' };
	documentationUrl = 'https://developers.weixin.qq.com/doc/service/guide/';
	properties: INodeProperties[] = [
		{
			displayName: '接口基础地址(BaseURL)',
			name: 'baseURL',
			type: 'hidden',
			default: 'https://api.weixin.qq.com',
		},
		{
			displayName: '开发者ID(appid)',
			name: 'appid',
			hint: '公众号的 AppID，在微信开发者平台「我的业务」中选择对应公众号，于「基础信息」中查看',
			type: 'string',
			default: '',
			required: true,
		},
		{
			displayName: '开发者密码(secret)',
			name: 'secret',
			hint: '公众号的 AppSecret，在微信开发者平台「我的业务」中选择对应公众号，于「基础信息 - 开发密钥」中获取；平台不保存 AppSecret，忘记时只能重置，重置后旧值失效',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
		{
			displayName: 'SessionToken',
			name: 'sessionToken',
			type: 'hidden',
			default: '',
			typeOptions: { expirable: true, password: true },
		},
		{
			displayName: 'expiresAt',
			name: 'expiresAt',
			type: 'hidden',
			default: 0,
		},
	];
	async preAuthentication(this: IHttpRequestHelper, credentials: ICredentialDataDecryptedObject) {
		const { baseURL, appid, secret } = credentials as Record<string, string>;
		const res = await this.helpers.httpRequest({
			method: 'POST',
			baseURL,
			url: '/cgi-bin/stable_token',
			body: { grant_type: 'client_credential', appid, secret },
			json: true,
		});
		if (res.errcode !== undefined && Number(res.errcode) !== 0) {
			const hint = TOKEN_ERRCODE_HINTS[Number(res.errcode)];
			throw new Error(
				`获取 access_token 失败：errcode=${res.errcode}，errmsg=${res.errmsg}${hint ? `；${hint}` : ''}`,
			);
		}
		return { sessionToken: res.access_token, expiresAt: Date.now() + res.expires_in * 1000 };
	}

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { qs: { access_token: '={{$credentials.sessionToken}}' } },
	};

	test: ICredentialTestRequest = {
		request: { url: '={{$credentials.baseURL}}/cgi-bin/get_api_domain_ip' },
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'errcode',
					value: 40164,
					message: `凭证测试失败：errcode=40164；${IP_WHITELIST_HINT}`,
				},
			},
		],
	};
}
