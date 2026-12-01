import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	findProperty,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';
import { toInteger } from '../../../nodes/WechatOfficialAccount/GenericFunctions';
import { description as commentDescription } from '../../../nodes/WechatOfficialAccount/actions/comment';

/** 留言管理 8 个操作的接口路径、是否带留言ID 与表单中的其他参数。 */
const COMMENT_OPERATIONS = [
	['openArticleComment', '/cgi-bin/comment/open', undefined, {}],
	['closeComment', '/cgi-bin/comment/close', undefined, {}],
	['electComment', '/cgi-bin/comment/markelect', '留言ID', {}],
	['unelectComment', '/cgi-bin/comment/unmarkelect', '留言ID', {}],
	['deleteComment', '/cgi-bin/comment/delete', '留言ID', {}],
	['replyComment', '/cgi-bin/comment/reply/add', '留言ID', { content: '谢谢' }],
	['deleteReplyComment', '/cgi-bin/comment/reply/delete', '留言ID', {}],
] as const;

describe('公众号留言管理：留言列表的获取数目（v1 与 v2 共用）', () => {
	it('获取数目默认 49，取值范围 1 到 49，hint 说明取值范围与 50 会被拒绝', () => {
		const count = findProperty('comment', 'listComment', 'count');
		expect(count.default).toBe(49);
		expect(count.typeOptions).toEqual({ minValue: 1, maxValue: 49 });
		expect(count.hint).toContain('1 到 49');
		expect(count.hint).toContain('50');
	});

	it.each([1, 2])('v%d 使用默认获取数目时请求中的 count 为 49', async (version) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, total: 0, comment: [] });
		const { ctx } = createOfficialAccountContext({
			typeVersion: version,
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				msg_data_id: '2247483817',
				index: 0,
				begin: 0,
				count: findProperty('comment', 'listComment', 'count').default,
				type: 0,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0]).toMatchObject({
			method: 'POST',
			url: '/cgi-bin/comment/list',
			body: { count: 49 },
		});
	});
});

describe('公众号 v2 留言管理：数值字段转为数值', () => {
	it('标记留言精选时消息数据ID "2247483647" 与留言ID "1" 以数值发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'electComment',
				msg_data_id: '2247483647',
				index: 0,
				user_comment_id: '1',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/comment/markelect',
				qs: {},
				body: { msg_data_id: 2247483647, index: 0, user_comment_id: 1 },
			},
		]);
	});

	it.each(COMMENT_OPERATIONS)(
		'%s 的 msg_data_id、index 与 user_comment_id 都以数值发送，其他字段不变',
		async (operation, url, commentLabel, extra) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const commentId = commentLabel ? { user_comment_id: ' 12 ' } : {};
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: 'comment',
					operation,
					msg_data_id: '2247483647',
					index: '1',
					...commentId,
					...extra,
				},
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(sent(httpRequestWithAuthentication)).toEqual([
				{
					...BASE_OPTIONS,
					method: 'POST',
					url,
					qs: {},
					body: {
						msg_data_id: 2247483647,
						index: 1,
						...(commentLabel ? { user_comment_id: 12 } : {}),
						...extra,
					},
				},
			]);
		},
	);

	it('获取文章留言列表时 msg_data_id、index、begin、count 都以数值发送，type 不变', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, total: 0, comment: [] });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				msg_data_id: '2247483647',
				index: '0',
				begin: '10',
				count: '20',
				type: 1,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			msg_data_id: 2247483647,
			index: 0,
			begin: 10,
			count: 20,
			type: 1,
		});
	});

	it.each(
		COMMENT_OPERATIONS.filter(([, , label]) => label).map(
			([operation, , label]) => [operation, label as string] as const,
		),
	)('%s 的留言ID 为 abc 时在本地报错并指出字段，且没有发出请求', async (operation, label) => {
		const httpRequestWithAuthentication = respond({ errcode: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation,
				msg_data_id: '2247483647',
				index: 0,
				user_comment_id: 'abc',
				content: '谢谢',
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(`「${label}(user_comment_id)」必须是整数：abc`);
		expect(error.description).toBeTruthy();
		expect(error.context.itemIndex).toBe(0);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it.each([
		['msg_data_id', '1.5', '「消息数据ID(msg_data_id)」必须是整数：1.5'],
		['index', 1.5, '「图文索引(index)」必须是整数：1.5'],
		['begin', '1e3', '「起始位置(begin)」必须是整数：1e3'],
		['count', '十', '「获取数目(count)」必须是整数：十'],
	])('获取文章留言列表的 %s 为 %s 时在本地报错，且没有发出请求', async (field, value, message) => {
		const httpRequestWithAuthentication = respond({ errcode: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				msg_data_id: '2247483647',
				index: 0,
				begin: 0,
				count: 49,
				type: 0,
				[field]: value,
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe(message);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('开启返回全部时被隐藏的起始位置不在参数中，照常从 0 开始翻页且其余字段为数值', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, total: 1, comment: [{ id: 1 }] });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				returnAll: true,
				msg_data_id: '2247483647',
				index: 0,
				count: '49',
				type: 0,
			},
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ msg_data_id: 2247483647, index: 0, count: 49, type: 0, begin: 0 },
		]);
		expect(output).toEqual([{ json: { id: 1 }, pairedItem: { item: 0 } }]);
	});
});

describe('公众号 v1 留言管理：数值字段按原值发送', () => {
	it('标记留言精选时 msg_data_id 与 user_comment_id 仍以字符串发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'comment',
				operation: 'electComment',
				msg_data_id: '2247483647',
				index: 0,
				user_comment_id: '1',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/comment/markelect',
				qs: {},
				body: { msg_data_id: '2247483647', index: 0, user_comment_id: '1' },
			},
		]);
	});

	it('留言ID 不是整数时也不在本地报错，原样发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'comment',
				operation: 'deleteComment',
				msg_data_id: '2247483647',
				index: 0,
				user_comment_id: 'abc',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).user_comment_id).toBe(
			'abc',
		);
	});
});

describe('公众号 v2 留言管理：逐项执行与报错', () => {
	it('2 个 item 按各自的留言ID 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'unelectComment',
				msg_data_id: '2247483647',
				index: 0,
			},
			itemParameters: [{ user_comment_id: '1' }, { user_comment_id: '2' }],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ msg_data_id: 2247483647, index: 0, user_comment_id: 1 },
			{ msg_data_id: 2247483647, index: 0, user_comment_id: 2 },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('开启出错时继续时，第 2 个 item 的 ID 不是整数时输出错误，第 1、3 个 item 照常请求', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 3 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'comment', operation: 'closeComment', index: 0 },
			itemParameters: [{ msg_data_id: '1' }, { msg_data_id: 'bad' }, { msg_data_id: '3' }],
			items: [{ json: {} }, { json: {} }, { json: {} }],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(output.map((entry) => entry.pairedItem)).toEqual([
			{ item: 0 },
			{ item: 1 },
			{ item: 2 },
		]);
		expect(output[1].json.error).toBe('「消息数据ID(msg_data_id)」必须是整数：bad');
		expect(output[2].json).toEqual({ errcode: 0, errmsg: 'ok', n: 3 });
	});

	it('errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 88010, errmsg: 'count invalid' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'comment',
				operation: 'listComment',
				msg_data_id: '2247483647',
				index: 0,
				begin: 0,
				count: 49,
				type: 0,
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=88010，errmsg=count invalid');
	});
});

describe('公众号共用的 toInteger', () => {
	const { ctx } = createOfficialAccountContext();

	it.each([
		[undefined, undefined],
		['', undefined],
		[0, 0],
		['-1', -1],
		[' 2247483647 ', 2247483647],
		[134, 134],
	])('%p 转换为 %p', (value, expected) => {
		expect(toInteger(ctx, value, '标签ID(tagid)', 0)).toBe(expected);
	});

	it.each([['abc'], ['1.5'], [1.5], ['   '], ['9007199254740993'], [true], [{}]])(
		'%p 抛 NodeOperationError，带字段名与 itemIndex',
		(value) => {
			const error = (() => {
				try {
					toInteger(ctx, value, '留言ID(user_comment_id)', 3);
				} catch (e) {
					return e;
				}
			})();
			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(`「留言ID(user_comment_id)」必须是整数：${String(value)}`);
			expect(error.context.itemIndex).toBe(3);
			expect(error.description).toBeTruthy();
		},
	);
});

describe('公众号留言管理：界面文案', () => {
	it('8 个操作的名称与 action 相同，都使用「留言」', () => {
		const options = (commentDescription.find((p) => p.name === 'operation')?.options ??
			[]) as Array<{ name: string; action?: string; value: string }>;
		expect(options.map((o) => o.name)).toEqual([
			'打开文章留言',
			'获取文章留言列表',
			'关闭文章留言',
			'标记留言精选',
			'取消留言精选',
			'删除留言',
			'回复留言',
			'删除留言回复',
		]);
		for (const option of options) expect(option.action).toBe(option.name);
	});

	it('资源下的全部文案都不出现「评论」', () => {
		expect(JSON.stringify(commentDescription)).not.toContain('评论');
	});

	it('留言类型的选项为全部留言、普通留言、精选留言，取值不变', () => {
		const type = findProperty('comment', 'listComment', 'type');
		expect(type.displayName).toBe('留言类型(type)');
		expect(type.options).toEqual([
			expect.objectContaining({ name: '全部留言', value: 0 }),
			expect.objectContaining({ name: '普通留言', value: 1 }),
			expect.objectContaining({ name: '精选留言', value: 2 }),
		]);
	});
});
