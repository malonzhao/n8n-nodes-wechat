import { Icon, ICredentialType, INodeProperties, IAuthenticateGeneric } from 'n8n-workflow';

// eslint-disable-next-line @n8n/community-nodes/credential-test-required
export class WechatWorkWebhookApi implements ICredentialType {
	displayName = 'Wechat Work Webhook API';
	name = 'wechatWorkWebhookApi';
	icon: Icon = 'file:WechatWork.svg';
	documentationUrl = 'https://developer.work.weixin.qq.com/document/path/99110';
	properties: INodeProperties[] = [
		// eslint-disable-next-line @n8n/community-nodes/credential-unnecessary-password
		{
			displayName: '机器人Key',
			name: 'key',
			description:
				'群机器人 Webhook 地址中 key= 后面的部分，在群聊中添加机器人后可查看 Webhook 地址',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { qs: { key: '={{$credentials.key}}' } },
	};
}
