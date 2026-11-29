import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { createFakeContext } from '../../helpers/fakeExecuteFunctions';
import { AES_KEY } from '../../helpers/wecomCrypto';

describe('公众号 v2 被动回复（过渡实现）', () => {
	it('收到 2 个 item 时只为第 0 个应答一次，输出 1 个 item 且 pairedItem 为第 0 个', async () => {
		const { ctx, sendResponse, httpRequestWithAuthentication } = createFakeContext({
			typeVersion: 2,
			nodeName: 'Wechat OfficialAccount',
			nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
			parameters: {
				resource: 'response',
				operation: 'respondText',
				ToUserName: 'oUser1',
				FromUserName: 'gh_abc',
				CreateTime: 1700000000,
				MsgType: 'text',
				Content: '你好',
			},
			items: [{ json: { n: 1 } }, { json: { n: 2 } }],
			parentNodes: [
				{
					name: 'Wechat OfficialAccount Trigger',
					type: 'n8n-nodes-wechat.wechatOfficialAccountTrigger',
					typeVersion: 1,
					parameters: { encryptType: 'plaintext', token: 'tk', aesKey: AES_KEY },
				} as never,
			],
		});

		const result = await new WechatOfficialAccount().execute.call(ctx);

		expect(sendResponse).toHaveBeenCalledTimes(1);
		expect(sendResponse.mock.calls[0][0]).toMatchObject({
			headers: { 'Content-Type': 'application/xml' },
			statusCode: 200,
			body: expect.stringContaining('<Content><![CDATA[你好]]></Content>'),
		});
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(result).toEqual([
			[
				{
					json: {
						ToUserName: 'oUser1',
						FromUserName: 'gh_abc',
						CreateTime: 1700000000,
						MsgType: 'text',
						Content: '你好',
						success: true,
					},
					pairedItem: { item: 0 },
				},
			],
		]);
	});

	it('没有上游 Trigger 时报错且不应答', async () => {
		const { ctx, sendResponse } = createFakeContext({
			typeVersion: 2,
			nodeName: 'Wechat OfficialAccount',
			nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
			parameters: { resource: 'response', operation: 'respondText', MsgType: 'text' },
		});

		await expect(new WechatOfficialAccount().execute.call(ctx)).rejects.toThrow(
			'该工作流需由Wechat OfficialAccount Trigger触发',
		);
		expect(sendResponse).not.toHaveBeenCalled();
	});
});
