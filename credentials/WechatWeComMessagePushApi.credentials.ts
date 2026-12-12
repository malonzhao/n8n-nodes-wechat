import {
	Icon,
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

/** 从 key 或完整 Webhook 地址中提取消息推送 key，并去掉首尾空白。 */
export const normalizeMessagePushKey = (value: unknown): string => {
	const text = String(value ?? '')
		.trim()
		.replace(/^['"]+|['"]+$/g, '')
		.trim();
	const match = text.match(/(?:^|[?&;])key=([^&#\s'"]+)/);
	return match ? match[1] : text;
};

export class WechatWeComMessagePushApi implements ICredentialType {
	displayName = 'Wechat WeCom Message Push API';
	name = 'wechatWeComMessagePushApi';
	icon: Icon = { light: 'file:WechatWeCom.svg', dark: 'file:WechatWeCom.svg' };
	documentationUrl = 'https://developer.work.weixin.qq.com/document/path/99110';
	properties: INodeProperties[] = [
		// eslint-disable-next-line @n8n/community-nodes/credential-unnecessary-password
		{
			displayName: '消息推送Key(key)',
			name: 'key',
			hint: '在内部群聊右上角「···」→「消息推送」中点击对应的消息推送，复制 Webhook 地址中 key= 后面的 36 位字符，也可以直接粘贴完整地址；不是智能机器人的 BotID 或 Secret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
	];

	/** 把凭证中提取出的 key 写入请求的 qs，返回新的请求选项。 */
	authenticate = async (
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> => ({
		...requestOptions,
		qs: { ...requestOptions.qs, key: normalizeMessagePushKey(credentials.key) },
	});

	test: ICredentialTestRequest = {
		request: {
			method: 'POST',
			url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send',
			body: { msgtype: 'text', text: {} },
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'errcode',
					value: 93000,
					message:
						'凭证测试失败：errcode=93000，key 无效。请在「消息推送Key(key)」中填写内部群聊「消息推送」Webhook 地址中 key= 后面的 36 位字符，不要填写智能机器人的 BotID 或 Secret',
				},
			},
		],
	};
}
