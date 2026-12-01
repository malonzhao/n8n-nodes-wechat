import { IDataObject } from 'n8n-workflow';

/** 上下文令牌缓存在工作流全局静态数据中的键名。 */
export const CONTEXT_TOKEN_CACHE_KEY = 'clawbot';

/** 每个凭证最多缓存的用户数。 */
export const MAX_CACHED_USERS = 50;

/** 单个用户缓存的上下文令牌与写入时间。 */
export interface CachedContextToken {
	context_token: string;
	updatedAt: number;
}

/** 判断取值是否为可作为缓存容器的普通对象。 */
const isRecord = (value: unknown): value is IDataObject =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** 返回指定凭证的用户缓存表，不存在时按需创建。 */
const credentialEntries = (
	staticData: IDataObject,
	credentialId: string,
	create: boolean,
): IDataObject | undefined => {
	if (!isRecord(staticData[CONTEXT_TOKEN_CACHE_KEY])) {
		if (!create) return undefined;
		staticData[CONTEXT_TOKEN_CACHE_KEY] = {};
	}
	const cache = staticData[CONTEXT_TOKEN_CACHE_KEY] as IDataObject;
	if (!isRecord(cache[credentialId])) {
		if (!create) return undefined;
		cache[credentialId] = {};
	}
	return cache[credentialId] as IDataObject;
};

/** 读取缓存条目的写入时间，无法识别时视为最早。 */
const updatedAtOf = (entry: unknown): number =>
	isRecord(entry) && typeof entry.updatedAt === 'number' ? entry.updatedAt : -Infinity;

/** 按凭证与用户写入上下文令牌，覆盖旧值，超出上限时淘汰写入时间最早的用户，并重新赋值顶层键使 n8n 标记静态数据已修改。 */
export const cacheContextToken = (
	staticData: IDataObject,
	credentialId: string,
	userId: string,
	contextToken: string,
	now: number = Date.now(),
): void => {
	if (!userId || !contextToken) return;
	const entries = credentialEntries(staticData, credentialId, true) as IDataObject;
	delete entries[userId];
	entries[userId] = { context_token: contextToken, updatedAt: now };
	const cache = staticData[CONTEXT_TOKEN_CACHE_KEY];
	staticData[CONTEXT_TOKEN_CACHE_KEY] = cache;
	const users = Object.keys(entries);
	if (users.length <= MAX_CACHED_USERS) return;
	users
		.sort((a, b) => updatedAtOf(entries[a]) - updatedAtOf(entries[b]))
		.slice(0, users.length - MAX_CACHED_USERS)
		.forEach((user) => delete entries[user]);
};

/** 按凭证与用户读取缓存的上下文令牌，没有时返回 undefined。 */
export const readContextToken = (
	staticData: IDataObject,
	credentialId: string,
	userId: string,
): CachedContextToken | undefined => {
	const entry = credentialEntries(staticData, credentialId, false)?.[userId];
	if (!isRecord(entry) || typeof entry.context_token !== 'string' || !entry.context_token) {
		return undefined;
	}
	return { context_token: entry.context_token, updatedAt: updatedAtOf(entry) };
};
