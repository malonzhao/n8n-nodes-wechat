import { ICredentialDataDecryptedObject, JsonObject, NodeApiError } from 'n8n-workflow';
import {
	buildProxyOptions,
	createProxyProperties,
	isProxyEnabled,
	PROXY_HINT,
	REWRITTEN_ERROR_CODES,
	TOKEN_ERROR_PREFIX,
	toTokenRequestError,
} from '../../utils/CredentialProxy';

/** 启用代理并填写指定代理地址的凭证数据。 */
const enabled = (
	proxyUrl: string | undefined,
	extra: ICredentialDataDecryptedObject = {},
): ICredentialDataDecryptedObject =>
	({ proxyEnabled: true, proxyUrl, ...extra }) as ICredentialDataDecryptedObject;

describe('凭证代理：字段定义', () => {
	const properties = createProxyProperties('平台的白名单');
	const byName = Object.fromEntries(properties.map((p) => [p.name, p]));

	it('依次返回启用代理、代理地址、代理用户名、代理密码四个字段', () => {
		expect(properties.map((p) => [p.displayName, p.name, p.type, p.default])).toEqual([
			['启用代理', 'proxyEnabled', 'boolean', false],
			['代理地址', 'proxyUrl', 'string', ''],
			['代理用户名', 'proxyUsername', 'string', ''],
			['代理密码', 'proxyPassword', 'string', ''],
		]);
	});

	it('启用代理默认关闭且始终显示，另外三个字段只在开关打开时显示', () => {
		expect(byName.proxyEnabled.displayOptions).toBeUndefined();
		for (const name of ['proxyUrl', 'proxyUsername', 'proxyPassword']) {
			expect(byName[name].displayOptions).toEqual({ show: { proxyEnabled: [true] } });
		}
	});

	it('代理地址必填并给出示例，代理密码为密码框，其余字段可留空', () => {
		expect(byName.proxyUrl.required).toBe(true);
		expect(byName.proxyUrl.placeholder).toBe('http://203.0.113.10:3128');
		expect(byName.proxyPassword.typeOptions?.password).toBe(true);
		expect(byName.proxyUsername.required).toBeFalsy();
		expect(byName.proxyPassword.required).toBeFalsy();
		expect(byName.proxyEnabled.required).toBeFalsy();
	});

	it('启用代理的 hint 带上调用方传入的白名单位置，并写明关闭并保存后不保留', () => {
		expect(byName.proxyEnabled.description).toBe(
			'Whether to send requests made with this credential through an HTTP or HTTPS proxy',
		);
		expect(byName.proxyEnabled.hint).toBe(
			'开启后，使用该凭证的请求都经代理发出，需把代理服务器的出口 IP 加入平台的白名单；关闭开关并保存后，已填写的代理信息不会保留',
		);
	});

	it('说明写在 hint 中，句末不加句号', () => {
		for (const property of properties) {
			expect(property.hint).toBeTruthy();
			expect(property.hint).not.toMatch(/[。.]$/);
		}
		for (const name of ['proxyUrl', 'proxyUsername', 'proxyPassword']) {
			expect(byName[name].description).toBeUndefined();
		}
	});

	it('每次调用返回新的字段数组', () => {
		expect(createProxyProperties('甲')).not.toBe(createProxyProperties('甲'));
	});
});

describe('凭证代理：是否启用', () => {
	it.each([
		[{ proxyEnabled: true }, true],
		[{ proxyEnabled: false }, false],
		[{}, false],
		[{ proxyEnabled: 'true' }, false],
	])('%j 判为 %s', (credentials, expected) => {
		expect(isProxyEnabled(credentials)).toBe(expected);
	});
});

describe('凭证代理：构造 proxy 选项', () => {
	const filled = {
		proxyUrl: 'http://203.0.113.10:3128',
		proxyUsername: 'user',
		proxyPassword: 'pass',
	};

	it.each([
		['开关关闭', { ...filled, proxyEnabled: false }],
		['开关缺失', filled],
	])('%s时返回 undefined，即使另外三个字段有值', (_name, credentials) => {
		expect(buildProxyOptions(credentials)).toBeUndefined();
	});

	it('http 代理地址得到主机、端口与 protocol 为 http', () => {
		expect(buildProxyOptions(enabled('http://203.0.113.10:3128'))).toEqual({
			host: '203.0.113.10',
			port: 3128,
			protocol: 'http',
		});
	});

	it('https 代理省略端口时得到 443 且 protocol 为 https', () => {
		expect(buildProxyOptions(enabled('https://proxy.example.com'))).toEqual({
			host: 'proxy.example.com',
			port: 443,
			protocol: 'https',
		});
	});

	it('http 代理省略端口时得到 80', () => {
		expect(buildProxyOptions(enabled('http://proxy.example.com'))).toEqual({
			host: 'proxy.example.com',
			port: 80,
			protocol: 'http',
		});
	});

	it.each([
		['首尾空白', '  http://203.0.113.10:3128 \n'],
		['末尾单独的 /', 'http://203.0.113.10:3128/'],
		['首尾空白与末尾的 /', ' http://203.0.113.10:3128/\t'],
		['协议大写', 'HTTP://203.0.113.10:3128'],
	])('忽略%s', (_name, proxyUrl) => {
		expect(buildProxyOptions(enabled(proxyUrl))).toEqual({
			host: '203.0.113.10',
			port: 3128,
			protocol: 'http',
		});
	});

	it('填写代理用户名时带 auth，代理密码按字符串传入', () => {
		expect(
			buildProxyOptions(
				enabled('https://proxy.example.com:8443', {
					proxyUsername: 'user@corp',
					proxyPassword: 'p@ss:w/rd',
				}),
			),
		).toEqual({
			host: 'proxy.example.com',
			port: 8443,
			protocol: 'https',
			auth: { username: 'user@corp', password: 'p@ss:w/rd' },
		});
	});

	it('只填代理用户名时密码为空字符串', () => {
		expect(buildProxyOptions(enabled('http://203.0.113.10:3128', { proxyUsername: 'u' }))).toEqual(
			expect.objectContaining({ auth: { username: 'u', password: '' } }),
		);
	});

	it('代理用户名为空时不带 auth，即使填写了代理密码', () => {
		const proxy = buildProxyOptions(
			enabled('http://203.0.113.10:3128', { proxyUsername: '', proxyPassword: 'pass' }),
		);
		expect(proxy).not.toHaveProperty('auth');
	});

	it.each([
		[
			'地址为空',
			'',
			'启用代理后「代理地址」必填：请填写代理服务器地址，如 http://203.0.113.10:3128，或关闭「启用代理」',
		],
		[
			'地址只有空白',
			'   ',
			'启用代理后「代理地址」必填：请填写代理服务器地址，如 http://203.0.113.10:3128，或关闭「启用代理」',
		],
		[
			'地址缺失',
			undefined,
			'启用代理后「代理地址」必填：请填写代理服务器地址，如 http://203.0.113.10:3128，或关闭「启用代理」',
		],
		[
			'socks5 协议',
			'socks5://203.0.113.10:1080',
			'「代理地址」只支持 http:// 或 https:// 开头的地址，不支持 socks5:// 代理',
		],
		[
			'没有协议',
			'203.0.113.10:3128',
			'「代理地址」格式不正确：请按「协议://主机:端口」填写，如 http://203.0.113.10:3128',
		],
		[
			'无法解析',
			'http://',
			'「代理地址」格式不正确：请按「协议://主机:端口」填写，如 http://203.0.113.10:3128',
		],
		[
			'端口非法',
			'http://203.0.113.10:99999',
			'「代理地址」格式不正确：请按「协议://主机:端口」填写，如 http://203.0.113.10:3128',
		],
		[
			'带用户名密码',
			'http://user:pass@203.0.113.10:3128',
			'「代理地址」中不能包含用户名或密码：请分别填写到「代理用户名」与「代理密码」',
		],
		[
			'只带用户名',
			'http://user@203.0.113.10:3128',
			'「代理地址」中不能包含用户名或密码：请分别填写到「代理用户名」与「代理密码」',
		],
		[
			'带路径',
			'https://relay.example.com/wecom',
			'「代理地址」只能包含协议、主机与端口：请去掉路径、查询参数与片段',
		],
		[
			'带查询参数',
			'http://203.0.113.10:3128?a=1',
			'「代理地址」只能包含协议、主机与端口：请去掉路径、查询参数与片段',
		],
		[
			'带片段',
			'http://203.0.113.10:3128#top',
			'「代理地址」只能包含协议、主机与端口：请去掉路径、查询参数与片段',
		],
	])('%s时抛错，错误信息含界面显示名与改法', (_name, proxyUrl, message) => {
		let error: unknown;
		try {
			buildProxyOptions(enabled(proxyUrl));
		} catch (e) {
			error = e;
		}
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toBe(message);
		expect((error as Error).message).toContain('「代理地址」');
		expect((error as Error).message).not.toMatch(/[。.]$/);
		expect(error).not.toHaveProperty('description');
	});

	it('错误信息不回显地址中的用户名与密码', () => {
		expect(() => buildProxyOptions(enabled('http://alice:secret@203.0.113.10:3128'))).toThrow(
			expect.objectContaining({ message: expect.not.stringMatching(/alice|secret/) }),
		);
	});
});

describe('凭证代理：换取 access_token 失败的错误', () => {
	it('提示与前缀的文案', () => {
		expect(PROXY_HINT).toBe(
			'凭证已启用代理：请确认代理服务器可以访问，并核对凭证的「代理地址」、「代理用户名」与「代理密码」',
		);
		expect(TOKEN_ERROR_PREFIX).toBe('获取 access_token 失败');
	});

	const N8N_COMMON_ERROR_CODES = [
		'ECONNREFUSED',
		'ECONNRESET',
		'ENOTFOUND',
		'ETIMEDOUT',
		'ERRADDRINUSE',
		'EADDRNOTAVAIL',
		'ECONNABORTED',
		'EHOSTUNREACH',
		'EAI_AGAIN',
		'ENOENT',
		'EISDIR',
		'ENOTDIR',
		'EACCES',
		'EEXIST',
		'EPERM',
		'GETADDRINFO',
	];
	const proxyCredentials = enabled('http://127.0.0.1:3128');
	const node = {
		id: 'node-id',
		name: 'Wechat WeCom',
		type: 'n8n-nodes-wechat.wechatWeCom',
		typeVersion: 1,
		position: [0, 0] as [number, number],
		parameters: {},
	};
	const networkMessage = (reason: string, address = '127.0.0.1:3128') =>
		`获取 access_token 失败：经代理服务器 ${address} 请求失败（${reason}）；${PROXY_HINT}`;

	/** 转换错误并断言 message 不含会被 n8n 改写的错误码、经 NodeApiError 包装后 message 与 description 不变。 */
	const convert = (original: unknown, credentials = proxyCredentials) => {
		const error = toTokenRequestError(original, credentials) as Error & { description?: string };
		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBe(original);
		const upper = error.message.toUpperCase();
		for (const code of N8N_COMMON_ERROR_CODES) expect(upper).not.toContain(code);
		const wrapped = new NodeApiError(node, error as unknown as JsonObject);
		expect(wrapped.message).toBe(error.message);
		expect(wrapped.description).toBe(error.description);
		return error;
	};

	it('会被改写的错误码清单与 n8n 的 COMMON_ERRORS 键一致', () => {
		expect(REWRITTEN_ERROR_CODES).toEqual(N8N_COMMON_ERROR_CODES);
	});

	it.each([
		['ECONNREFUSED', '连接被拒绝'],
		['ECONNRESET', '连接被重置'],
		['ENOTFOUND', '无法解析主机名'],
		['EAI_AGAIN', '域名解析暂时失败'],
		['ETIMEDOUT', '连接超时'],
		['ECONNABORTED', '连接中止'],
		['EHOSTUNREACH', '主机不可达'],
		['EADDRNOTAVAIL', '地址不可用'],
		['ENETUNREACH', '网络不可达'],
		['EPROTO', '协议错误'],
		['EPIPE', '连接已断开'],
	])('code 为 %s 时写成经代理服务器请求失败（%s），原始信息放进 description', (code, reason) => {
		const original = Object.assign(new Error('request failed'), { code });
		const error = convert(original);
		expect(error.message).toBe(networkMessage(reason));
		expect(error.description).toBe('request failed');
	});

	it.each([
		['ECONNREFUSED', '连接被拒绝'],
		['ECONNRESET', '连接被重置'],
		['ENOTFOUND', '无法解析主机名'],
		['EAI_AGAIN', '域名解析暂时失败'],
		['ETIMEDOUT', '连接超时'],
		['ECONNABORTED', '连接中止'],
		['EHOSTUNREACH', '主机不可达'],
		['EADDRNOTAVAIL', '地址不可用'],
		['ENETUNREACH', '网络不可达'],
		['EPROTO', '协议错误'],
		['EPIPE', '连接已断开'],
	])('message 中含整词 %s 时写成经代理服务器请求失败（%s），不区分大小写', (code, reason) => {
		const text = `connect ${code.toLowerCase()} 127.0.0.1:3128`;
		const error = convert(new Error(text));
		expect(error.message).toBe(networkMessage(reason));
		expect(error.description).toBe(text);
	});

	it('getaddrinfo ENOTFOUND 写成无法解析主机名', () => {
		const error = convert(
			new Error('getaddrinfo ENOTFOUND proxy.example.com'),
			enabled('http://proxy.example.com:8080'),
		);
		expect(error.message).toBe(networkMessage('无法解析主机名', 'proxy.example.com:8080'));
		expect(error.description).toBe('getaddrinfo ENOTFOUND proxy.example.com');
	});

	it('https 代理省略端口时地址写成 443', () => {
		const original = Object.assign(new Error('x'), { code: 'ETIMEDOUT' });
		const error = convert(original, enabled('https://proxy.example.com'));
		expect(error.message).toBe(networkMessage('连接超时', 'proxy.example.com:443'));
	});

	it('code 不在对照表中时按 message 查找原因', () => {
		const original = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3128'), {
			code: 'ERR_UNKNOWN',
		});
		expect(convert(original).message).toBe(networkMessage('连接被拒绝'));
	});

	it.each([
		[
			'code 为 EPERM',
			Object.assign(new Error('operation failed'), { code: 'EPERM' }),
			'operation failed',
		],
		['message 含 EPERM', new Error('connect EPERM 127.0.0.1:3128'), 'connect EPERM 127.0.0.1:3128'],
		['message 只含 getaddrinfo', new Error('getaddrinfo failed'), 'getaddrinfo failed'],
	])('命中改写清单但不在对照表中（%s）时原因写成网络错误', (_name, original, description) => {
		const error = convert(original);
		expect(error.message).toBe(networkMessage('网络错误'));
		expect(error.description).toBe(description);
	});

	it('Request failed with status code 407 等其他错误保留原文，原始信息同时放进 description', () => {
		const error = convert(new Error('Request failed with status code 407'));
		expect(error.message).toBe(
			`获取 access_token 失败：Request failed with status code 407；${PROXY_HINT}`,
		);
		expect(error.description).toBe('Request failed with status code 407');
	});

	it('原错误不是 Error 时按字符串处理', () => {
		const error = convert('socket hang up');
		expect(error.message).toBe(`获取 access_token 失败：socket hang up；${PROXY_HINT}`);
		expect(error.description).toBe('socket hang up');
	});

	it.each([
		['EPROTO', 'REPROTOCOL handshake failed'],
		['EPIPE', 'write EPIPES failed'],
		['ENETUNREACH', 'connect XENETUNREACH 127.0.0.1:3128'],
	])('message 中 %s 只作为子串出现、不是整词时不识别，保留原文', (_code, text) => {
		const error = convert(new Error(text));
		expect(error.message).toBe(`获取 access_token 失败：${text}；${PROXY_HINT}`);
		expect(error.description).toBe(text);
	});

	it('code 为 ECONNABORTED 且 message 含 timeout 时原因写成请求超时', () => {
		const original = Object.assign(new Error('timeout of 300000ms exceeded'), {
			code: 'ECONNABORTED',
		});
		const error = convert(original);
		expect(error.message).toBe(networkMessage('请求超时'));
		expect(error.description).toBe('timeout of 300000ms exceeded');
	});

	it('message 中含整词 ECONNABORTED 且含 timeout 时原因写成请求超时，不区分大小写', () => {
		const text = 'econnaborted: Timeout of 300000ms exceeded';
		const error = convert(new Error(text));
		expect(error.message).toBe(networkMessage('请求超时'));
		expect(error.description).toBe(text);
	});

	it('code 为 ECONNABORTED 但 message 不含 timeout 时原因仍为连接中止', () => {
		const original = Object.assign(new Error('socket aborted'), { code: 'ECONNABORTED' });
		expect(convert(original).message).toBe(networkMessage('连接中止'));
	});

	it('代理主机名本身含会被改写的错误码时省略主机与端口', () => {
		const original = Object.assign(new Error('x'), { code: 'ECONNREFUSED' });
		const error = convert(original, enabled('http://eperm.example.com:3128'));
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（连接被拒绝）；${PROXY_HINT}`,
		);
	});

	it('代理 remoteaccess.example.com 不可达时 message 不含会被改写的错误码，经 NodeApiError 包装后不变', () => {
		const text = 'getaddrinfo ENOTFOUND remoteaccess.example.com';
		const original = Object.assign(new Error(text), { code: 'ENOTFOUND' });
		const error = convert(original, enabled('http://remoteaccess.example.com:3128'));
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（无法解析主机名）；${PROXY_HINT}`,
		);
		expect(error.description).toBe(text);
	});

	it.each([
		[
			'证书与主机名不匹配',
			Object.assign(
				new Error(
					"Hostname/IP does not match certificate's altnames: Host: remoteaccess.example.com. is not in the cert's altnames: DNS:proxy.example.com",
				),
				{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' },
			),
			"Hostname/IP does not match certificate's altnames: Host: <代理主机>. is not in the cert's altnames: DNS:proxy.example.com",
		],
		[
			'Domain not allowed，主机名大小写不同',
			new Error(
				'Domain not allowed: This credential is restricted from accessing RemoteAccess.Example.com:3128. Only the following domains are allowed: api.weixin.qq.com',
			),
			'Domain not allowed: This credential is restricted from accessing <代理主机>:3128. Only the following domains are allowed: api.weixin.qq.com',
		],
	])(
		'代理主机名含会被改写的错误码时，其他错误（%s）把原文中的主机名替换为占位符后保留',
		(_name, original, visible) => {
			const error = convert(original, enabled('https://remoteaccess.example.com:3128'));
			expect(error.message).toBe(`获取 access_token 失败：${visible}；${PROXY_HINT}`);
			expect(error.description).toBe((original as Error).message);
		},
	);

	it('代理主机名替换为占位符后仍含会被改写的错误码时原因写成网络错误', () => {
		const text = 'remoteaccess.example.com rejected: EACCES';
		const error = convert(new Error(text), enabled('http://remoteaccess.example.com:3128'));
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（网络错误）；${PROXY_HINT}`,
		);
		expect(error.description).toBe(text);
	});

	it('代理主机名恰好是对照表错误码时，按替换后的原文识别原因', () => {
		const text = 'getaddrinfo ENOTFOUND econnreset.example.com';
		const error = convert(new Error(text), enabled('http://econnreset.example.com:3128'));
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（无法解析主机名）；${PROXY_HINT}`,
		);
	});

	it('代理主机名不含会被改写的错误码时，其他错误原文中的主机名保持不变', () => {
		const text =
			'Domain not allowed: This credential is restricted from accessing proxy.example.com:3128. Only the following domains are allowed: api.weixin.qq.com';
		const error = convert(new Error(text), enabled('http://proxy.example.com:3128'));
		expect(error.message).toBe(`获取 access_token 失败：${text}；${PROXY_HINT}`);
	});

	it.each([
		[
			'https://epipe.example.com:3128',
			Object.assign(
				new Error(
					"Hostname/IP does not match certificate's altnames: Host: epipe.example.com. is not in the cert's altnames: DNS:proxy.example.com",
				),
				{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' },
			),
		],
		[
			'http://eproto-gw.example.com:3128',
			new Error(
				'Domain not allowed: This credential is restricted from accessing eproto-gw.example.com:3128. Only the following domains are allowed: api.weixin.qq.com',
			),
		],
	])('代理主机名（%s）含对照表中的词时不当成错误码，保留原文', (url, original) => {
		const error = convert(original, enabled(url));
		expect(error.message).toBe(`获取 access_token 失败：${original.message}；${PROXY_HINT}`);
	});

	it('原文中其他名称仍含会被改写的错误码字样时原因写成网络错误', () => {
		const text =
			"Hostname/IP does not match certificate's altnames: Host: remoteaccess.example.com. is not in the cert's altnames: DNS:remoteaccess-gw.example.com";
		const error = convert(
			Object.assign(new Error(text), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' }),
			enabled('https://remoteaccess.example.com:3128'),
		);
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（网络错误）；${PROXY_HINT}`,
		);
		expect(error.description).toBe(text);
	});

	it('代理主机名含正则特殊字符时按字面替换，不抛错', () => {
		const credentials = enabled('http://eacces(.example.com:3128');
		const notFound = convert(new Error('getaddrinfo ENOTFOUND eacces(.example.com'), credentials);
		expect(notFound.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（无法解析主机名）；${PROXY_HINT}`,
		);
		const denied = convert(
			new Error(
				'Domain not allowed: This credential is restricted from accessing eacces(.example.com:3128',
			),
			credentials,
		);
		expect(denied.message).toBe(
			`获取 access_token 失败：Domain not allowed: This credential is restricted from accessing <代理主机>:3128；${PROXY_HINT}`,
		);
	});

	it('代理主机名只作为其他词的一部分出现时不替换，不影响识别错误码', () => {
		const error = convert(
			new Error('connect ECONNREFUSED 127.0.0.1:3128'),
			enabled('http://conn:3128'),
		);
		expect(error.message).toBe(networkMessage('连接被拒绝', 'conn:3128'));
	});

	it('泛域名备用名中的代理主机名同样替换，保留证书不匹配的原因', () => {
		const error = convert(
			Object.assign(
				new Error(
					"Hostname/IP does not match certificate's altnames: Host: remoteaccess.example.com. is not in the cert's altnames: DNS:*.remoteaccess.example.com",
				),
				{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' },
			),
			enabled('https://remoteaccess.example.com:3128'),
		);
		expect(error.message).toBe(
			`获取 access_token 失败：Hostname/IP does not match certificate's altnames: Host: <代理主机>. is not in the cert's altnames: DNS:*.<代理主机>；${PROXY_HINT}`,
		);
	});

	it('代理主机名是更长域名的前缀时不替换该域名', () => {
		const error = convert(
			Object.assign(
				new Error(
					"Hostname/IP does not match certificate's altnames: Host: remoteaccess.example. is not in the cert's altnames: DNS:remoteaccess.example.com",
				),
				{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' },
			),
			enabled('https://remoteaccess.example:3128'),
		);
		expect(error.message).toBe(
			`获取 access_token 失败：经代理服务器请求失败（网络错误）；${PROXY_HINT}`,
		);
	});

	it.each([[{ proxyEnabled: false }], [{}]])('未启用代理（%j）时原样返回原错误', (credentials) => {
		const original = new Error('connect ECONNREFUSED');
		expect(toTokenRequestError(original, credentials)).toBe(original);
	});
});
