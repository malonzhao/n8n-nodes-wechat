import { IDataObject, INodeProperties, NodeApiError, NodeOperationError } from 'n8n-workflow';
import { WechatWeCom } from '../../../nodes/WechatWeCom/WechatWeCom.node';
import { createFakeContext, fullResponse } from '../../helpers/fakeExecuteFunctions';

const node = new WechatWeCom();

const credential = (): IDataObject => ({
	baseURL: 'https://qyapi.weixin.qq.com',
	corpid: 'ww1',
	corpsecret: 's1',
	sessionToken: 'T',
	expiresAt: Date.now() + 3600 * 1000,
});

const run = (
	operation: string,
	parameters: IDataObject,
	options: { itemParameters?: IDataObject[]; continueOnFail?: boolean } = {},
) => {
	const { itemParameters = [], continueOnFail = false } = options;
	const fake = createFakeContext({
		parameters: { resource: 'customer', operation, ...parameters },
		itemParameters,
		items: (itemParameters.length ? itemParameters : [{}]).map(() => ({ json: {} })),
		credentials: { wechatWeComApi: credential() },
		continueOnFail,
	});
	return { ...fake, execute: () => node.execute.call(fake.ctx) };
};

const calls = (mock: jest.Mock) => mock.mock.calls.map((c) => c[1] as IDataObject);

const findProperty = (operation: string, name: string) =>
	node.description.properties.find(
		(p) => p.name === name && (p.displayOptions?.show?.operation as string[])?.includes(operation),
	) as INodeProperties;

const groups = (from: number, count: number) =>
	Array.from({ length: count }, (_, k) => ({ chat_id: `wr${from + k}`, status: 0 }));

describe('客户联系：操作列表', () => {
	it('customer 资源的操作下拉包含 7 个客户联系操作', () => {
		const operation = node.description.properties.find(
			(p) =>
				p.name === 'operation' &&
				(p.displayOptions?.show?.resource as string[])?.includes('customer'),
		);
		expect((operation?.options as { value: string }[]).map((o) => o.value)).toEqual([
			'getFollowUserList',
			'getCustomerList',
			'getCustomerDetail',
			'batchGetCustomerDetail',
			'updateCustomerRemark',
			'getGroupChatList',
			'getGroupChatDetail',
		]);
	});
});

describe('客户联系：成员、客户列表与客户详情', () => {
	it('获取配置了客户联系功能的成员列表：GET get_follow_user_list，输出 follow_user', async () => {
		const { httpRequestWithAuthentication, execute } = run('getFollowUserList', {});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, errmsg: 'ok', follow_user: ['zhangsan', 'lisi'] }),
		);
		const [output] = await execute();
		const [type, options] = httpRequestWithAuthentication.mock.calls[0];
		expect(type).toBe('wechatWeComApi');
		expect(options).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/externalcontact/get_follow_user_list',
			qs: {},
		});
		expect(options.body).toBeUndefined();
		expect(output).toEqual([
			{
				json: { errcode: 0, errmsg: 'ok', follow_user: ['zhangsan', 'lisi'] },
				pairedItem: { item: 0 },
			},
		]);
	});

	it('获取客户列表：GET list，qs 为 userid=zhangsan，输出 external_userid 数组', async () => {
		const { httpRequestWithAuthentication, execute } = run('getCustomerList', {
			userid: 'zhangsan',
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, external_userid: ['wmA', 'wmB'] }),
		);
		const [output] = await execute();
		const options = calls(httpRequestWithAuthentication)[0];
		expect(options).toMatchObject({ method: 'GET', url: '/cgi-bin/externalcontact/list' });
		expect(options.qs).toEqual({ userid: 'zhangsan' });
		expect(output[0].json.external_userid).toEqual(['wmA', 'wmB']);
	});

	it('获取客户详情：GET get，未填游标时 qs 只有 external_userid', async () => {
		const { httpRequestWithAuthentication, execute } = run('getCustomerDetail', {
			external_userid: 'wmA',
			cursor: '',
		});
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({
				errcode: 0,
				external_contact: { external_userid: 'wmA' },
				follow_user: [{ userid: 'zhangsan' }],
			}),
		);
		const [output] = await execute();
		const options = calls(httpRequestWithAuthentication)[0];
		expect(options).toMatchObject({ method: 'GET', url: '/cgi-bin/externalcontact/get' });
		expect(options.qs).toEqual({ external_userid: 'wmA' });
		expect(output[0].json).toHaveProperty('external_contact');
		expect(output[0].json).toHaveProperty('follow_user');
	});

	it('获取客户详情：填写游标时 qs 带上 cursor', async () => {
		const { httpRequestWithAuthentication, execute } = run('getCustomerDetail', {
			external_userid: 'wmA',
			cursor: 'NEXT',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(calls(httpRequestWithAuthentication)[0].qs).toEqual({
			external_userid: 'wmA',
			cursor: 'NEXT',
		});
	});

	it('获取客户详情：分页游标求值为 null 时照常请求，qs 中 cursor 为 null，输出接口结果', async () => {
		const response = {
			errcode: 0,
			errmsg: 'ok',
			external_contact: { external_userid: 'wmA' },
			follow_user: [{ userid: 'zhangsan' }],
		};
		const { httpRequestWithAuthentication, execute } = run('getCustomerDetail', {
			external_userid: 'wmA',
			cursor: null,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(calls(httpRequestWithAuthentication)[0].qs).toEqual({
			external_userid: 'wmA',
			cursor: null,
		});
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});
});

describe('客户联系：修改客户备注', () => {
	const base = {
		userid: 'zhangsan',
		external_userid: 'wmA',
		remark: '',
		description: '',
		remark_company: '',
		remark_mobiles: '',
		remark_pic_mediaid: '',
	};

	it('只填写备注名时，请求体只包含 userid、external_userid 与 remark', async () => {
		const { httpRequestWithAuthentication, execute } = run('updateCustomerRemark', {
			...base,
			remark: '老客户',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0, errmsg: 'ok' }));
		await execute();
		const options = calls(httpRequestWithAuthentication)[0];
		expect(options).toMatchObject({ method: 'POST', url: '/cgi-bin/externalcontact/remark' });
		expect(options.body).toEqual({ userid: 'zhangsan', external_userid: 'wmA', remark: '老客户' });
	});

	it('备注手机号按逗号拆分为数组，其余可选字段原样传递', async () => {
		const { httpRequestWithAuthentication, execute } = run('updateCustomerRemark', {
			...base,
			description: '描述',
			remark_company: '腾讯',
			remark_mobiles: ' 13800000000 ，13900000000,, ',
			remark_pic_mediaid: 'MEDIA',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(calls(httpRequestWithAuthentication)[0].body).toEqual({
			userid: 'zhangsan',
			external_userid: 'wmA',
			description: '描述',
			remark_company: '腾讯',
			remark_mobiles: ['13800000000', '13900000000'],
			remark_pic_mediaid: 'MEDIA',
		});
	});
});

describe('客户联系：获取客户群列表与详情', () => {
	const listParams = {
		status_filter: 0,
		owner_userid_list: '',
		returnAll: false,
		cursor: '',
		limit: 50,
	};

	it('不填写群主筛选时请求体不包含 owner_filter', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		const options = calls(httpRequestWithAuthentication)[0];
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/externalcontact/groupchat/list',
		});
		expect(options.body).toEqual({ status_filter: 0, limit: 50 });
	});

	it('群主填写 zhangsan 时 owner_filter.userid_list 为 ["zhangsan"]', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', {
			...listParams,
			owner_userid_list: 'zhangsan',
			status_filter: 1,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect(calls(httpRequestWithAuthentication)[0].body).toEqual({
			status_filter: 1,
			owner_filter: { userid_list: ['zhangsan'] },
			limit: 50,
		});
	});

	it('群主列表按逗号拆分并去掉空白与空项', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', {
			...listParams,
			owner_userid_list: ' zhangsan ，lisi,, ',
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect((calls(httpRequestWithAuthentication)[0].body as IDataObject).owner_filter).toEqual({
			userid_list: ['zhangsan', 'lisi'],
		});
	});

	it('跟进状态为下拉选项 0 到 3，单页数量范围为 1 到 1000', () => {
		const status = findProperty('getGroupChatList', 'status_filter');
		expect(status.type).toBe('options');
		expect((status.options as { value: number }[]).map((o) => o.value)).toEqual([0, 1, 2, 3]);
		expect(findProperty('getGroupChatList', 'limit').typeOptions).toMatchObject({
			minValue: 1,
			maxValue: 1000,
		});
	});

	it.each([
		[true, 1],
		[false, 0],
	])('「返回群成员名字」为 %s 时 need_name 为 %d', async (needName, expected) => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatDetail', {
			chat_id: 'wr1',
			need_name: needName,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		const options = calls(httpRequestWithAuthentication)[0];
		expect(options).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/externalcontact/groupchat/get',
		});
		expect(options.body).toEqual({ chat_id: 'wr1', need_name: expected });
	});

	it('「返回群成员名字」是布尔开关', () => {
		const property = findProperty('getGroupChatDetail', 'need_name');
		expect(property).toMatchObject({
			displayName: '返回群成员名字(need_name)',
			type: 'boolean',
			default: false,
		});
	});
});

describe('客户联系：返回全部', () => {
	const listParams = {
		status_filter: 0,
		owner_userid_list: '',
		returnAll: true,
		cursor: 'IGNORED',
		limit: 1000,
	};

	it('客户群共 2500 个、单页 1000 时依次发起 3 次请求，输出 2500 个 item 且都配对到输入 0', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(0, 1000), next_cursor: 'C1' }),
			)
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(1000, 1000), next_cursor: 'C2' }),
			)
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(2000, 500), next_cursor: '' }),
			);
		const [output] = await execute();
		const bodies = calls(httpRequestWithAuthentication).map((o) => o.body);
		expect(bodies).toEqual([
			{ status_filter: 0, limit: 1000 },
			{ status_filter: 0, limit: 1000, cursor: 'C1' },
			{ status_filter: 0, limit: 1000, cursor: 'C2' },
		]);
		expect(output).toHaveLength(2500);
		expect(output[0]).toEqual({ json: { chat_id: 'wr0', status: 0 }, pairedItem: { item: 0 } });
		expect(output[2499].json).toEqual({ chat_id: 'wr2499', status: 0 });
		expect(output.map((o) => o.pairedItem)).toEqual(Array(2500).fill({ item: 0 }));
	});

	it('第 2 页返回 errcode 不为 0 时按接口错误报错，不输出已获取的部分结果', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(0, 2), next_cursor: 'C1' }),
			)
			.mockResolvedValueOnce(fullResponse({ errcode: 40058, errmsg: 'invalid cursor' }));
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toContain('40058');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});

	it('第 2 页报错且开启 continueOnFail 时该输入 item 只输出一条错误', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams, {
			continueOnFail: true,
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(0, 2), next_cursor: 'C1' }),
			)
			.mockResolvedValueOnce(fullResponse({ errcode: 40058, errmsg: 'invalid cursor' }));
		const [output] = await execute();
		expect(output).toHaveLength(1);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toContain('40058');
	});

	it('翻页中途 access_token 失效时刷新并重放当前页，继续翻页', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(0, 2), next_cursor: 'C1' }),
			)
			.mockResolvedValueOnce(fullResponse({ errcode: 42001, errmsg: 'access_token expired' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, group_chat_list: groups(2, 1) }));
		const [output] = await execute();
		const options = calls(httpRequestWithAuthentication);
		expect(options).toHaveLength(3);
		expect(options[2].body).toEqual(options[1].body);
		expect(httpRequestWithAuthentication.mock.calls[2][2].credentialsDecrypted).toBeDefined();
		expect(output.map((o) => o.json.chat_id)).toEqual(['wr0', 'wr1', 'wr2']);
	});

	it('某一页的列表为空但 next_cursor 非空时继续翻页', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({ errcode: 0, group_chat_list: groups(0, 1), next_cursor: 'C1' }),
			)
			.mockResolvedValueOnce(fullResponse({ errcode: 0, group_chat_list: [], next_cursor: 'C2' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, group_chat_list: groups(1, 1) }));
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(3);
		expect(calls(httpRequestWithAuthentication)[2].body).toMatchObject({ cursor: 'C2' });
		expect(output.map((o) => o.json.chat_id)).toEqual(['wr0', 'wr1']);
	});

	it('某一页的响应缺少 group_chat_list 时继续翻页，不报错', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication
			.mockResolvedValueOnce(fullResponse({ errcode: 0, next_cursor: 'C1' }))
			.mockResolvedValueOnce(fullResponse({ errcode: 0, group_chat_list: groups(0, 2) }));
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(calls(httpRequestWithAuthentication)[1].body).toMatchObject({ cursor: 'C1' });
		expect(output.map((o) => o.json.chat_id)).toEqual(['wr0', 'wr1']);
	});

	it('next_cursor 与上一页相同时报错，避免无限翻页', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams);
		httpRequestWithAuthentication.mockResolvedValue(
			fullResponse({ errcode: 0, group_chat_list: groups(0, 1), next_cursor: 'SAME' }),
		);
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('SAME');
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});

	it('多个输入 item 开启返回全部时，各自的记录配对到各自的输入', async () => {
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', listParams, {
			itemParameters: [{ owner_userid_list: 'a' }, { owner_userid_list: 'b' }],
		});
		httpRequestWithAuthentication.mockImplementation(
			async (_type: string, options: IDataObject) => {
				const owner = ((options.body as IDataObject).owner_filter as IDataObject)
					.userid_list as string[];
				return fullResponse({ errcode: 0, group_chat_list: [{ chat_id: owner[0] }] });
			},
		);
		const [output] = await execute();
		expect(output).toEqual([
			{ json: { chat_id: 'a' }, pairedItem: { item: 0 } },
			{ json: { chat_id: 'b' }, pairedItem: { item: 1 } },
		]);
	});

	it('关闭返回全部时只请求一页，带上用户填写的游标与单页数量，原样输出响应', async () => {
		const response = { errcode: 0, group_chat_list: groups(0, 2), next_cursor: 'C2' };
		const { httpRequestWithAuthentication, execute } = run('getGroupChatList', {
			...listParams,
			returnAll: false,
			cursor: 'C1',
			limit: 2,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(calls(httpRequestWithAuthentication)[0].body).toEqual({
			status_filter: 0,
			cursor: 'C1',
			limit: 2,
		});
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('分页游标参数在开启返回全部时隐藏', () => {
		for (const operation of ['getGroupChatList', 'batchGetCustomerDetail']) {
			expect(findProperty(operation, 'cursor').displayOptions?.hide).toEqual({
				returnAll: [true],
			});
			expect(findProperty(operation, 'returnAll')).toMatchObject({
				type: 'boolean',
				default: false,
			});
		}
	});
});

describe('客户联系：批量获取客户详情', () => {
	const batchParams = { userid_list: 'zhangsan,lisi', returnAll: false, cursor: '', limit: 50 };

	it('两个成员、单页 50、不开启返回全部时发起一次请求并原样输出响应', async () => {
		const response = {
			errcode: 0,
			external_contact_list: [{ external_contact: { external_userid: 'wmA' } }],
			next_cursor: 'N1',
		};
		const { httpRequestWithAuthentication, execute } = run('batchGetCustomerDetail', batchParams);
		httpRequestWithAuthentication.mockResolvedValue(fullResponse(response));
		const [output] = await execute();
		const options = calls(httpRequestWithAuthentication);
		expect(options).toHaveLength(1);
		expect(options[0]).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/externalcontact/batch/get_by_user',
		});
		expect(options[0].body).toEqual({ userid_list: ['zhangsan', 'lisi'], limit: 50 });
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('开启返回全部时按 next_cursor 翻页，逐条输出 external_contact_list', async () => {
		const { httpRequestWithAuthentication, execute } = run('batchGetCustomerDetail', {
			...batchParams,
			returnAll: true,
			limit: 100,
		});
		httpRequestWithAuthentication
			.mockResolvedValueOnce(
				fullResponse({
					errcode: 0,
					external_contact_list: [{ id: 1 }, { id: 2 }],
					next_cursor: 'N1',
				}),
			)
			.mockResolvedValueOnce(fullResponse({ errcode: 0, external_contact_list: [{ id: 3 }] }));
		const [output] = await execute();
		expect(calls(httpRequestWithAuthentication).map((o) => o.body)).toEqual([
			{ userid_list: ['zhangsan', 'lisi'], limit: 100 },
			{ userid_list: ['zhangsan', 'lisi'], limit: 100, cursor: 'N1' },
		]);
		expect(output).toEqual([1, 2, 3].map((id) => ({ json: { id }, pairedItem: { item: 0 } })));
	});

	it('填写 101 个成员 UserID 时报错说明最多 100 个，且不调用企业微信接口', async () => {
		const userids = Array.from({ length: 101 }, (_, k) => `u${k}`).join(',');
		const { httpRequestWithAuthentication, execute } = run('batchGetCustomerDetail', {
			...batchParams,
			userid_list: userids,
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toContain('100');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('成员 UserID 列表为空时报错，且不调用企业微信接口', async () => {
		const { httpRequestWithAuthentication, execute } = run('batchGetCustomerDetail', {
			...batchParams,
			userid_list: ' , ',
		});
		const error = await execute().catch((e) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('100 个成员 UserID 可以正常请求，单页数量范围为 1 到 100', async () => {
		const userids = Array.from({ length: 100 }, (_, k) => `u${k}`).join(',');
		const { httpRequestWithAuthentication, execute } = run('batchGetCustomerDetail', {
			...batchParams,
			userid_list: userids,
		});
		httpRequestWithAuthentication.mockResolvedValue(fullResponse({ errcode: 0 }));
		await execute();
		expect((calls(httpRequestWithAuthentication)[0].body as IDataObject).userid_list).toHaveLength(
			100,
		);
		expect(findProperty('batchGetCustomerDetail', 'limit').typeOptions).toMatchObject({
			minValue: 1,
			maxValue: 100,
		});
	});
});

describe('客户联系：48002 权限提示', () => {
	const permissionDenied = { errcode: 48002, errmsg: 'api forbidden' };

	it.each([
		['getFollowUserList', {}],
		['getGroupChatList', { status_filter: 0, owner_userid_list: '', returnAll: true, limit: 50 }],
		['batchGetCustomerDetail', { userid_list: 'zhangsan', returnAll: false, limit: 50 }],
	])(
		'%s 返回 48002 时报错，信息包含 48002 与客户联系 Secret、可调用应用的配置提示',
		async (operation, parameters) => {
			const { httpRequestWithAuthentication, execute } = run(operation, parameters);
			httpRequestWithAuthentication.mockResolvedValue(fullResponse(permissionDenied));
			const error = await execute().catch((e) => e);
			expect(error).toBeInstanceOf(NodeApiError);
			expect(error.message).toContain('48002');
			expect(error.description).toContain('「客户联系」Secret');
			expect(error.description).toContain('可调用应用');
		},
	);
});
