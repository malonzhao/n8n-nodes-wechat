import { IDataObject } from 'n8n-workflow';
import {
	cacheContextToken,
	MAX_CACHED_USERS,
	readContextToken,
} from '../../../nodes/WechatClawBot/ContextTokenCache';
import {
	createObservableObject,
	isDataChanged,
	resetDataChanged,
} from '../../helpers/fakeObservableObject';
import { createStaticData } from '../../helpers/fakeTriggerFunctions';

const usersOf = (staticData: IDataObject, credentialId: string) =>
	Object.keys((staticData.clawbot as IDataObject)[credentialId] as IDataObject);

describe('上下文令牌缓存', () => {
	it('按凭证与用户写入，结构为 clawbot[凭证ID][用户] = { context_token, updatedAt }', () => {
		const staticData: IDataObject = {};
		cacheContextToken(staticData, 'cred-1', 'user-a', 'ctx-1', 1000);
		expect(staticData).toEqual({
			clawbot: { 'cred-1': { 'user-a': { context_token: 'ctx-1', updatedAt: 1000 } } },
		});
		expect(readContextToken(staticData, 'cred-1', 'user-a')).toEqual({
			context_token: 'ctx-1',
			updatedAt: 1000,
		});
	});

	it('同一用户的新令牌覆盖旧令牌', () => {
		const staticData: IDataObject = {};
		cacheContextToken(staticData, 'cred-1', 'user-a', 'ctx-1', 1000);
		cacheContextToken(staticData, 'cred-1', 'user-a', 'ctx-2', 2000);
		expect(readContextToken(staticData, 'cred-1', 'user-a')).toEqual({
			context_token: 'ctx-2',
			updatedAt: 2000,
		});
		expect(usersOf(staticData, 'cred-1')).toEqual(['user-a']);
	});

	it('按凭证隔离，读取不存在的凭证或用户返回 undefined 且不创建结构', () => {
		const staticData: IDataObject = {};
		cacheContextToken(staticData, 'cred-1', 'user-a', 'ctx-1', 1000);
		expect(readContextToken(staticData, 'cred-2', 'user-a')).toBeUndefined();
		expect(readContextToken(staticData, 'cred-1', 'user-b')).toBeUndefined();
		expect(readContextToken({}, 'cred-1', 'user-a')).toBeUndefined();
		expect(Object.keys(staticData.clawbot as IDataObject)).toEqual(['cred-1']);
	});

	it('用户或令牌为空时不写入', () => {
		const staticData: IDataObject = {};
		cacheContextToken(staticData, 'cred-1', '', 'ctx-1', 1000);
		cacheContextToken(staticData, 'cred-1', 'user-a', '', 1000);
		expect(staticData).toEqual({});
	});

	it(`每个凭证超过 ${MAX_CACHED_USERS} 个用户时淘汰写入时间最早的`, () => {
		const staticData: IDataObject = {};
		for (let i = 0; i < MAX_CACHED_USERS; i++) {
			cacheContextToken(staticData, 'cred-1', `user-${i}`, `ctx-${i}`, 1000 + i);
		}
		cacheContextToken(staticData, 'cred-1', 'user-0', 'ctx-0b', 5000);
		cacheContextToken(staticData, 'cred-2', 'other', 'ctx-x', 1);
		cacheContextToken(staticData, 'cred-1', 'user-new', 'ctx-new', 6000);
		const users = usersOf(staticData, 'cred-1');
		expect(users).toHaveLength(MAX_CACHED_USERS);
		expect(users).not.toContain('user-1');
		expect(users).toContain('user-0');
		expect(users).toContain('user-new');
		expect(readContextToken(staticData, 'cred-2', 'other')?.context_token).toBe('ctx-x');
	});

	it('已有缓存结构损坏时重建', () => {
		const staticData: IDataObject = { clawbot: 'broken' };
		cacheContextToken(staticData, 'cred-1', 'user-a', 'ctx-1', 1000);
		expect(readContextToken(staticData, 'cred-1', 'user-a')?.context_token).toBe('ctx-1');
	});

	it('首次写入时把工作流静态数据标记为已修改', () => {
		const { global, root } = createStaticData();
		const rootData = root as IDataObject;
		expect(isDataChanged(rootData)).toBe(false);
		cacheContextToken(global, 'cred-1', 'user-a', 'ctx-1', 1000);
		expect(isDataChanged(rootData)).toBe(true);
	});

	it('运行中建立的缓存结构在保存后再更新某用户令牌，仍把静态数据标记为已修改', () => {
		const { global, root } = createStaticData();
		const rootData = root as IDataObject;
		cacheContextToken(global, 'cred-1', 'user-a', 'ctx-1', 1000);
		resetDataChanged(rootData);
		cacheContextToken(global, 'cred-1', 'user-a', 'ctx-2', 2000);
		expect(isDataChanged(rootData)).toBe(true);
		resetDataChanged(rootData);
		cacheContextToken(global, 'cred-1', 'user-b', 'ctx-3', 3000);
		expect(isDataChanged(rootData)).toBe(true);
		expect(readContextToken(global, 'cred-1', 'user-a')?.context_token).toBe('ctx-2');
	});

	it('加载时已有的缓存结构下更新某用户令牌，把静态数据标记为已修改', () => {
		const root = createObservableObject(
			{ global: { clawbot: { 'cred-1': { 'user-a': { context_token: 'ctx-1', updatedAt: 1 } } } } },
			undefined,
			{ ignoreEmptyOnFirstChild: true },
		);
		const global = root.global as IDataObject;
		expect(isDataChanged(root)).toBe(false);
		cacheContextToken(global, 'cred-1', 'user-a', 'ctx-2', 2000);
		expect(isDataChanged(root)).toBe(true);
		expect(readContextToken(global, 'cred-1', 'user-a')?.context_token).toBe('ctx-2');
	});
});
