import FormData from 'form-data';
import { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { WechatOfficialAccount } from '../../../nodes/WechatOfficialAccount/WechatOfficialAccount.node';
import { buildUploadOptions } from '../../../utils/Helpers';
import { binaryItem, createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

/** 公众号凭证的固定字段。 */
const OA_CRED = {
	baseURL: 'https://api.weixin.qq.com',
	appid: 'wx1',
	secret: 's1',
	sessionToken: 'T',
};

/** 公众号 v1 的 HttpRequest 基础配置。 */
const CLIENT_OPTIONS = {
	baseURL: 'https://api.weixin.qq.com',
	returnFullResponse: true,
	json: true,
	encoding: 'arraybuffer',
};

/** 构造公众号 v1 的伪造上下文，凭证 token 默认未过期。 */
const createOfficialAccountContext = (options: Parameters<typeof createFakeContext>[0] = {}) =>
	createFakeContext({
		typeVersion: 1,
		nodeName: 'Wechat OfficialAccount',
		nodeType: 'n8n-nodes-wechat.wechatOfficialAccount',
		credentials: {
			wechatOfficialAccountApi: { ...OA_CRED, expiresAt: Date.now() + 3600 * 1000 },
		},
		...options,
	});

/** 以 v1 入口执行公众号节点。 */
const run = (ctx: ReturnType<typeof createFakeContext>['ctx']) =>
	new WechatOfficialAccount().execute.call(ctx);

/** 按 form-data 的格式拼出单个文件字段的 multipart 文本。 */
const fileMultipart = (
	boundary: string,
	field: string,
	filename: string,
	type: string,
	data: string,
) =>
	`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n${data}\r\n`;

/** 按 form-data 的格式拼出单个文本字段的 multipart 文本。 */
const textMultipart = (boundary: string, field: string, value: string) =>
	`--${boundary}\r\nContent-Disposition: form-data; name="${field}"\r\n\r\n${value}\r\n`;

describe('公众号 v1 表征：上传临时素材', () => {
	it('以第 0 个 item 的二进制构造 multipart 请求，type 放在 qs 中', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ type: 'image', media_id: 'M-1', created_at: 1 }));
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'uploadTempMedia',
				type: 'image',
				mediaBINARY_PROPERTY_NAME: 'data',
			},
			items: [
				binaryItem('data', Buffer.from('FIRST'), { fileName: 'a.png', mimeType: 'image/png' }),
				binaryItem('data', Buffer.from('SECOND'), { fileName: 'b.png', mimeType: 'image/png' }),
			],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [, options] = httpRequestWithAuthentication.mock.calls[0] as [
			string,
			IHttpRequestOptions,
		];
		const formData = options.body as FormData;
		expect(formData).toBeInstanceOf(FormData);
		const boundary = formData.getBoundary();
		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...CLIENT_OPTIONS,
					method: 'POST',
					url: '/cgi-bin/media/upload',
					qs: { type: 'image' },
					body: formData,
					headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
				},
			],
		]);
		expect(formData.getBuffer().toString()).toEqual(
			fileMultipart(boundary, 'media', 'a.png', 'image/png', 'FIRST') + `--${boundary}--\r\n`,
		);
		expect(ctx.helpers.getBinaryDataBuffer).toHaveBeenCalledTimes(1);
		expect(ctx.helpers.getBinaryDataBuffer).toHaveBeenCalledWith(0, 'data');
		expect(result).toEqual([
			[{ json: { type: 'image', media_id: 'M-1', created_at: 1 }, binary: {} }],
		]);
	});

	it('buildUploadOptions 默认读取第 0 个 item，非二进制字段经 JSON.stringify 写入表单', async () => {
		const { ctx } = createOfficialAccountContext({
			items: [
				binaryItem('data', Buffer.from('FIRST'), { fileName: 'a.png', mimeType: 'image/png' }),
				binaryItem('data', Buffer.from('SECOND'), { fileName: 'b.png', mimeType: 'image/png' }),
			],
		});
		const description: IDataObject = { title: '标题', introduction: '' };

		const options = await buildUploadOptions(ctx, {
			method: 'POST',
			url: '/cgi-bin/material/add_material',
			qs: { type: 'video' },
			body: { mediaBINARY_PROPERTY_NAME: 'data', description, count: 1 },
		});

		const formData = options.body as FormData;
		expect(formData).toBeInstanceOf(FormData);
		const boundary = formData.getBoundary();
		expect(options).toEqual({
			method: 'POST',
			url: '/cgi-bin/material/add_material',
			qs: { type: 'video' },
			body: formData,
			headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
		});
		expect(formData.getBuffer().toString()).toEqual(
			fileMultipart(boundary, 'media', 'a.png', 'image/png', 'FIRST') +
				textMultipart(boundary, 'description', JSON.stringify(description)) +
				textMultipart(boundary, 'count', '1') +
				`--${boundary}--\r\n`,
		);
		expect(ctx.helpers.getBinaryDataBuffer).toHaveBeenCalledWith(0, 'data');
	});
});

describe('公众号 v1 表征：access_token 刷新', () => {
	it('expiresAt 已过期时先以空 sessionToken 调用 get_api_domain_ip，再发业务请求', async () => {
		const credential = { ...OA_CRED, expiresAt: Date.now() - 1000 };
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValueOnce(fullResponse({ dns: [] }))
			.mockResolvedValueOnce(fullResponse({ openid: 'o1' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: 'zh_CN' },
			credentials: { wechatOfficialAccountApi: credential },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{ ...CLIENT_OPTIONS, method: 'GET', url: '/cgi-bin/get_api_domain_ip' },
				{
					credentialsDecrypted: {
						id: 'wechatOfficialAccountApi-id',
						name: 'wechatOfficialAccountApi-name',
						type: 'wechatOfficialAccountApi',
						data: { ...credential, sessionToken: '' },
					},
				},
			],
			[
				'wechatOfficialAccountApi',
				{
					...CLIENT_OPTIONS,
					headers: {},
					method: 'GET',
					url: '/cgi-bin/user/info',
					qs: { openid: 'o1', lang: 'zh_CN' },
					body: {},
				},
			],
		]);
		expect(result).toEqual([[{ json: { openid: 'o1' }, binary: {} }]]);
	});

	it('凭证缺少 expiresAt 时不刷新，直接发业务请求', async () => {
		const httpRequestWithAuthentication = jest
			.fn()
			.mockResolvedValue(fullResponse({ openid: 'o1' }));
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getUserInfo', openid: 'o1', lang: 'zh_CN' },
			credentials: { wechatOfficialAccountApi: { ...OA_CRED } },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(httpRequestWithAuthentication.mock.calls).toEqual([
			[
				'wechatOfficialAccountApi',
				{
					...CLIENT_OPTIONS,
					headers: {},
					method: 'GET',
					url: '/cgi-bin/user/info',
					qs: { openid: 'o1', lang: 'zh_CN' },
					body: {},
				},
			],
		]);
		expect(result).toEqual([[{ json: { openid: 'o1' }, binary: {} }]]);
	});
});
