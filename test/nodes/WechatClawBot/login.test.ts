import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatClawBot } from '../../../nodes/WechatClawBot/WechatClawBot.node';
import { DEFAULT_BASE_URL } from '../../../nodes/WechatClawBot/GenericFunctions';
import { QRCODE_STATUS_TIMEOUT } from '../../../nodes/WechatClawBot/actions/login/getQrcodeStatus.operation';
import { createFakeContext, FakeContextOptions } from '../../helpers/fakeExecuteFunctions';

const node = new WechatClawBot();

const VERIFY_PIN_BASE64 = Buffer.from('{"verify_pin":1}', 'utf8').toString('base64');

/** 已配置的 ClawBot 凭证，用于确认登录操作既不读取也不修改它。 */
const storedCredentials = () => ({
	wechatClawBotApi: {
		bot_token: 'OLD_TOKEN',
		baseurl: 'https://custom.ilink.invalid',
		ilink_user_id: 'user_a@im.wechat',
		channel_version: '',
		bot_agent: '',
	},
});

/** 以「登录」资源构造执行上下文，并挂上可观察的工作流静态数据。 */
const loginContext = (operation: string, options: FakeContextOptions = {}) => {
	const credentials = storedCredentials();
	const staticData: IDataObject = {};
	const fake = createFakeContext({
		nodeName: 'Wechat ClawBot',
		nodeType: 'n8n-nodes-wechat.wechatClawBot',
		credentials,
		...options,
		parameters: { resource: 'login', operation, options: {}, ...options.parameters },
	});
	const getWorkflowStaticData = jest.fn(() => staticData);
	Object.assign(fake.ctx, { getWorkflowStaticData });
	return { ...fake, credentials, staticData, getWorkflowStaticData };
};

/** 构造 axios 风格的请求错误。 */
const requestError = (message: string, extra: IDataObject = {}) =>
	Object.assign(new Error(message), extra);

describe('ClawBot 登录：获取登录二维码', () => {
	const qrResponse = {
		qrcode: 'QR1',
		qrcode_img_content: 'https://liteapp.weixin.qq.com/q/abc?qrcode=QR1&bot_type=3',
		ret: 0,
	};

	it('请求固定发往默认接口地址，不带 Authorization 与 base_info，原样输出', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = loginContext('getLoginQrcode');
		httpRequest.mockResolvedValue(qrResponse);
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([{ json: qrResponse, pairedItem: { item: 0 } }]);
		expect(httpRequest).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		const [options] = httpRequest.mock.calls[0];
		expect(options).toEqual({
			method: 'POST',
			baseURL: DEFAULT_BASE_URL,
			url: '/ilink/bot/get_bot_qrcode',
			qs: { bot_type: 3 },
			headers: { 'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': '132106' },
			body: { local_token_list: [] },
			json: true,
		});
		expect(options.headers).not.toHaveProperty('Authorization');
		expect(options.headers).not.toHaveProperty('AuthorizationType');
		expect(options.headers).not.toHaveProperty('X-WECHAT-UIN');
		expect(options.body).not.toHaveProperty('base_info');
	});

	it('凭证中填写了其他接口地址时仍发往默认地址，且不读取凭证', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode');
		httpRequest.mockResolvedValue(qrResponse);
		await node.execute.call(ctx);
		expect(httpRequest.mock.calls[0][0].baseURL).toBe('https://ilinkai.weixin.qq.com');
		expect(ctx.getCredentials).not.toHaveBeenCalled();
	});

	it('开启「要求数字校验」时请求体带 bot_spam_business_data', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode', {
			parameters: { options: { requireVerifyCode: true } },
		});
		httpRequest.mockResolvedValue(qrResponse);
		await node.execute.call(ctx);
		expect(httpRequest.mock.calls[0][0].body).toEqual({
			local_token_list: [],
			bot_spam_business_data: VERIFY_PIN_BASE64,
		});
		expect(VERIFY_PIN_BASE64).toBe('eyJ2ZXJpZnlfcGluIjoxfQ==');
	});

	it.each([
		['未填写选项', {}],
		['显式关闭', { requireVerifyCode: false }],
	])('%s时请求体不带 bot_spam_business_data', async (_, options) => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode', { parameters: { options } });
		httpRequest.mockResolvedValue(qrResponse);
		await node.execute.call(ctx);
		expect(httpRequest.mock.calls[0][0].body).toEqual({ local_token_list: [] });
	});

	it('接口以文本返回时按 JSON 解析后原样输出', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode');
		httpRequest.mockResolvedValue(JSON.stringify(qrResponse));
		const [output] = await node.execute.call(ctx);
		expect(output[0].json).toEqual(qrResponse);
	});

	it('HTTP 请求失败时抛出带 itemIndex 的 NodeApiError', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode');
		httpRequest.mockRejectedValue(
			requestError('Request failed with status code 502', { response: { status: 502 } }),
		);
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('获取登录二维码失败');
		expect(error.description).toContain(DEFAULT_BASE_URL);
		expect(error.context.itemIndex).toBe(0);
	});

	it('接口返回的 ret 不为 0 时抛出 NodeApiError', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode');
		httpRequest.mockResolvedValue({ ret: -1, errmsg: 'system error' });
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-1');
		expect(error.message).toContain('system error');
	});

	it('多个 item 逐项执行，各自读取选项并带 pairedItem', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode', {
			items: [{ json: {} }, { json: {} }, { json: {} }],
			itemParameters: [{ options: {} }, { options: { requireVerifyCode: true } }, { options: {} }],
		});
		httpRequest
			.mockResolvedValueOnce({ qrcode: 'Q0', ret: 0 })
			.mockResolvedValueOnce({ qrcode: 'Q1', ret: 0 })
			.mockResolvedValueOnce({ qrcode: 'Q2', ret: 0 });
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([
			{ json: { qrcode: 'Q0', ret: 0 }, pairedItem: { item: 0 } },
			{ json: { qrcode: 'Q1', ret: 0 }, pairedItem: { item: 1 } },
			{ json: { qrcode: 'Q2', ret: 0 }, pairedItem: { item: 2 } },
		]);
		expect(httpRequest.mock.calls.map(([options]) => options.body)).toEqual([
			{ local_token_list: [] },
			{ local_token_list: [], bot_spam_business_data: VERIFY_PIN_BASE64 },
			{ local_token_list: [] },
		]);
	});

	it('开启「出错时继续」时失败项输出错误并继续后续 item', async () => {
		const { ctx, httpRequest } = loginContext('getLoginQrcode', {
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
		});
		httpRequest
			.mockRejectedValueOnce(requestError('socket hang up'))
			.mockResolvedValueOnce({ qrcode: 'Q1', ret: 0 });
		const [output] = await node.execute.call(ctx);
		expect(output).toHaveLength(2);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toContain('获取登录二维码失败');
		expect(output[1]).toEqual({ json: { qrcode: 'Q1', ret: 0 }, pairedItem: { item: 1 } });
	});
});

describe('ClawBot 登录：查询扫码状态', () => {
	const statusContext = (parameters: IDataObject = {}, options: FakeContextOptions = {}) =>
		loginContext('getQrcodeStatus', {
			...options,
			parameters: { qrcode: 'QR1', ...parameters },
		});

	it('以 GET 长轮询默认地址，请求只带 qrcode，客户端超时 40 秒，不带鉴权与 base_info', async () => {
		const { ctx, httpRequest, httpRequestWithAuthentication } = statusContext();
		httpRequest.mockResolvedValue({ ret: 0, status: 'wait' });
		await node.execute.call(ctx);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		expect(httpRequest.mock.calls[0][0]).toEqual({
			method: 'GET',
			baseURL: DEFAULT_BASE_URL,
			url: '/ilink/bot/get_qrcode_status',
			qs: { qrcode: 'QR1' },
			timeout: QRCODE_STATUS_TIMEOUT,
			headers: { 'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': '132106' },
			json: true,
		});
		expect(QRCODE_STATUS_TIMEOUT).toBe(40_000);
	});

	it.each([
		['wait', { ret: 0, status: 'wait' }],
		[
			'confirmed',
			{
				ret: 0,
				status: 'confirmed',
				bot_token: 'NEW_TOKEN',
				ilink_bot_id: 'bot_1@im.bot',
				baseurl: 'https://ilinkai.weixin.qq.com',
				ilink_user_id: 'user_a@im.wechat',
			},
		],
		['expired', { ret: 0, status: 'expired' }],
		['binded_redirect', { ret: 0, status: 'binded_redirect' }],
		['scaned_but_redirect', { ret: 0, status: 'scaned_but_redirect', redirect_host: 'h.invalid' }],
		['need_verifycode', { ret: 0, status: 'need_verifycode' }],
	])('status 为 %s 时原样输出', async (_, response) => {
		const { ctx, httpRequest } = statusContext();
		httpRequest.mockResolvedValue(response);
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
		expect(httpRequest).toHaveBeenCalledTimes(1);
	});

	it.each([
		['axios 超时错误码', requestError('timeout of 40000ms exceeded', { code: 'ECONNABORTED' })],
		['cause 中的 ECONNABORTED', requestError('aborted', { cause: { code: 'ECONNABORTED' } })],
	])('客户端超时（%s）时输出 status 为 wait', async (_, error) => {
		const { ctx, httpRequest } = statusContext();
		httpRequest.mockRejectedValue(error);
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([{ json: { status: 'wait' }, pairedItem: { item: 0 } }]);
	});

	it.each([
		['connect ETIMEDOUT', requestError('connect ETIMEDOUT 1.2.3.4:443', { code: 'ETIMEDOUT' })],
		['cause 中的 ETIMEDOUT', requestError('aborted', { cause: { code: 'ETIMEDOUT' } })],
		['ESOCKETTIMEDOUT', requestError('socket timeout', { code: 'ESOCKETTIMEDOUT' })],
		['message 含 timeout 但没有超时错误码', requestError('upstream timeout')],
	])('%s 按接口错误报错，不当作 wait', async (_, error) => {
		const { ctx, httpRequest } = statusContext();
		httpRequest.mockRejectedValue(error);
		const result = await node.execute.call(ctx).catch((e) => e);
		expect(result).toBeInstanceOf(NodeApiError);
		expect(result.description).toContain(DEFAULT_BASE_URL);
		expect(result.context.itemIndex).toBe(0);
	});

	it('接口返回的 ret 不为 0 时抛出 NodeApiError', async () => {
		const { ctx, httpRequest } = statusContext();
		httpRequest.mockResolvedValue({ ret: -1, errmsg: 'system error' });
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('ret=-1');
		expect(error.message).toContain('system error');
	});

	it('其他 HTTP 失败时抛出带 itemIndex 的 NodeApiError', async () => {
		const { ctx, httpRequest } = statusContext();
		httpRequest.mockRejectedValue(
			requestError('Request failed with status code 500', { response: { status: 500 } }),
		);
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('查询扫码状态失败');
		expect(error.context.itemIndex).toBe(0);
	});

	it('填写校验数字时查询参数带 verify_code，首尾空白被去掉', async () => {
		const { ctx, httpRequest } = statusContext({ options: { verify_code: ' 123456 ' } });
		httpRequest.mockResolvedValue({ ret: 0, status: 'scaned' });
		await node.execute.call(ctx);
		expect(httpRequest.mock.calls[0][0].qs).toEqual({ qrcode: 'QR1', verify_code: '123456' });
	});

	it('校验数字留空时查询参数只有 qrcode', async () => {
		const { ctx, httpRequest } = statusContext({ options: { verify_code: '' } });
		httpRequest.mockResolvedValue({ ret: 0, status: 'wait' });
		await node.execute.call(ctx);
		expect(httpRequest.mock.calls[0][0].qs).toEqual({ qrcode: 'QR1' });
	});

	it.each([
		['主机名', 'redirect.ilink.invalid'],
		['带协议与末尾斜杠', 'https://redirect.ilink.invalid/'],
		['带首尾空白', '  redirect.ilink.invalid  '],
	])('填写轮询地址（%s）时请求发往 https://<redirect_host>', async (_, redirectHost) => {
		const { ctx, httpRequest } = statusContext({ options: { redirect_host: redirectHost } });
		httpRequest.mockResolvedValue({ ret: 0, status: 'scaned' });
		await node.execute.call(ctx);
		const [options] = httpRequest.mock.calls[0];
		expect(options.baseURL).toBe('https://redirect.ilink.invalid');
		expect(options.url).toBe('/ilink/bot/get_qrcode_status');
	});

	it('轮询地址请求失败时说明中带上该地址', async () => {
		const { ctx, httpRequest } = statusContext({
			options: { redirect_host: 'redirect.ilink.invalid' },
		});
		httpRequest.mockRejectedValue(requestError('getaddrinfo ENOTFOUND redirect.ilink.invalid'));
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.description).toContain('https://redirect.ilink.invalid');
	});

	it('二维码为空时在本地报错，不发请求', async () => {
		const { ctx, httpRequest } = statusContext({ qrcode: '  ' });
		const error = await node.execute.call(ctx).catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「二维码(qrcode)」不能为空');
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('扫码确认后不读取、不修改凭证，也不写入工作流静态数据', async () => {
		const { ctx, httpRequest, credentials, staticData, getWorkflowStaticData } = statusContext();
		const before = structuredClone(credentials);
		httpRequest.mockResolvedValue({
			ret: 0,
			status: 'confirmed',
			bot_token: 'NEW_TOKEN',
			ilink_bot_id: 'bot_1@im.bot',
			baseurl: 'https://ilinkai.weixin.qq.com',
			ilink_user_id: 'user_a@im.wechat',
		});
		const [output] = await node.execute.call(ctx);
		expect(output[0].json.bot_token).toBe('NEW_TOKEN');
		expect(credentials).toEqual(before);
		expect(ctx.getCredentials).not.toHaveBeenCalled();
		expect(getWorkflowStaticData).not.toHaveBeenCalled();
		expect(staticData).toEqual({});
	});

	it('多个 item 逐项执行，各自读取二维码并带 pairedItem', async () => {
		const { ctx, httpRequest } = statusContext(
			{},
			{
				items: [{ json: {} }, { json: {} }],
				itemParameters: [{ qrcode: 'QA' }, { qrcode: 'QB' }],
			},
		);
		httpRequest
			.mockResolvedValueOnce({ ret: 0, status: 'wait' })
			.mockResolvedValueOnce({ ret: 0, status: 'expired' });
		const [output] = await node.execute.call(ctx);
		expect(output).toEqual([
			{ json: { ret: 0, status: 'wait' }, pairedItem: { item: 0 } },
			{ json: { ret: 0, status: 'expired' }, pairedItem: { item: 1 } },
		]);
		expect(httpRequest.mock.calls.map(([options]) => options.qs)).toEqual([
			{ qrcode: 'QA' },
			{ qrcode: 'QB' },
		]);
	});
});
