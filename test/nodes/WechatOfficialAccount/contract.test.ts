import { IDataObject, INodeExecutionData, NodeApiError } from 'n8n-workflow';
import {
	BASE_OPTIONS,
	createOfficialAccountContext,
	respond,
	run,
	sent,
} from '../../helpers/officialAccount';

/** 一次请求期望的 method、url、qs 与 body，body 为 undefined 表示请求不带 body。 */
interface ExpectedRequest {
	method: 'GET' | 'POST';
	url: string;
	qs: IDataObject;
	body?: IDataObject;
}

/** 契约表中的一行：一个操作的示例参数与期望请求，可选参数留空时的参数与期望请求只在有可选参数时给出。 */
interface ContractCase extends ExpectedRequest {
	resource: string;
	operation: string;
	parameters: IDataObject;
	emptyOptional?: { parameters: IDataObject; qs: IDataObject; body?: IDataObject };
}

/** 只声明 routing、走共用执行器的公众号操作的请求契约，期望值对照微信官方接口文档。 */
const CONTRACTS: ContractCase[] = [
	{
		resource: 'customerService',
		operation: 'bindAccount',
		parameters: { kf_account: 'test1@test', invite_wx: 'test_kfwx' },
		method: 'POST',
		url: '/customservice/kfaccount/inviteworker',
		qs: {},
		body: { kf_account: 'test1@test', invite_wx: 'test_kfwx' },
	},
	{
		resource: 'customerService',
		operation: 'closeSession',
		parameters: { kf_account: 'test1@test', openid: 'oA' },
		method: 'POST',
		url: '/customservice/kfsession/close',
		qs: {},
		body: { kf_account: 'test1@test', openid: 'oA' },
	},
	{
		resource: 'customerService',
		operation: 'createAccount',
		parameters: { kf_account: 'test1@test', nickname: '客服1' },
		method: 'POST',
		url: '/customservice/kfaccount/add',
		qs: {},
		body: { kf_account: 'test1@test', nickname: '客服1' },
	},
	{
		resource: 'customerService',
		operation: 'createSession',
		parameters: { kf_account: 'test1@test', openid: 'oA' },
		method: 'POST',
		url: '/customservice/kfsession/create',
		qs: {},
		body: { kf_account: 'test1@test', openid: 'oA' },
	},
	{
		resource: 'customerService',
		operation: 'getAccounts',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/customservice/getkflist',
		qs: {},
	},
	{
		resource: 'customerService',
		operation: 'getOnlineAccounts',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/customservice/getonlinekflist',
		qs: {},
	},
	{
		resource: 'customerService',
		operation: 'getSessionList',
		parameters: { kf_account: 'test1@test' },
		method: 'GET',
		url: '/customservice/kfsession/getsessionlist',
		qs: { kf_account: 'test1@test' },
	},
	{
		resource: 'customerService',
		operation: 'getWaitingList',
		parameters: {},
		method: 'GET',
		url: '/customservice/kfsession/getwaitcase',
		qs: {},
	},
	{
		resource: 'customerService',
		operation: 'setSessionTyping',
		parameters: { touser: 'oA', command: 'CancelTyping' },
		method: 'POST',
		url: '/cgi-bin/message/custom/typing',
		qs: {},
		body: { touser: 'oA', command: 'CancelTyping' },
	},
	{
		resource: 'customerService',
		operation: 'updateAccount',
		parameters: { kf_account: 'test1@test', nickname: '客服2' },
		method: 'POST',
		url: '/customservice/kfaccount/update',
		qs: {},
		body: { kf_account: 'test1@test', nickname: '客服2' },
	},
	{
		resource: 'draft',
		operation: 'countDraft',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/draft/count',
		qs: {},
	},
	{
		resource: 'draft',
		operation: 'getDraft',
		parameters: { media_id: 'MEDIA_ID' },
		method: 'POST',
		url: '/cgi-bin/draft/get',
		qs: {},
		body: { media_id: 'MEDIA_ID' },
	},
	{
		resource: 'draft',
		operation: 'switchDraft',
		parameters: { checkonly: 1 },
		method: 'POST',
		url: '/cgi-bin/draft/switch',
		qs: { checkonly: 1 },
		emptyOptional: { parameters: { checkonly: '' }, qs: {} },
	},
	{
		resource: 'material',
		operation: 'getMaterialCount',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/material/get_materialcount',
		qs: {},
	},
	{
		resource: 'menu',
		operation: 'deleteConditionalMenu',
		parameters: { menuid: '208379533' },
		method: 'POST',
		url: '/cgi-bin/menu/delconditional',
		qs: {},
		body: { menuid: '208379533' },
	},
	{
		resource: 'menu',
		operation: 'deleteCustomMenu',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/menu/delete',
		qs: {},
	},
	{
		resource: 'menu',
		operation: 'getCustomMenu',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/menu/get',
		qs: {},
	},
	{
		resource: 'menu',
		operation: 'getCustomMenuInfo',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/get_current_selfmenu_info',
		qs: {},
	},
	{
		resource: 'menu',
		operation: 'tryMatchMenu',
		parameters: { user_id: 'weixin' },
		method: 'POST',
		url: '/cgi-bin/menu/trymatch',
		qs: {},
		body: { user_id: 'weixin' },
	},
	{
		resource: 'publish',
		operation: 'draftPublish',
		parameters: { media_id: 'MEDIA_ID' },
		method: 'POST',
		url: '/cgi-bin/freepublish/submit',
		qs: {},
		body: { media_id: 'MEDIA_ID' },
	},
	{
		resource: 'publish',
		operation: 'getPublishArticle',
		parameters: { article_id: 'ARTICLE_ID' },
		method: 'POST',
		url: '/cgi-bin/freepublish/getarticle',
		qs: {},
		body: { article_id: 'ARTICLE_ID' },
	},
	{
		resource: 'template',
		operation: 'createTemplate',
		parameters: { template_id_short: '47123', keyword_name_list: ['时间', '地点', '金额'] },
		method: 'POST',
		url: '/cgi-bin/template/api_add_template',
		qs: {},
		body: { template_id_short: '47123', keyword_name_list: ['时间', '地点', '金额'] },
	},
	{
		resource: 'template',
		operation: 'deleteTemplate',
		parameters: { template_id: 'Dyvp3-Ff0cnail' },
		method: 'POST',
		url: '/cgi-bin/template/del_private_template',
		qs: {},
		body: { template_id: 'Dyvp3-Ff0cnail' },
	},
	{
		resource: 'template',
		operation: 'getAllTemplates',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/template/get_all_private_template',
		qs: {},
	},
	{
		resource: 'template',
		operation: 'getIndustry',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/template/get_industry',
		qs: {},
	},
	{
		resource: 'template',
		operation: 'setIndustry',
		parameters: { industry_id1: '1', industry_id2: '4' },
		method: 'POST',
		url: '/cgi-bin/template/api_set_industry',
		qs: {},
		body: { industry_id1: '1', industry_id2: '4' },
	},
	{
		resource: 'user',
		operation: 'batchBlacklist',
		parameters: { openid_list: ['o1', 'o2'] },
		method: 'POST',
		url: '/cgi-bin/tags/members/batchblacklist',
		qs: {},
		body: { openid_list: ['o1', 'o2'] },
	},
	{
		resource: 'user',
		operation: 'batchUnblacklist',
		parameters: { openid_list: ['o1', 'o2'] },
		method: 'POST',
		url: '/cgi-bin/tags/members/batchunblacklist',
		qs: {},
		body: { openid_list: ['o1', 'o2'] },
	},
	{
		resource: 'user',
		operation: 'getTagIdList',
		parameters: { openid: 'oA' },
		method: 'POST',
		url: '/cgi-bin/tags/getidlist',
		qs: {},
		body: { openid: 'oA' },
	},
	{
		resource: 'user',
		operation: 'getTags',
		parameters: {},
		method: 'GET',
		url: '/cgi-bin/tags/get',
		qs: {},
	},
	{
		resource: 'user',
		operation: 'updateRemark',
		parameters: { openid: 'oA', remark: 'pangzi' },
		method: 'POST',
		url: '/cgi-bin/user/info/updateremark',
		qs: {},
		body: { openid: 'oA', remark: 'pangzi' },
	},
];

/** 有可选参数的操作。 */
const OPTIONAL_CONTRACTS = CONTRACTS.filter((contract) => contract.emptyOptional);

/** 返回合并 BASE_OPTIONS 后的完整期望请求选项，body 为 undefined 时不带 body 键。 */
const expectedOptions = ({ method, url, qs, body }: ExpectedRequest) => ({
	...BASE_OPTIONS,
	method,
	url,
	qs,
	...(body !== undefined && { body }),
});

/** 返回指定数量的空输入 item。 */
const inputItems = (count: number): INodeExecutionData[] =>
	Array.from({ length: count }, () => ({ json: {} }));

describe('公众号 v2 契约：只声明 routing 的操作按官方接口构造请求', () => {
	it.each(CONTRACTS)('$resource / $operation 以 $method $url 发出完整请求', async (contract) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			parameters: {
				resource: contract.resource,
				operation: contract.operation,
				...contract.parameters,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		expect(sent(httpRequestWithAuthentication)).toEqual([expectedOptions(contract)]);
	});

	it.each(OPTIONAL_CONTRACTS)(
		'$resource / $operation 的可选参数留空时不出现在请求中',
		async (contract) => {
			const { parameters, qs, body } = contract.emptyOptional!;
			const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: contract.resource,
					operation: contract.operation,
					...contract.parameters,
					...parameters,
				},
				httpRequestWithAuthentication,
			});

			await run(ctx);

			expect(sent(httpRequestWithAuthentication)).toEqual([
				expectedOptions({ method: contract.method, url: contract.url, qs, body }),
			]);
		},
	);
});

describe('公众号 v2 契约：errcode 不为 0 时抛 NodeApiError', () => {
	it.each(CONTRACTS)(
		'$resource / $operation 第 2 个 item 返回 errcode 40003 时抛错，信息含 errcode 与 errmsg，itemIndex 为 1',
		async (contract) => {
			const httpRequestWithAuthentication = respond(
				{ errcode: 0, errmsg: 'ok' },
				{ errcode: 40003, errmsg: 'invalid openid' },
			);
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: contract.resource,
					operation: contract.operation,
					...contract.parameters,
				},
				items: inputItems(2),
				httpRequestWithAuthentication,
			});

			const error = await run(ctx).catch((e) => e);

			expect(error).toBeInstanceOf(NodeApiError);
			expect(error.message).toContain('errcode=40003');
			expect(error.message).toContain('errmsg=invalid openid');
			expect(error.context.itemIndex).toBe(1);
			expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		},
	);
});

describe('公众号 v2 契约：多个 item 逐项执行', () => {
	it.each(CONTRACTS)(
		'$resource / $operation 两个输入 item 时发出两次请求，输出两个 item 并带 pairedItem',
		async (contract) => {
			const first = { errcode: 0, errmsg: 'ok', seq: 1 };
			const second = { errcode: 0, errmsg: 'ok', seq: 2 };
			const httpRequestWithAuthentication = respond(first, second);
			const { ctx } = createOfficialAccountContext({
				parameters: {
					resource: contract.resource,
					operation: contract.operation,
					...contract.parameters,
				},
				items: inputItems(2),
				httpRequestWithAuthentication,
			});

			const result = await run(ctx);

			expect(sent(httpRequestWithAuthentication)).toEqual([
				expectedOptions(contract),
				expectedOptions(contract),
			]);
			expect(result).toEqual([
				[
					{ json: first, pairedItem: { item: 0 } },
					{ json: second, pairedItem: { item: 1 } },
				],
			]);
		},
	);
});

describe('公众号 v1 契约：请求的 method 与 url 与 v2 一致', () => {
	it.each(CONTRACTS)('$resource / $operation 的 v1 请求为 $method $url', async (contract) => {
		const httpRequestWithAuthentication = respond({ errcode: 0, errmsg: 'ok' });
		const { ctx } = createOfficialAccountContext({
			typeVersion: 1,
			parameters: {
				resource: contract.resource,
				operation: contract.operation,
				...contract.parameters,
			},
			httpRequestWithAuthentication,
		});

		await run(ctx);

		const requests = sent(httpRequestWithAuthentication);
		expect(requests).toHaveLength(1);
		expect({ method: requests[0].method, url: requests[0].url }).toEqual({
			method: contract.method,
			url: contract.url,
		});
	});
});
