import { IDataObject, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	findProperty,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';
import { description as customerServiceDescription } from '../../../nodes/WechatOfficialAccount/actions/customerService';

/** n8n-workflow 自带的 luxon 中本测试用到的 DateTime 接口。 */
interface LuxonDateTime {
	minus: (duration: IDataObject) => LuxonDateTime;
	toSeconds: () => number;
}

/** n8n 表达式中 $now 使用的 luxon DateTime。 */
const { DateTime } = require('luxon') as {
	DateTime: { fromSeconds: (seconds: number) => LuxonDateTime };
};

/** 以给定的 $now 对 `={{...}}` 形式的默认值表达式求值。 */
const evaluateDefault = (expression: unknown, now: LuxonDateTime): unknown => {
	const match = /^=\{\{([\s\S]*)\}\}$/.exec(String(expression));
	if (!match) throw new Error(`不是表达式：${String(expression)}`);
	return new Function('$now', `return (${match[1]});`)(now);
};

/** 获取聊天记录按表单默认值、以给定的 $now 求值后的参数。 */
const messageListDefaults = (now: LuxonDateTime): IDataObject => ({
	starttime: evaluateDefault(
		findProperty('customerService', 'getMessageList', 'starttime').default,
		now,
	) as number,
	endtime: evaluateDefault(
		findProperty('customerService', 'getMessageList', 'endtime').default,
		now,
	) as number,
	msgid: findProperty('customerService', 'getMessageList', 'msgid').default,
	number: findProperty('customerService', 'getMessageList', 'number').default,
});

describe('公众号客服消息：获取客户会话状态（v1 与 v2 共用）', () => {
	it('v1 以 GET 请求，openid 放在 qs 中，body 为空对象', async () => {
		const httpRequestWithAuthentication = respond({ kf_account: 'test1@test', createtime: 1 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: { resource: 'customerService', operation: 'getSession', openid: 'OPENID' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'GET',
				url: '/customservice/kfsession/getsession',
				qs: { openid: 'OPENID' },
				body: {},
			},
		]);
	});

	it('v2 以 GET 请求，openid 放在 qs 中，不带 body', async () => {
		const httpRequestWithAuthentication = respond({ kf_account: 'test1@test', createtime: 1 });
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'customerService', operation: 'getSession', openid: 'OPENID' },
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'GET',
				url: '/customservice/kfsession/getsession',
				qs: { openid: 'OPENID' },
			},
		]);
	});
});

describe('公众号客服消息：删除客服账号（v1 与 v2 共用）', () => {
	it.each([1, 2])('v%d 以 POST 请求，kf_account 放在 body 中，qs 为空对象', async (version) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: version,
			parameters: {
				resource: 'customerService',
				operation: 'deleteAccount',
				kf_account: 'test1@gh_xxx',
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/customservice/kfaccount/del',
				qs: {},
				body: { kf_account: 'test1@gh_xxx' },
			},
		]);
	});
});

describe('公众号客服消息：获取聊天记录的默认值（v1 与 v2 共用）', () => {
	it('开始时间默认为 1 小时前，结束时间默认为当前时刻，msgid 默认 1，number 上限 10000', () => {
		const starttime = findProperty('customerService', 'getMessageList', 'starttime');
		const endtime = findProperty('customerService', 'getMessageList', 'endtime');
		const msgid = findProperty('customerService', 'getMessageList', 'msgid');
		const number = findProperty('customerService', 'getMessageList', 'number');
		expect(starttime.default).toBe('={{Math.round($now.minus({ hours: 1 }).toSeconds())}}');
		expect(endtime.default).toBe('={{Math.round($now.toSeconds())}}');
		expect(msgid.default).toBe(1);
		expect(msgid.typeOptions).toEqual({ minValue: 0, maxValue: 9999999999 });
		expect(number.typeOptions).toEqual({ minValue: 0, maxValue: 10000 });
	});

	it('以 luxon 的 $now 对默认表达式求值，结束时间减开始时间等于 3600', () => {
		const now = DateTime.fromSeconds(1700003600.4);
		const { starttime, endtime } = messageListDefaults(now);
		expect(starttime).toBe(1700000000);
		expect(endtime).toBe(1700003600);
		expect((endtime as number) - (starttime as number)).toBe(3600);
	});

	it.each([1, 2])(
		'v%d 使用默认值执行时请求中 endtime - starttime === 3600，msgid 为 1',
		async (version) => {
			const httpRequestWithAuthentication = respond({ recordlist: [], number: 0, msgid: 0 });
			const { ctx } = createOfficialAccountContext({
				typeVersion: version,
				parameters: {
					resource: 'customerService',
					operation: 'getMessageList',
					...messageListDefaults(DateTime.fromSeconds(1700003600)),
				},
				httpRequestWithAuthentication,
			});

			await run(ctx);

			const [options] = sent(httpRequestWithAuthentication);
			const body = options.body as IDataObject;
			expect(options).toMatchObject({
				method: 'POST',
				url: '/customservice/msgrecord/getmsglist',
			});
			expect((body.endtime as number) - (body.starttime as number)).toBe(3600);
			expect(body.msgid).toBe(1);
		},
	);
});

describe('公众号 v2 客服消息：获取聊天记录的时间类型', () => {
	it('开始时间与结束时间填写为字符串时以数值发送', async () => {
		const httpRequestWithAuthentication = respond({ recordlist: [], number: 0, msgid: 0 });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'customerService',
				operation: 'getMessageList',
				starttime: '1700000000',
				endtime: ' 1700003600 ',
				msgid: 1,
				number: 10,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/customservice/msgrecord/getmsglist',
				qs: {},
				body: { starttime: 1700000000, endtime: 1700003600, msgid: 1, number: 10 },
			},
		]);
	});

	it('开始时间不是整数时在本地报错并指出字段，且没有发出请求', async () => {
		const httpRequestWithAuthentication = respond({ recordlist: [] });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'customerService',
				operation: 'getMessageList',
				starttime: '2023-11-15',
				endtime: '1700003600',
				msgid: 1,
				number: 10,
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('「开始时间(starttime)」必须是整数：2023-11-15');
		expect(error.context.itemIndex).toBe(0);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('公众号 v1 客服消息：获取聊天记录按原值发送', () => {
	it('开始时间与结束时间填写为字符串时仍以字符串发送', async () => {
		const httpRequestWithAuthentication = respond({ recordlist: [], number: 0, msgid: 0 });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'customerService',
				operation: 'getMessageList',
				starttime: '1700000000',
				endtime: '1700003600',
				msgid: 1,
				number: 10,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			starttime: '1700000000',
			endtime: '1700003600',
			msgid: 1,
			number: 10,
		});
	});
});

describe('公众号客服消息：发送客服消息的表单（v1 与 v2 共用）', () => {
	it('客服信息 collection 上不再有 required', () => {
		const customservice = findProperty('customerService', 'sendMessage', 'customservice');
		expect(customservice.type).toBe('collection');
		expect(customservice).not.toHaveProperty('required');
	});
});

describe('公众号 v2 客服消息：逐项执行与报错', () => {
	it('获取客户会话状态时 2 个 item 按各自的 openid 逐项请求，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ kf_account: 'a@test', createtime: 1 },
			{ kf_account: 'b@test', createtime: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: { resource: 'customerService', operation: 'getSession' },
			itemParameters: [{ openid: 'o1' }, { openid: 'o2' }],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.qs)).toEqual([
			{ openid: 'o1' },
			{ openid: 'o2' },
		]);
		expect(result).toEqual([
			[
				{ json: { kf_account: 'a@test', createtime: 1 }, pairedItem: { item: 0 } },
				{ json: { kf_account: 'b@test', createtime: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('获取聊天记录时 2 个 item 的时间分别转为数值', async () => {
		const httpRequestWithAuthentication = respond(
			{ recordlist: [], number: 0, msgid: 0 },
			{ recordlist: [], number: 0, msgid: 0 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'customerService',
				operation: 'getMessageList',
				msgid: 1,
				number: 10,
			},
			itemParameters: [
				{ starttime: '100', endtime: '200' },
				{ starttime: '300', endtime: '400' },
			],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ starttime: 100, endtime: 200, msgid: 1, number: 10 },
			{ starttime: 300, endtime: 400, msgid: 1, number: 10 },
		]);
		expect(output.map((entry) => entry.pairedItem)).toEqual([{ item: 0 }, { item: 1 }]);
	});

	it('删除客服账号时 errcode 不为 0 抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 65400, errmsg: 'api unavailable' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: 'customerService',
				operation: 'deleteAccount',
				kf_account: 'test1@gh_xxx',
			},
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe('微信公众号接口返回错误：errcode=65400，errmsg=api unavailable');
	});
});

/** 表单中 10 种消息类型都已填写的内容，另带一个没有对应参数的 mpnews。 */
const allMessageContents = (): IDataObject => ({
	text: { content: '你好' },
	image: { media_id: 'IMAGE_ID' },
	voice: { media_id: 'VOICE_ID' },
	video: { media_id: 'VIDEO_ID', thumb_media_id: 'THUMB_ID', title: '', description: '' },
	music: {
		title: '',
		description: '',
		musicurl: 'https://example.com/a.mp3',
		hqmusicurl: '',
		thumb_media_id: 'THUMB_ID',
	},
	news: {
		articles: [{ title: '外链标题', description: '', picurl: '', url: 'https://example.com' }],
	},
	mpnewsarticle: { article_id: 'ARTICLE_ID' },
	msgmenu: {
		head_content: '',
		list: { list: [{ id: '101', content: '满意' }] },
		tail_content: '',
	},
	wxcard: { card_id: 'CARD_ID' },
	miniprogrampage: {
		title: '卡片标题',
		appid: 'wxapp',
		pagepath: 'pages/index',
		thumb_media_id: 'THUMB_ID',
	},
	mpnews: { media_id: 'MPNEWS_ID' },
});

/** 发送客服消息的参数，消息内容默认取 allMessageContents。 */
const sendMessageParameters = (msgtype: string, overrides: IDataObject = {}): IDataObject => ({
	resource: 'customerService',
	operation: 'sendMessage',
	customservice: { kf_account: '' },
	touser: 'OPENID',
	msgtype,
	...allMessageContents(),
	...overrides,
});

describe('公众号 v2 客服消息：发送客服消息的内容', () => {
	it('文本消息没有填写客服账号时，请求体只有 touser、msgtype 与 text', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('text'),
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/message/custom/send',
				qs: {},
				body: { touser: 'OPENID', msgtype: 'text', text: { content: '你好' } },
			},
		]);
	});

	it.each<[string, IDataObject]>([
		['text', { content: '你好' }],
		['image', { media_id: 'IMAGE_ID' }],
		['voice', { media_id: 'VOICE_ID' }],
		['video', { media_id: 'VIDEO_ID', thumb_media_id: 'THUMB_ID' }],
		['music', { musicurl: 'https://example.com/a.mp3', thumb_media_id: 'THUMB_ID' }],
		['news', { articles: [{ title: '外链标题', url: 'https://example.com' }] }],
		['mpnewsarticle', { article_id: 'ARTICLE_ID' }],
		['msgmenu', { list: [{ id: '101', content: '满意' }] }],
		['wxcard', { card_id: 'CARD_ID' }],
		[
			'miniprogrampage',
			{ title: '卡片标题', appid: 'wxapp', pagepath: 'pages/index', thumb_media_id: 'THUMB_ID' },
		],
	])(
		'消息类型为 %s 时请求体只包含该类型的内容，不出现其他类型与 mpnews',
		async (msgtype, content) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: sendMessageParameters(msgtype),
				httpRequestWithAuthentication,
			});

			await run(ctx);

			const body = sent(httpRequestWithAuthentication)[0].body as IDataObject;
			expect(body).toEqual({ touser: 'OPENID', msgtype, [msgtype]: content });
			expect(Object.keys(body).sort()).toEqual(['msgtype', 'touser', msgtype].sort());
			expect(body).not.toHaveProperty('mpnews');
			expect(body).not.toHaveProperty('customservice');
		},
	);

	it('填写了客服账号时请求体附带 customservice', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('text', { customservice: { kf_account: 'test1@gh_xxx' } }),
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			touser: 'OPENID',
			msgtype: 'text',
			text: { content: '你好' },
			customservice: { kf_account: 'test1@gh_xxx' },
		});
	});

	it.each<[string, IDataObject]>([
		['客服信息为空对象', {}],
		['客服账号只有空白', { kf_account: '  ' }],
	])('%s时不附带 customservice', async (_, customservice) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('image', { customservice }),
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			touser: 'OPENID',
			msgtype: 'image',
			image: { media_id: 'IMAGE_ID' },
		});
	});

	it('菜单消息中所有字段都留空的菜单项不会发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('msgmenu', {
				msgmenu: {
					head_content: '请评价',
					list: {
						list: [
							{ id: '101', content: '满意' },
							{ id: '', content: '' },
						],
					},
					tail_content: '',
				},
			}),
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect((sent(httpRequestWithAuthentication)[0].body as IDataObject).msgmenu).toEqual({
			head_content: '请评价',
			list: [{ id: '101', content: '满意' }],
		});
	});
});

describe('公众号 v2 客服消息：发送客服消息的本地校验', () => {
	it.each<[string, IDataObject, string]>([
		['text', { text: { content: '' } }, '文本消息的「内容(content)」不能为空'],
		['text', { text: { content: '   ' } }, '文本消息的「内容(content)」不能为空'],
		['image', { image: { media_id: '' } }, '图片消息的「媒体文件ID(media_id)」不能为空'],
		['voice', { voice: {} }, '语音消息的「媒体文件ID(media_id)」不能为空'],
		[
			'video',
			{ video: { media_id: '', thumb_media_id: 'THUMB_ID' } },
			'视频消息的「媒体文件ID(media_id)」不能为空',
		],
		[
			'video',
			{ video: { media_id: 'VIDEO_ID', thumb_media_id: '' } },
			'视频消息的「缩略图媒体文件ID(thumb_media_id)」不能为空',
		],
		[
			'music',
			{ music: { title: '歌', musicurl: '', thumb_media_id: 'THUMB_ID' } },
			'音乐消息的「音乐链接(musicurl)」不能为空',
		],
		[
			'music',
			{ music: { musicurl: 'https://example.com/a.mp3', thumb_media_id: '' } },
			'音乐消息的「缩略图媒体文件ID(thumb_media_id)」不能为空',
		],
		[
			'news',
			{ news: { articles: [{ title: '', url: 'https://example.com' }] } },
			'图文消息(跳转到外链)的「标题(title)」不能为空',
		],
		[
			'news',
			{ news: { articles: [{ title: '外链标题', url: '' }] } },
			'图文消息(跳转到外链)的「跳转链接(url)」不能为空',
		],
		['news', { news: {} }, '图文消息(跳转到外链)的「标题(title)」不能为空'],
		[
			'mpnewsarticle',
			{ mpnewsarticle: { article_id: '' } },
			'图文消息(跳转到图文消息页面)的「文章ID(article_id)」不能为空',
		],
		['msgmenu', { msgmenu: { list: { list: [] } } }, '菜单消息的「菜单内容(list)」不能为空'],
		[
			'msgmenu',
			{
				msgmenu: {
					list: {
						list: [
							{ id: '101', content: '满意' },
							{ id: '102', content: '' },
						],
					},
				},
			},
			'菜单消息的第 2 个「菜单内容」的「菜单项文字(content)」不能为空',
		],
		[
			'msgmenu',
			{ msgmenu: { list: { list: [{ id: '', content: '满意' }] } } },
			'菜单消息的第 1 个「菜单内容」的「菜单值(id)」不能为空',
		],
		['wxcard', { wxcard: { card_id: '' } }, '卡券消息的「卡券ID(card_id)」不能为空'],
		[
			'miniprogrampage',
			{ miniprogrampage: { appid: 'wxapp', pagepath: 'pages/index', thumb_media_id: 'T' } },
			'小程序消息的「小程序卡片标题(title)」不能为空',
		],
		[
			'miniprogrampage',
			{ miniprogrampage: { title: '卡片', pagepath: 'pages/index', thumb_media_id: 'T' } },
			'小程序消息的「小程序AppID(appid)」不能为空',
		],
		[
			'miniprogrampage',
			{ miniprogrampage: { title: '卡片', appid: 'wxapp', thumb_media_id: 'T' } },
			'小程序消息的「小程序页面路径(pagepath)」不能为空',
		],
		[
			'miniprogrampage',
			{ miniprogrampage: { title: '卡片', appid: 'wxapp', pagepath: 'pages/index' } },
			'小程序消息的「封面媒体文件ID(thumb_media_id)」不能为空',
		],
	])(
		'消息类型为 %s 且 %j 时在本地报错并指出字段，且没有发出请求',
		async (msgtype, overrides, message) => {
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: sendMessageParameters(msgtype, overrides),
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeOperationError);
			expect(error.message).toBe(message);
			expect(error.context.itemIndex).toBe(0);
			expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
		},
	);

	it('表格外的字段留空时不在本地报错，交给接口判定', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('news', {
				news: { articles: [{ title: '外链标题', description: '', picurl: '', url: 'https://a' }] },
			}),
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)[0].body).toEqual({
			touser: 'OPENID',
			msgtype: 'news',
			news: { articles: [{ title: '外链标题', url: 'https://a' }] },
		});
	});
});

describe('公众号 v1 客服消息：发送客服消息按原样发送', () => {
	it('请求体仍包含 routing 中声明的全部消息类型字段，且不做本地校验', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const contents = allMessageContents();
		delete contents.mpnews;
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: 'customerService',
				operation: 'sendMessage',
				customservice: { kf_account: '' },
				touser: 'OPENID',
				msgtype: 'text',
				...contents,
				text: { content: '' },
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([
			{
				...BASE_OPTIONS,
				method: 'POST',
				url: '/cgi-bin/message/custom/send',
				qs: {},
				body: {
					...contents,
					customservice: { kf_account: '' },
					touser: 'OPENID',
					msgtype: 'text',
					text: { content: '' },
					msgmenu: {
						head_content: '',
						list: [{ id: '101', content: '满意' }],
						tail_content: '',
					},
				},
			},
		]);
	});
});

describe('公众号 v2 客服消息：发送客服消息的逐项执行与报错', () => {
	it('2 个 item 按各自的消息类型组装请求体，输出带 pairedItem', async () => {
		const httpRequestWithAuthentication = respond(
			{ errcode: 0, errmsg: 'ok', n: 1 },
			{ errcode: 0, errmsg: 'ok', n: 2 },
		);
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('text'),
			itemParameters: [
				{ touser: 'o1', msgtype: 'text' },
				{ touser: 'o2', msgtype: 'wxcard' },
			],
			items: [{ json: {} }, { json: {} }],
			httpRequestWithAuthentication,
		});

		const result = await run(ctx);

		expect(sent(httpRequestWithAuthentication).map((options) => options.body)).toEqual([
			{ touser: 'o1', msgtype: 'text', text: { content: '你好' } },
			{ touser: 'o2', msgtype: 'wxcard', wxcard: { card_id: 'CARD_ID' } },
		]);
		expect(result).toEqual([
			[
				{ json: { errcode: 0, errmsg: 'ok', n: 1 }, pairedItem: { item: 0 } },
				{ json: { errcode: 0, errmsg: 'ok', n: 2 }, pairedItem: { item: 1 } },
			],
		]);
	});

	it('开启出错时继续后，缺少必填内容的 item 输出错误，其余 item 照常发送', async () => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('miniprogrampage'),
			itemParameters: [
				{ miniprogrampage: { title: '卡片', appid: 'wxapp', thumb_media_id: 'T' } },
				{},
			],
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
			httpRequestWithAuthentication,
		});

		const [output] = await run(ctx);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(output).toEqual([
			{
				json: {
					error: '小程序消息的「小程序页面路径(pagepath)」不能为空',
					description: '请填写「小程序页面路径(pagepath)」后重试',
				},
				pairedItem: { item: 0 },
			},
			{ json: { errcode: 0, errmsg: 'ok' }, pairedItem: { item: 1 } },
		]);
	});

	it('errcode 不为 0 时抛 NodeApiError，信息含 errcode 与 errmsg', async () => {
		const httpRequestWithAuthentication = respond({
			errcode: 45015,
			errmsg: 'response out of time limit',
		});
		const { ctx } = createOfficialAccountContext({
			parameters: sendMessageParameters('text'),
			httpRequestWithAuthentication,
		});

		const error = await run(ctx).catch((e) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.message).toBe(
			'微信公众号接口返回错误：errcode=45015，errmsg=response out of time limit',
		);
	});
});

describe('公众号客服消息：界面文案', () => {
	it('获取聊天记录的起止时间说明为 Unix 时间戳（秒），间隔不超过 24 小时', () => {
		for (const name of ['starttime', 'endtime']) {
			const hint = findProperty('customerService', 'getMessageList', name).hint;
			expect(hint).toContain('Unix 时间戳（秒）');
			expect(hint).toContain('24 小时');
		}
		expect(findProperty('customerService', 'getMessageList', 'number').hint).toContain('10000');
	});

	it('统一使用卡券消息、小程序 AppID、媒体文件ID 与链接等用词', () => {
		const text = JSON.stringify(customerServiceDescription);
		for (const word of [
			'卡券信息',
			'APPID',
			'Appid',
			'媒体ID',
			'素材ID',
			'MediaId',
			'OpenId',
			'Url',
			'注意：',
			'建议：',
		]) {
			expect(text).not.toContain(word);
		}
	});

	it('14 个操作都有中文说明，且不与名称相同', () => {
		const options = (customerServiceDescription.find((p) => p.name === 'operation')?.options ??
			[]) as Array<{ name: string; description?: string }>;
		expect(options).toHaveLength(14);
		for (const option of options) {
			expect(option.description).toBeTruthy();
			expect(option.description).not.toBe(option.name);
		}
	});
});
