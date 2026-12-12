import {
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestHelper,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';
import { TOKEN_ERRCODE_HINTS, TRUSTED_IP_HINT } from '../nodes/WechatWeCom/GenericFunctions';
import {
	buildProxyOptions,
	createProxyProperties,
	toTokenRequestError,
} from '../utils/CredentialProxy';

export class WechatWeComApi implements ICredentialType {
	displayName = 'Wechat WeCom API';
	name = 'wechatWeComApi';
	icon: Icon = { light: 'file:WechatWeCom.svg', dark: 'file:WechatWeCom.svg' };
	documentationUrl = 'https://developer.work.weixin.qq.com/document/path/91039';
	properties: INodeProperties[] = [
		{
			displayName: '接口基础地址(BaseURL)',
			name: 'baseURL',
			type: 'hidden',
			default: 'https://qyapi.weixin.qq.com',
		},
		{
			displayName: '企业ID(corpid)',
			name: 'corpid',
			hint: '企业的唯一标识，在企业微信管理后台「我的企业 - 企业信息」中查看「企业ID」',
			type: 'string',
			default: '',
			required: true,
		},
		{
			displayName: '应用Secret(corpsecret)',
			name: 'corpsecret',
			hint: '自建应用的 Secret，在管理后台「应用管理 - 应用 - 自建」中打开对应应用查看；调用客户联系接口时可填写「客户联系」的 Secret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
		{
			displayName: '应用ID(agentid)',
			name: 'agentid',
			hint: '自建应用的 AgentId，为纯数字，在管理后台「应用管理 - 应用」中打开对应应用查看；发送应用消息时必填，其他操作可留空',
			type: 'string',
			default: '',
		},
		...createProxyProperties('应用的「企业可信IP」'),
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
		const { baseURL, corpid, corpsecret } = credentials as Record<string, string>;
		const proxy = buildProxyOptions(credentials);
		let res;
		try {
			res = await this.helpers.httpRequest({
				method: 'GET',
				baseURL,
				url: '/cgi-bin/gettoken',
				qs: { corpid, corpsecret },
				...(proxy && { proxy }),
			});
		} catch (error) {
			throw toTokenRequestError(error, credentials);
		}
		if (res.errcode !== undefined && Number(res.errcode) !== 0) {
			const hint = TOKEN_ERRCODE_HINTS[Number(res.errcode)];
			throw new Error(
				`获取 access_token 失败：errcode=${res.errcode}，errmsg=${res.errmsg}${hint ? `；${hint}` : ''}`,
			);
		}
		return { sessionToken: res.access_token, expiresAt: Date.now() + res.expires_in * 1000 };
	}

	/** 把 access_token 写入请求的 qs，启用代理时附加 proxy，返回新的请求选项。 */
	authenticate = async (
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> => {
		const proxy = buildProxyOptions(credentials);
		return {
			...requestOptions,
			qs: { ...requestOptions.qs, access_token: credentials.sessionToken },
			...(proxy && { proxy }),
		};
	};

	test: ICredentialTestRequest = {
		request: { url: '={{$credentials.baseURL}}/cgi-bin/get_api_domain_ip' },
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'errcode',
					value: 60020,
					message: `凭证测试失败：errcode=60020；${TRUSTED_IP_HINT}`,
				},
			},
		],
	};
}
