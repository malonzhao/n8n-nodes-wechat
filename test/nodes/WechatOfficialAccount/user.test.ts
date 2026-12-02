import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	findProperty,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

describe('公众号用户管理：获取关注用户列表的起始 OpenID（v1 与 v2 共用）', () => {
	it.each([1, 2])(
		'v%d 填写起始用户OpenID 时以 GET 请求，next_openid 放在 qs 中',
		async (version) => {
			const httpRequestWithAuthentication = respond({ total: 1, count: 0, next_openid: '' });
			const { ctx } = createOfficialAccountContext({
				typeVersion: version,
				parameters: { resource: 'user', operation: 'getFans', next_openid: 'oA' },
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
			const [options] = sent(httpRequestWithAuthentication);
			expect(options).toMatchObject({
				...BASE_OPTIONS,
				method: 'GET',
				url: '/cgi-bin/user/get',
				qs: { next_openid: 'oA' },
			});
		},
	);

	it('v1 留空时不剔除空值，qs 带空的 next_openid，body 为空对象', async () => {
		const httpRequestWithAuthentication = respond({ total: 1, count: 1 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'user', operation: 'getFans', next_openid: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'GET',
				url: '/cgi-bin/user/get',
				qs: { next_openid: '' },
				body: {},
			},
		]);
	});

	it('v2 留空时 qs 不带 next_openid，也不带 body', async () => {
		const httpRequestWithAuthentication = respond({ total: 1, count: 1 });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getFans', next_openid: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{ ...BASE_OPTIONS, method: 'GET', url: '/cgi-bin/user/get', qs: {} },
		]);
	});

	it('v2 起始用户OpenID 求值为 null 时照常请求，qs 中 next_openid 为 null，输出接口结果', async () => {
		const response = { total: 2, count: 2, data: { openid: ['o1', 'o2'] }, next_openid: 'o2' };
		const httpRequestWithAuthentication = respond(response);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getFans', returnAll: false, next_openid: null },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{ ...BASE_OPTIONS, method: 'GET', url: '/cgi-bin/user/get', qs: { next_openid: null } },
		]);
		expect(result).toEqual([[{ json: response, pairedItem: { item: 0 } }]]);
	});

	it('v1 起始用户OpenID 求值为 null 时照常请求，并原样输出接口返回的 JSON', async () => {
		const response = { total: 1, count: 1, data: { openid: ['o1'] }, next_openid: 'o1' };
		const httpRequestWithAuthentication = respond(response);
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'user', operation: 'getFans', next_openid: null },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'GET',
				url: '/cgi-bin/user/get',
				qs: { next_openid: null },
				body: {},
			},
		]);
		expect(result).toEqual([[{ json: response, binary: {} }]]);
	});
});

describe('公众号用户管理：标签字段的表单（v1 与 v2 共用）', () => {
	it('获取标签下用户列表的标签ID 为必填', () => {
		expect(findProperty('user', 'getTagFans', 'tagid').required).toBe(true);
	});

	it.each(['createTag', 'updateTag', 'deleteTag'])(
		'%s 的标签信息 collection 上不再有 required',
		(operation) => {
			const tag = findProperty('user', operation, 'tag');
			expect(tag.type).toBe('collection');
			expect(tag).not.toHaveProperty('required');
		},
	);
});

/** 标签ID 以 tagid 发送的操作及其接口路径与其他参数。 */
const TAGID_OPERATIONS = [
	['getTagFans', '/cgi-bin/user/tag/get', { next_openid: 'o1' }],
	['batchTagging', '/cgi-bin/tags/members/batchtagging', { openid_list: ['o1', 'o2'] }],
	['batchUntagging', '/cgi-bin/tags/members/batchuntagging', { openid_list: ['o1', 'o2'] }],
] as const;

/** 标签ID 放在 tag.id 中发送的操作及其接口路径与标签信息中的其他字段。 */
const TAG_OPERATIONS = [
	['updateTag', '/cgi-bin/tags/update', { name: '广东' }],
	['deleteTag', '/cgi-bin/tags/delete', {}],
] as const;

describe('公众号 v2 用户管理：标签ID 转为数值', () => {
	it.each(TAGID_OPERATIONS)(
		'%s 的 tagid 填写为字符串 "134" 时请求体中为数值 134',
		async (operation, url, extra) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation, tagid: '134', ...extra },
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(sent(httpRequestWithAuthentication)).toEqual([
				{ ...BASE_OPTIONS, method: 'POST', url, qs: {}, body: { tagid: 134, ...extra } },
			]);
		},
	);

	it.each(TAG_OPERATIONS)(
		'%s 的 tag.id 填写为字符串 "134" 时请求体中为数值 134，其他字段不变',
		async (operation, url, extra) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation, tag: { id: '134', ...extra } },
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(sent(httpRequestWithAuthentication)).toEqual([
				{ ...BASE_OPTIONS, method: 'POST', url, qs: {}, body: { tag: { id: 134, ...extra } } },
			]);
		},
	);

	it('数值类型的 tagid 原样以数值发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'batchTagging', tagid: 2, openid_list: ['o1'] },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).tagid).toBe(2);
	});

	it.each([...TAGID_OPERATIONS.map(([operation]) => operation)])(
		'%s 的 tagid 为 abc 时在本地报错，指出「标签ID(tagid)」必须是整数，且没有发出请求',
		async (operation) => {
			const httpRequestWithAuthentication = respond({ errcode: 0 });
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation, tagid: 'abc', openid_list: ['o1'] },
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe('「标签ID(tagid)」必须是整数：abc');
			expect(error.description).toBeTruthy();
			expect(error.context.itemIndex).toBe(0);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it.each([...TAG_OPERATIONS.map(([operation]) => operation)])(
		'%s 的 tag.id 为 1.5 时在本地报错，指出「标签ID(id)」必须是整数，且没有发出请求',
		async (operation) => {
			const httpRequestWithAuthentication = respond({ errcode: 0 });
			const { ctx } = createOfficialAccountContext({
				parameters: { resource: 'user', operation, tag: { id: '1.5' } },
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe('「标签ID(id)」必须是整数：1.5');
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);
});

describe('公众号 v1 用户管理：标签ID 按原值发送', () => {
	it('获取标签下用户列表的 tagid 仍以字符串发送，空的 next_openid 不剔除', async () => {
		const httpRequestWithAuthentication = respond({ count: 0 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'user', operation: 'getTagFans', tagid: '134', next_openid: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/user/tag/get',
				qs: {},
				body: { tagid: '134', next_openid: '' },
			},
		]);
	});

	it('编辑标签的 tag.id 仍以字符串发送；不是整数时也不在本地报错', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 40003, errmsg: 'invalid tagid' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'user', operation: 'updateTag', tag: { id: 'abc', name: '广东' } },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).tag).toEqual({
			id: 'abc',
			name: '广东',
		});
		expect(result).toEqual([[{ json: { errcode: 40003, errmsg: 'invalid tagid' }, binary: {} }]]);
	});
});

describe('公众号 v2 用户管理：逐项执行与报错', () => {
	it('批量为用户添加标签时 2 个 item 按各自的标签ID 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'batchTagging', openid_list: ['o1'] },
			itemParameters: [{ tagid: '1' }, { tagid: '2' }],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ openid_list: ['o1'], tagid: 1 },
			{ openid_list: ['o1'], tagid: 2 },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('开启出错时继续时，标签ID 不是整数的 item 输出错误，其他 item 照常请求', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'deleteTag' },
			itemParameters: [{ tag: { id: 'x1' } }, { tag: { id: '9' } }],
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ tag: { id: 9 } },
		]);
		expect(output).toHaveLength(2);
		expect(output[0].pairedItem).toEqual({ item: 0 });
		expect(output[0].json.error).toBe('「标签ID(id)」必须是整数：x1');
		expect(output[0].json.description).toBeTruthy();
		expect(output[1]).toEqual({ json: { errcode: 0, errmsg: 'ok' }, pairedItem: { item: 1 } });
	});

	it('errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 45058, errmsg: 'can not modify' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'deleteTag', tag: { id: '2' } },
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=45058，errmsg=can not modify');
	});
});

describe('公众号用户管理：获取公众号的黑名单列表的起始 OpenID', () => {
	it.each([
		['', { begin_openid: '' }],
		['oA', { begin_openid: 'oA' }],
	])('v2 起始OpenID 为 %j 时请求体为 %j，不发送空的请求体', async (beginOpenid, body) => {
		const httpRequestWithAuthentication = respond({ total: 0, count: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'user', operation: 'getBlacklist', begin_openid: beginOpenid },
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0]).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/tags/members/getblacklist',
			body,
		});
		expect(result).toEqual([[{ json: { total: 0, count: 0 }, pairedItem: { item: 0 } }]]);
	});

	it('v1 起始OpenID 留空时照旧发送空串', async () => {
		const httpRequestWithAuthentication = respond({ total: 0, count: 0 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'user', operation: 'getBlacklist', begin_openid: '' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({ begin_openid: '' });
	});
});
