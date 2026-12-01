import { IDataObject, INodeProperties, NodeApiError } from 'n8n-workflow';
import {
	createOfficialAccountContext,
	findProperties,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

/** 生成 n 条以 prefix 编号的对象记录。 */
const objects = (prefix: string, start: number, n: number) =>
	Array.from({ length: n }, (_, k) => ({ id: `${prefix}${start + k}` }));

/** 单个列表操作开启返回全部时的用例：参数、逐页响应、期望的请求位置与逐页参数、期望输出。 */
interface ReturnAllCase {
	resource: string;
	operation: string;
	parameters: IDataObject;
	responses: IDataObject[];
	method: string;
	url: string;
	target: 'qs' | 'body';
	params: IDataObject[];
	outputs: IDataObject[];
}

/** 9 个列表操作开启返回全部时的多页用例，起始参数都填了非起始值以验证被覆盖或删除。 */
const RETURN_ALL_CASES: ReturnAllCase[] = [
	{
		resource: 'user',
		operation: 'getFans',
		parameters: { next_openid: 'oX' },
		responses: [
			{ total: 3, count: 2, data: { openid: ['o1', 'o2'] }, next_openid: 'o2' },
			{ total: 3, count: 1, data: { openid: ['o3'] }, next_openid: 'o3' },
			{ total: 3, count: 0, next_openid: '' },
		],
		method: 'GET',
		url: '/cgi-bin/user/get',
		target: 'qs',
		params: [{}, { next_openid: 'o2' }, { next_openid: 'o3' }],
		outputs: [{ openid: 'o1' }, { openid: 'o2' }, { openid: 'o3' }],
	},
	{
		resource: 'user',
		operation: 'getTagFans',
		parameters: { tagid: '2', next_openid: 'oX' },
		responses: [{ count: 2, data: { openid: ['o1', 'o2'] }, next_openid: 'o2' }, { count: 0 }],
		method: 'POST',
		url: '/cgi-bin/user/tag/get',
		target: 'body',
		params: [{ tagid: 2 }, { tagid: 2, next_openid: 'o2' }],
		outputs: [{ openid: 'o1' }, { openid: 'o2' }],
	},
	{
		resource: 'user',
		operation: 'getBlacklist',
		parameters: { begin_openid: 'oX' },
		responses: [
			{ total: 3, count: 2, data: { openid: ['o1', 'oA'] }, next_openid: 'oA' },
			{ total: 3, count: 1, data: { openid: ['o3'] }, next_openid: 'o3' },
			{ total: 3, count: 0 },
		],
		method: 'POST',
		url: '/cgi-bin/tags/members/getblacklist',
		target: 'body',
		params: [{ begin_openid: '' }, { begin_openid: 'oA' }, { begin_openid: 'o3' }],
		outputs: [{ openid: 'o1' }, { openid: 'oA' }, { openid: 'o3' }],
	},
	{
		resource: 'customerService',
		operation: 'getMessageList',
		parameters: { starttime: '1700000000', endtime: '1700003600', msgid: 999, number: 2 },
		responses: [
			{ recordlist: objects('r', 1, 2), number: 2, msgid: 20165258 },
			{ recordlist: objects('r', 3, 1), number: 1, msgid: 20165300 },
		],
		method: 'POST',
		url: '/customservice/msgrecord/getmsglist',
		target: 'body',
		params: [
			{ starttime: 1700000000, endtime: 1700003600, msgid: 1, number: 2 },
			{ starttime: 1700000000, endtime: 1700003600, msgid: 20165258, number: 2 },
		],
		outputs: objects('r', 1, 3),
	},
	{
		resource: 'draft',
		operation: 'batchGetDraft',
		parameters: { offset: 5, count: 20, no_content: 1 },
		responses: [
			{ total_count: 45, item_count: 20, item: objects('d', 0, 20) },
			{ total_count: 45, item_count: 20, item: objects('d', 20, 20) },
			{ total_count: 45, item_count: 5, item: objects('d', 40, 5) },
		],
		method: 'POST',
		url: '/cgi-bin/draft/batchget',
		target: 'body',
		params: [
			{ offset: 0, count: 20, no_content: 1 },
			{ offset: 20, count: 20, no_content: 1 },
			{ offset: 40, count: 20, no_content: 1 },
		],
		outputs: objects('d', 0, 45),
	},
	{
		resource: 'publish',
		operation: 'batchGetPublish',
		parameters: { offset: 5, count: 2, no_content: 0 },
		responses: [
			{ total_count: 3, item_count: 2, item: objects('p', 0, 2) },
			{ total_count: 3, item_count: 1, item: objects('p', 2, 1) },
		],
		method: 'POST',
		url: '/cgi-bin/freepublish/batchget',
		target: 'body',
		params: [
			{ offset: 0, count: 2, no_content: 0 },
			{ offset: 2, count: 2, no_content: 0 },
		],
		outputs: objects('p', 0, 3),
	},
	{
		resource: 'material',
		operation: 'batchGetMaterial',
		parameters: { type: 'image', offset: 5, count: 2 },
		responses: [
			{ total_count: 3, item_count: 2, item: objects('m', 0, 2) },
			{ total_count: 3, item_count: 1, item: objects('m', 2, 1) },
		],
		method: 'POST',
		url: '/cgi-bin/material/batchget_material',
		target: 'body',
		params: [
			{ type: 'image', offset: 0, count: 2 },
			{ type: 'image', offset: 2, count: 2 },
		],
		outputs: objects('m', 0, 3),
	},
	{
		resource: 'comment',
		operation: 'listComment',
		parameters: { msg_data_id: '2247483817', index: 0, begin: 7, count: 2, type: 0 },
		responses: [
			{ errcode: 0, total: 3, comment: objects('c', 0, 2) },
			{ errcode: 0, total: 3, comment: objects('c', 2, 1) },
		],
		method: 'POST',
		url: '/cgi-bin/comment/list',
		target: 'body',
		params: [
			{ msg_data_id: 2247483817, index: 0, begin: 0, count: 2, type: 0 },
			{ msg_data_id: 2247483817, index: 0, begin: 2, count: 2, type: 0 },
		],
		outputs: objects('c', 0, 3),
	},
	{
		resource: 'template',
		operation: 'queryBlockTmplMsg',
		parameters: { tmpl_msg_id: 'T', largest_id: 99, limit: 2 },
		responses: [
			{ errcode: 0, msginfo: [{ id: 1 }, { id: 3 }] },
			{ errcode: 0, msginfo: { id: 5, tmpl_msg_id: 'T' } },
		],
		method: 'POST',
		url: '/wxa/sec/queryblocktmplmsg',
		target: 'body',
		params: [
			{ tmpl_msg_id: 'T', largest_id: 0, limit: 2 },
			{ tmpl_msg_id: 'T', largest_id: 3, limit: 2 },
		],
		outputs: [{ id: 1 }, { id: 3 }, { id: 5, tmpl_msg_id: 'T' }],
	},
];

describe('公众号 v2 返回全部：各列表操作自动翻页', () => {
	it.each(RETURN_ALL_CASES.map((c) => [c.operation, c] as const))(
		'%s 从首页开始逐页请求，每条记录输出为一个 item',
		async (_name, testCase) => {
			const httpRequestWithAuthentication = respond(...testCase.responses);
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: testCase.resource,
					operation: testCase.operation,
					returnAll: true,
					...testCase.parameters,
				},
				httpRequestWithAuthentication,
			});

			const [output] = await run(ctx);

			const requests = sent(httpRequestWithAuthentication);
			expect(requests).toHaveLength(testCase.params.length);
			for (const options of requests) {
				expect(options).toMatchObject({ method: testCase.method, url: testCase.url });
			}
			expect(requests.map((options) => options[testCase.target])).toEqual(testCase.params);
			if (testCase.target === 'qs') expect(requests.every((o) => o.body === undefined)).toBe(true);
			expect(output).toEqual(testCase.outputs.map((json) => ({ json, pairedItem: { item: 0 } })));
		},
	);

	it('数值游标按数值回传：首页 msgid 为数值 1、largest_id 为数值 0，下一页 msgid 为数值', async () => {
		const messages = respond(
			{ recordlist: objects('r', 1, 2), number: 2, msgid: 20165258 },
			{ recordlist: [], number: 0, msgid: 0 },
		);
		const messageContext = createOfficialAccountContext({
			parameters: {
				resource: 'customerService',
				operation: 'getMessageList',
				returnAll: true,
				starttime: '1700000000',
				endtime: '1700003600',
				msgid: 0,
				number: 2,
			},
			httpRequestWithAuthentication: messages,
		});
		await run(messageContext.ctx);
		const msgids = sent(messages).map((options) => (options.body as IDataObject).msgid);
		expect(msgids).toEqual([1, 20165258]);
		expect(msgids.map((value) => typeof value)).toEqual(['number', 'number']);

		const blocked = respond({ errcode: 0, msginfo: [] });
		const blockedContext = createOfficialAccountContext({
			parameters: {
				resource: 'template',
				operation: 'queryBlockTmplMsg',
				returnAll: true,
				tmpl_msg_id: 'T',
				largest_id: 7,
				limit: 10,
			},
			httpRequestWithAuthentication: blocked,
		});
		await run(blockedContext.ctx);
		expect((sent(blocked)[0].body as IDataObject).largest_id).toBe(0);
	});

	it('拦截的模板消息返回单个 msginfo 对象且不足一页时输出 1 个 item 并结束', async () => {
		const msginfo = { id: 2, tmpl_msg_id: 'T' };
		const httpRequestWithAuthentication = respond({ errcode: 0, msginfo });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'template',
				operation: 'queryBlockTmplMsg',
				returnAll: true,
				tmpl_msg_id: 'T',
				largest_id: 0,
				limit: 10,
			},
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(output).toEqual([{ json: msginfo, pairedItem: { item: 0 } }]);
	});
});

describe('公众号 v2 返回全部：空列表', () => {
	it('获取关注用户列表只返回 {"total":2,"count":0,"next_openid":""} 时输出 0 个 item', async () => {
		const httpRequestWithAuthentication = respond({ total: 2, count: 0, next_openid: '' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getFans', returnAll: true, next_openid: '' },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(result).toEqual([[]]);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
	});

	it('空黑名单返回 {"total":0,"count":0} 时输出 0 个 item', async () => {
		const httpRequestWithAuthentication = respond({ total: 0, count: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'user',
				operation: 'getBlacklist',
				returnAll: true,
				begin_openid: '',
			},
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(result).toEqual([[]]);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(httpRequestWithAuthentication.mock.calls[0][1].body).toEqual({ begin_openid: '' });
	});
});

describe('公众号 v2 返回全部：多个输入 item', () => {
	it('两个标签分别翻页，每条输出关联到对应的输入 item', async () => {
		const httpRequestWithAuthentication = respond(
			{ count: 2, data: { openid: ['a1', 'a2'] }, next_openid: 'a2' },
			{ count: 0 },
			{ count: 1, data: { openid: ['b1'] }, next_openid: 'b1' },
			{ count: 0 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getTagFans', returnAll: true, next_openid: '' },
			itemParameters: [{ tagid: '1' }, { tagid: '2' }],
			items: [{ json: { n: 1 } }, { json: { n: 2 } }],
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ tagid: 1 },
			{ tagid: 1, next_openid: 'a2' },
			{ tagid: 2 },
			{ tagid: 2, next_openid: 'b1' },
		]);
		expect(output).toEqual([
			{ json: { openid: 'a1' }, pairedItem: { item: 0 } },
			{ json: { openid: 'a2' }, pairedItem: { item: 0 } },
			{ json: { openid: 'b1' }, pairedItem: { item: 1 } },
		]);
	});
});

describe('公众号 v2 返回全部：关闭时只请求一页', () => {
	it('获取永久素材列表按填写的偏移量与数量只请求一次，原样输出响应', async () => {
		const response = { total_count: 45, item_count: 10, item: objects('m', 20, 10) };
		const httpRequestWithAuthentication = respond(response);
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'material',
				operation: 'batchGetMaterial',
				returnAll: false,
				type: 'image',
				offset: 20,
				count: 10,
			},
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			type: 'image',
			offset: 20,
			count: 10,
		});
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});

	it('获取关注用户列表不开启时以 qs 携带填写的 next_openid，原样输出响应', async () => {
		const response = { total: 3, count: 1, data: { openid: ['o3'] }, next_openid: 'o3' };
		const httpRequestWithAuthentication = respond(response);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getFans', next_openid: 'o2' },
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(sent(httpRequestWithAuthentication)[0]).toMatchObject({
			method: 'GET',
			url: '/cgi-bin/user/get',
			qs: { next_openid: 'o2' },
		});
		expect(sent(httpRequestWithAuthentication)[0].body).toBeUndefined();
		expect(output).toEqual([{ json: response, pairedItem: { item: 0 } }]);
	});
});

describe('公众号 v2 返回全部：中途报错', () => {
	/** 两个输入 item 获取草稿列表，第 1 个 item 的第 2 页返回 errcode。 */
	const draftItems = {
		parameters: {
			resource: 'draft',
			operation: 'batchGetDraft',
			returnAll: true,
			offset: 0,
			count: 2,
			no_content: 1,
		},
		items: [{ json: {} }, { json: {} }],
	};

	/** 第 1 个 item 第 2 页失败、第 2 个 item 一页取完的响应序列。 */
	const draftResponses = () =>
		respond(
			{ total_count: 4, item_count: 2, item: objects('d', 0, 2) },
			{ errcode: 45009, errmsg: 'reach max api daily quota limit' },
			{ total_count: 1, item_count: 1, item: objects('e', 0, 1) },
		);

	it('翻到第 2 页时 errcode 不为 0 抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = draftResponses();
		const { ctx } = createOfficialAccountContext({ ...draftItems, httpRequestWithAuthentication });

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'微信公众号接口返回错误：errcode=45009，errmsg=reach max api daily quota limit',
		);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
	});

	it('出错时继续时该输入 item 输出一个错误结果，其他输入 item 照常翻页', async () => {
		const httpRequestWithAuthentication = draftResponses();
		const { ctx } = createOfficialAccountContext({
			...draftItems,
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(output).toHaveLength(2);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toBe(
			'微信公众号接口返回错误：errcode=45009，errmsg=reach max api daily quota limit',
		);
		expect(output[0].json.description).toContain('超过频率限制');
		expect(output[1]).toEqual({ json: { id: 'e0' }, pairedItem: { item: 1 } });
	});
});

/** 第 2 页 access_token 失效时的用例：分页方式、参数、逐页响应（第 2 项为失效响应）、期望的逐页参数与输出。 */
interface TokenReplayCase {
	kind: string;
	resource: string;
	operation: string;
	parameters: IDataObject;
	responses: IDataObject[];
	target: 'qs' | 'body';
	params: IDataObject[];
	outputs: IDataObject[];
}

/** cursor、offset、maxId 三种分页各一个操作，第 2 页返回 42001 后重放成功并继续翻到第 3 页。 */
const TOKEN_REPLAY_CASES: TokenReplayCase[] = [
	{
		kind: 'cursor',
		resource: 'user',
		operation: 'getFans',
		parameters: { next_openid: '' },
		responses: [
			{ total: 3, count: 2, data: { openid: ['o1', 'o2'] }, next_openid: 'o2' },
			{ errcode: 42001, errmsg: 'access_token expired' },
			{ total: 3, count: 1, data: { openid: ['o3'] }, next_openid: 'o3' },
			{ total: 3, count: 0, next_openid: '' },
		],
		target: 'qs',
		params: [{}, { next_openid: 'o2' }, { next_openid: 'o2' }, { next_openid: 'o3' }],
		outputs: [{ openid: 'o1' }, { openid: 'o2' }, { openid: 'o3' }],
	},
	{
		kind: 'offset',
		resource: 'draft',
		operation: 'batchGetDraft',
		parameters: { offset: 0, count: 2, no_content: 1 },
		responses: [
			{ total_count: 5, item_count: 2, item: objects('d', 0, 2) },
			{ errcode: 42001, errmsg: 'access_token expired' },
			{ total_count: 5, item_count: 2, item: objects('d', 2, 2) },
			{ total_count: 5, item_count: 1, item: objects('d', 4, 1) },
		],
		target: 'body',
		params: [
			{ offset: 0, count: 2, no_content: 1 },
			{ offset: 2, count: 2, no_content: 1 },
			{ offset: 2, count: 2, no_content: 1 },
			{ offset: 4, count: 2, no_content: 1 },
		],
		outputs: objects('d', 0, 5),
	},
	{
		kind: 'maxId',
		resource: 'template',
		operation: 'queryBlockTmplMsg',
		parameters: { tmpl_msg_id: 'T', largest_id: 0, limit: 2 },
		responses: [
			{ errcode: 0, msginfo: [{ id: 1 }, { id: 3 }] },
			{ errcode: 42001, errmsg: 'access_token expired' },
			{ errcode: 0, msginfo: [{ id: 5 }, { id: 7 }] },
			{ errcode: 0, msginfo: [{ id: 9 }] },
		],
		target: 'body',
		params: [
			{ tmpl_msg_id: 'T', largest_id: 0, limit: 2 },
			{ tmpl_msg_id: 'T', largest_id: 3, limit: 2 },
			{ tmpl_msg_id: 'T', largest_id: 3, limit: 2 },
			{ tmpl_msg_id: 'T', largest_id: 7, limit: 2 },
		],
		outputs: [{ id: 1 }, { id: 3 }, { id: 5 }, { id: 7 }, { id: 9 }],
	},
];

describe('公众号 v2 返回全部：翻页中途 access_token 失效', () => {
	it.each(TOKEN_REPLAY_CASES.map((c) => [c.kind, c.operation, c] as const))(
		'%s 分页（%s）第 2 页返回 42001 时刷新 token 并重放当前页，继续翻完',
		async (_kind, _operation, testCase) => {
			const httpRequestWithAuthentication = respond(...testCase.responses);
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: testCase.resource,
					operation: testCase.operation,
					returnAll: true,
					...testCase.parameters,
				},
				httpRequestWithAuthentication,
			});

			const [output] = await run(ctx);

			const calls = httpRequestWithAuthentication.mock.calls;
			expect(calls).toHaveLength(4);
			const requests = sent(httpRequestWithAuthentication);
			expect(requests.map((options) => options[testCase.target])).toEqual(testCase.params);
			const { method, url } = requests[0];
			for (const options of requests) expect(options).toMatchObject({ method, url });
			expect(calls[2][0]).toBe('wechatOfficialAccountApi');
			expect(calls[2][2].credentialsDecrypted).toMatchObject({
				type: 'wechatOfficialAccountApi',
				data: { sessionToken: '', appid: 'wx1', secret: 's1' },
			});
			expect([calls[0][2], calls[1][2], calls[3][2]]).toEqual([undefined, undefined, undefined]);
			expect(output).toEqual(testCase.outputs.map((json) => ({ json, pairedItem: { item: 0 } })));
		},
	);
});

/** 9 个列表操作的资源、被隐藏的起始参数与每页数量参数。 */
const LIST_OPERATIONS = [
	['user', 'getFans', 'next_openid', undefined],
	['user', 'getTagFans', 'next_openid', undefined],
	['user', 'getBlacklist', 'begin_openid', undefined],
	['customerService', 'getMessageList', 'msgid', 'number'],
	['draft', 'batchGetDraft', 'offset', 'count'],
	['publish', 'batchGetPublish', 'offset', 'count'],
	['material', 'batchGetMaterial', 'offset', 'count'],
	['comment', 'listComment', 'begin', 'count'],
	['template', 'queryBlockTmplMsg', 'largest_id', 'limit'],
] as const;

/** 按 show 与 hide 条件判断参数在给定取值下是否显示，未出现在取值中的条件参数视为 undefined。 */
const isVisible = (property: INodeProperties, values: IDataObject) => {
	const { show = {}, hide = {} } = property.displayOptions ?? {};
	const shown = Object.entries(show).every(([key, allowed]) =>
		(allowed as unknown[]).includes(values[key]),
	);
	const hidden = Object.entries(hide).some(([key, blocked]) =>
		(blocked as unknown[]).includes(values[key]),
	);
	return shown && !hidden;
};

describe('公众号返回全部：表单', () => {
	it.each(LIST_OPERATIONS)(
		'%s.%s 的返回全部只在 v2 显示，默认关闭，description 为 lint 规定的英文',
		(resource, operation) => {
			const [returnAll, ...rest] = findProperties(resource, operation, 'returnAll');
			expect(rest).toHaveLength(0);
			expect(returnAll).toMatchObject({
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
			});
			expect(returnAll.displayOptions?.show?.['@version']).toEqual([2]);
			expect(returnAll.hint).toBeTruthy();
			expect(isVisible(returnAll, { '@version': 1, resource, operation })).toBe(false);
			expect(isVisible(returnAll, { '@version': 2, resource, operation })).toBe(true);
		},
	);

	it.each(LIST_OPERATIONS)(
		'%s.%s 的起始参数 %s 在 v2 开启时隐藏，v1 与关闭时显示；每页数量参数始终显示',
		(resource, operation, startParam, sizeParam) => {
			const [start] = findProperties(resource, operation, startParam);
			expect(start.displayOptions?.hide).toEqual({ returnAll: [true] });
			expect(start.displayOptions?.show).toMatchObject({
				resource: [resource],
				operation: [operation],
			});
			const base = { resource, operation };
			expect(isVisible(start, { ...base, '@version': 1 })).toBe(true);
			expect(isVisible(start, { ...base, '@version': 2, returnAll: false })).toBe(true);
			expect(isVisible(start, { ...base, '@version': 2, returnAll: true })).toBe(false);
			if (sizeParam === undefined) return;
			const [size] = findProperties(resource, operation, sizeParam);
			expect(size.displayOptions?.hide).toBeUndefined();
			expect(isVisible(size, { ...base, '@version': 2, returnAll: true })).toBe(true);
		},
	);

	it('获取关注用户列表的提示说明每页 1 万条且关注用户多时会输出同等数量的 item', () => {
		const [returnAll] = findProperties('user', 'getFans', 'returnAll');
		expect(returnAll.hint).toContain('1 万');
		expect(returnAll.hint).toContain('同等数量的 item');
	});
});
