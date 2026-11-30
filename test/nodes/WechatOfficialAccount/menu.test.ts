import { IDataObject, NodeApiError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

/** 表单中名为「服务」、类型保留默认点击事件并带两个二级菜单的一级菜单。 */
const serviceButton = (): IDataObject => ({
	type: 'click',
	name: '服务',
	key: 'SERVICE',
	sub_button: {
		sub_button: [
			{ type: 'view', name: '帮助中心', url: 'https://example.com/help' },
			{ type: 'click', name: '联系客服', key: 'KF' },
		],
	},
});

/** 表单中名为「官网」、类型为查看网页且没有二级菜单的一级菜单。 */
const siteButton = (): IDataObject => ({
	type: 'view',
	name: '官网',
	url: 'https://example.com',
	sub_button: { sub_button: [] },
});

/** v2 发出的一级菜单列表。 */
const sentButtons = [
	{
		name: '服务',
		sub_button: [
			{ type: 'view', name: '帮助中心', url: 'https://example.com/help' },
			{ type: 'click', name: '联系客服', key: 'KF' },
		],
	},
	{ type: 'view', name: '官网', url: 'https://example.com' },
];

/** v1 按原样发出的一级菜单列表。 */
const v1Buttons = [
	{
		type: 'click',
		name: '服务',
		key: 'SERVICE',
		sub_button: [
			{ type: 'view', name: '帮助中心', url: 'https://example.com/help' },
			{ type: 'click', name: '联系客服', key: 'KF' },
		],
	},
	{ type: 'view', name: '官网', url: 'https://example.com', sub_button: [] },
];

describe('公众号 v2 菜单管理：创建自定义菜单', () => {
	it('带二级菜单的一级菜单只发送 name 与 sub_button，没有二级菜单的一级菜单按类型发送动作字段', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'menu',
				operation: 'createCustomMenu',
				button: { button: [serviceButton(), siteButton()] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/menu/create',
				qs: {},
				body: { button: sentButtons },
			},
		]);
	});

	it('一级菜单下有二级菜单时，sub_button 依次是填写的二级菜单', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'menu',
				operation: 'createCustomMenu',
				button: { button: [serviceButton()] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		const [service] = (sent(httpRequestWithAuthentication)[0].body as IDataObject)
			.button as IDataObject[];
		expect(Object.keys(service)).toEqual(['name', 'sub_button']);
		expect((service.sub_button as IDataObject[]).map((button) => button.name)).toEqual([
			'帮助中心',
			'联系客服',
		]);
	});
});

describe('公众号 v2 菜单管理：创建个性化菜单', () => {
	it('一级菜单按同样规则处理，matchrule 原样保留', async () => {
		const httpRequestWithAuthentication = respond({ menuid: '208379533' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'menu',
				operation: 'createConditionalMenu',
				button: { button: [serviceButton(), siteButton()] },
				matchrule: { tag_id: '2', client_platform_type: '1' },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/menu/addconditional',
				qs: {},
				body: { button: sentButtons, matchrule: { tag_id: '2', client_platform_type: '1' } },
			},
		]);
	});
});

describe('公众号 v1 菜单管理：创建菜单按原样发送', () => {
	it('创建自定义菜单时带二级菜单的一级菜单仍发送 type 与 key', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'menu',
				operation: 'createCustomMenu',
				button: { button: [serviceButton(), siteButton()] },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/menu/create',
				qs: {},
				body: { button: v1Buttons },
			},
		]);
	});

	it('创建个性化菜单时一级菜单与 matchrule 都按原样发送', async () => {
		const httpRequestWithAuthentication = respond({ menuid: '208379533' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'menu',
				operation: 'createConditionalMenu',
				button: { button: [serviceButton(), siteButton()] },
				matchrule: { tag_id: '2', client_platform_type: '' },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/menu/addconditional',
				qs: {},
				body: { button: v1Buttons, matchrule: { tag_id: '2', client_platform_type: '' } },
			},
		]);
	});
});

describe('公众号 v2 菜单管理：逐项执行与报错', () => {
	it('创建自定义菜单时 2 个 item 各自处理一级菜单，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'menu', operation: 'createCustomMenu' },
			itemParameters: [
				{ button: { button: [serviceButton()] } },
				{ button: { button: [siteButton()] } },
			],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ button: [sentButtons[0]] },
			{ button: [sentButtons[1]] },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it.each(['createCustomMenu', 'createConditionalMenu'])(
		'%s 的 errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg',
		async (operation) => {
			const httpRequestWithAuthentication = respond({
				errcode: 40018,
				errmsg: 'invalid button name size',
			});
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: 'menu',
					operation,
					button: { button: [serviceButton()] },
					matchrule: { tag_id: '2' },
				},
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeApiError);
			expect(error.message).toBe(
				'微信公众号接口返回错误：errcode=40018，errmsg=invalid button name size',
			);
		},
	);
});
