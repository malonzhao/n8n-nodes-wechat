import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	findProperties,
	findProperty,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';
import * as deletePublish from '../../../nodes/WechatOfficialAccount/actions/publish/deletePublish.operation';

describe('公众号发布管理：查询发布状态的请求（v1 与 v2 共用）', () => {
	it('发布任务ID 为必填，参数类型保持 number', () => {
		expect(findProperty('publish', 'getPublish', 'publish_id')).toMatchObject({
			type: 'number',
			required: true,
		});
	});

	it.each([1, 2])(
		'v%d 以 POST 请求 /cgi-bin/freepublish/get，publish_id 放在 body 中',
		async (version) => {
			const httpRequestWithAuthentication = respond({
				publish_id: '2247483647',
				publish_status: 0,
			});
			const { ctx } = createOfficialAccountContext({
				typeVersion: version,
				parameters: { resource: 'publish', operation: 'getPublish', publish_id: 2247483647 },
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(sent(httpRequestWithAuthentication)[0]).toMatchObject({
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/freepublish/get',
				qs: {},
				body: { publish_id: expect.anything() },
			});
		},
	);
});

describe('公众号 v2 发布管理：查询发布状态的 ID 类型', () => {
	it('发布任务ID 填写为数值 2247483647 时以字符串 "2247483647" 发送', async () => {
		const httpRequestWithAuthentication = respond({ publish_id: '2247483647', publish_status: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'publish', operation: 'getPublish', publish_id: 2247483647 },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({ publish_id: '2247483647' });
	});

	it('表达式返回字符串时原样以字符串发送', async () => {
		const httpRequestWithAuthentication = respond({ publish_id: '100000001', publish_status: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'publish', operation: 'getPublish', publish_id: '100000001' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({ publish_id: '100000001' });
	});
});

describe('公众号 v1 发布管理：查询发布状态按原值发送', () => {
	it('发布任务ID 填写为数值时仍以数值发送', async () => {
		const httpRequestWithAuthentication = respond({ publish_id: '2247483647', publish_status: 0 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'publish', operation: 'getPublish', publish_id: 2247483647 },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).publish_id).toBe(
			2247483647,
		);
	});
});

describe('公众号 v2 发布管理：逐项执行与报错', () => {
	it('查询发布状态时 2 个 item 按各自的发布任务ID 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ publish_id: '1', publish_status: 0 },
			{ publish_id: '2', publish_status: 1 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'publish', operation: 'getPublish' },
			itemParameters: [{ publish_id: 1 }, { publish_id: 2 }],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ publish_id: '1' },
			{ publish_id: '2' },
		]);
		expect(result).toEqual([
			[
				{ json: { publish_id: '1', publish_status: 0 }, pairedItem: { item: 0 } },
				{ json: { publish_id: '2', publish_status: 1 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 48001, errmsg: 'api unauthorized' });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'publish', operation: 'getPublish', publish_id: 1 },
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=48001，errmsg=api unauthorized');
	});
});

/** 删除已发布文章的固定请求字段。 */
const DELETE_PUBLISH = {
	...BASE_OPTIONS,
	method: 'POST',
	url: '/cgi-bin/freepublish/delete',
	qs: {},
};

describe('公众号发布管理：删除已发布文章的表单（v1 与 v2 各自的参数）', () => {
	it('删除范围只在 v2 显示，默认「指定文章」，可选「全部文章」', () => {
		expect(findProperty('publish', 'deletePublish', 'deleteScope')).toMatchObject({
			displayName: '删除范围',
			type: 'options',
			default: 'article',
			options: [
				{ name: '指定文章', value: 'article' },
				{ name: '全部文章', value: 'all' },
			],
			displayOptions: { show: { '@version': [2] } },
		});
	});

	it('有两份同名的文章位置：v1 默认 0 且只在 v1 显示；v2 必填、默认 1、最小 1，只在「指定文章」时显示', () => {
		const [v1, v2] = findProperties('publish', 'deletePublish', 'index');
		expect(findProperties('publish', 'deletePublish', 'index')).toHaveLength(2);
		expect(v1).toMatchObject({ type: 'number', default: 0 });
		expect(v1.required).toBeUndefined();
		expect(v1.displayOptions?.show?.['@version']).toEqual([1]);
		expect(v1.displayOptions?.show).not.toHaveProperty('deleteScope');
		expect(v2).toMatchObject({
			type: 'number',
			required: true,
			default: 1,
			typeOptions: { minValue: 1 },
		});
		expect(v2.hint).toContain('第一篇为 1');
		expect(v2.displayOptions?.show?.['@version']).toEqual([2]);
		expect(v2.displayOptions?.show?.deleteScope).toEqual(['article']);
	});

	it('删除范围为「全部文章」时显示不可恢复的警告', () => {
		expect(findProperty('publish', 'deletePublish', 'deleteAllNotice')).toMatchObject({
			displayName: '将删除这次发布的全部文章，且不可恢复',
			type: 'notice',
			displayOptions: { show: { '@version': [2], deleteScope: ['all'] } },
		});
	});

	it('删除范围不是接口字段，不出现在 routing 的请求体声明中', () => {
		const body = deletePublish.option.routing?.request?.body as IDataObject;
		expect(Object.keys(body)).toEqual(['article_id', 'index']);
	});
});

describe('公众号 v2 发布管理：删除发布的范围', () => {
	it('默认删除指定文章，文章位置填 2 时请求体为 {article_id, index: 2}', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'article',
				index: 2,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{ ...DELETE_PUBLISH, body: { article_id: 'ARTICLE_ID', index: 2 } },
		]);
	});

	it('表达式返回字符串的文章位置时以数值发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'article',
				index: '3',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			article_id: 'ARTICLE_ID',
			index: 3,
		});
	});

	it('删除范围为「全部文章」时不读取被隐藏的文章位置，请求体中的 index 为 0', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'all',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{ ...DELETE_PUBLISH, body: { article_id: 'ARTICLE_ID', index: 0 } },
		]);
	});

	it('删除范围为「全部文章」时即使残留了文章位置也发送 index 为 0', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'all',
				index: 2,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			article_id: 'ARTICLE_ID',
			index: 0,
		});
	});

	it.each([0, -1, '0'])(
		'删除范围为「指定文章」且文章位置为 %p 时在本地报错，且没有发出请求',
		async (index) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: 'publish',
					operation: 'deletePublish',
					article_id: 'ARTICLE_ID',
					deleteScope: 'article',
					index,
				},
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(
				`删除范围为「指定文章」时，「文章位置(index)」必须不小于 1：${index}`,
			);
			expect(error.description).toContain('请把「删除范围」选为「全部文章」');
			expect(error.context.itemIndex).toBe(0);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it('文章位置不是整数时在本地报错并指出字段，且没有发出请求', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'article',
				index: '1.5',
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「文章位置(index)」必须是整数：1.5');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('公众号 v1 发布管理：删除已发布文章按原值发送', () => {
	it('文章位置保持默认 0 时请求体中的 index 为 0', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const [v1Index] = findProperties('publish', 'deletePublish', 'index');
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				index: v1Index.default,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{ ...DELETE_PUBLISH, body: { article_id: 'ARTICLE_ID', index: 0 } },
		]);
	});

	it('文章位置填写为字符串时仍以字符串发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				index: '2',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			article_id: 'ARTICLE_ID',
			index: '2',
		});
	});
});

describe('公众号 v2 发布管理：删除已发布文章的逐项执行与报错', () => {
	it('2 个 item 按各自的删除范围发送 index，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'publish', operation: 'deletePublish', article_id: 'ARTICLE_ID' },
			itemParameters: [
				{ deleteScope: 'article', index: 2 },
				{ deleteScope: 'all', index: 5 },
			],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ article_id: 'ARTICLE_ID', index: 2 },
			{ article_id: 'ARTICLE_ID', index: 0 },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 48001, errmsg: 'api unauthorized' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'publish',
				operation: 'deletePublish',
				article_id: 'ARTICLE_ID',
				deleteScope: 'article',
				index: 1,
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=48001，errmsg=api unauthorized');
	});
});
