import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** 节点元数据校验的单条失败。 */
interface CodexFailure {
	entry: string;
	reason: string;
}

const { buildLoaderArgs, checkNodeCodex } = require('../../scripts/verify-install') as {
	buildLoaderArgs: (allowedFlags: { has: (flag: string) => boolean }) => string[];
	checkNodeCodex: (
		packageDir: string,
		manifest: { n8n?: { nodes?: string[]; credentials?: string[] } },
	) => CodexFailure[];
};

const FLAG = '--no-experimental-require-module';

/** 假包目录中登记的六个节点入口。 */
const NODE_ENTRIES = [
	'dist/nodes/WechatOfficialAccount/WechatOfficialAccount.node.js',
	'dist/nodes/WechatOfficialAccount/WechatOfficialAccountTrigger.node.js',
	'dist/nodes/WechatWeCom/WechatWeCom.node.js',
	'dist/nodes/WechatWeCom/WechatWeComTrigger.node.js',
	'dist/nodes/WechatClawBot/WechatClawBot.node.js',
	'dist/nodes/WechatClawBot/WechatClawBotTrigger.node.js',
];

/** 假包目录中登记的凭证入口。 */
const CREDENTIAL_ENTRIES = ['dist/credentials/WechatWeComApi.credentials.js'];

/** 合法的节点元数据内容。 */
const VALID_CODEX = {
	node: 'n8n-nodes-wechat.fake',
	nodeVersion: '1.0',
	codexVersion: '1.0',
	categories: ['Communication'],
	resources: {
		primaryDocumentation: [{ url: 'https://example.com/docs/fake.md' }],
		credentialDocumentation: [{ url: 'https://example.com/docs/fake.md' }],
	},
	alias: ['微信'],
};

/** 在临时目录构造含全部节点文件与元数据的假包目录。 */
function createFakePackage(): string {
	const packageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-install-codex-'));
	for (const entry of [...NODE_ENTRIES, ...CREDENTIAL_ENTRIES]) {
		const file = path.join(packageDir, entry);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, '');
	}
	for (const entry of NODE_ENTRIES) {
		fs.writeFileSync(path.join(packageDir, `${entry}on`), JSON.stringify(VALID_CODEX));
	}
	return packageDir;
}

describe('checkNodeCodex 节点元数据校验', () => {
	const manifest = { n8n: { nodes: NODE_ENTRIES, credentials: CREDENTIAL_ENTRIES } };
	let packageDir: string;

	beforeEach(() => {
		packageDir = createFakePackage();
	});

	afterEach(() => {
		fs.rmSync(packageDir, { recursive: true, force: true });
	});

	it('六个节点的元数据齐全时通过', () => {
		expect(checkNodeCodex(packageDir, manifest)).toEqual([]);
	});

	it('某个节点缺少 .node.json 时失败并指出该节点', () => {
		const missing = NODE_ENTRIES[3];
		fs.rmSync(path.join(packageDir, `${missing}on`));

		const failures = checkNodeCodex(packageDir, manifest);

		expect(failures).toHaveLength(1);
		expect(failures[0].entry).toBe(missing);
		expect(failures[0].reason).toContain('不存在');
	});

	it('某个节点的 .node.json 没有 resources 对象时失败并指出该节点', () => {
		const broken = NODE_ENTRIES[5];
		const { resources: _resources, ...withoutResources } = VALID_CODEX;
		fs.writeFileSync(path.join(packageDir, `${broken}on`), JSON.stringify(withoutResources));

		const failures = checkNodeCodex(packageDir, manifest);

		expect(failures).toHaveLength(1);
		expect(failures[0].entry).toBe(broken);
		expect(failures[0].reason).toContain('resources');
	});

	it.each([
		['null', null],
		['数组', []],
	])('resources 为 %s 时失败', (_label, resources) => {
		const broken = NODE_ENTRIES[0];
		fs.writeFileSync(
			path.join(packageDir, `${broken}on`),
			JSON.stringify({ ...VALID_CODEX, resources }),
		);

		const failures = checkNodeCodex(packageDir, manifest);

		expect(failures).toHaveLength(1);
		expect(failures[0].entry).toBe(broken);
		expect(failures[0].reason).toContain('resources');
	});

	it('某个节点的 .node.json 不是合法 JSON 时失败并指出该节点', () => {
		const broken = NODE_ENTRIES[1];
		fs.writeFileSync(path.join(packageDir, `${broken}on`), '{ not json');

		const failures = checkNodeCodex(packageDir, manifest);

		expect(failures).toHaveLength(1);
		expect(failures[0].entry).toBe(broken);
		expect(failures[0].reason).toContain('解析');
	});

	it('不检查凭证的元数据', () => {
		expect(fs.existsSync(path.join(packageDir, `${CREDENTIAL_ENTRIES[0]}on`))).toBe(false);
		expect(checkNodeCodex(packageDir, manifest)).toEqual([]);
	});
});

describe('buildLoaderArgs 加载子进程启动参数', () => {
	let warnSpy: jest.SpyInstance;

	beforeEach(() => {
		warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	});

	afterEach(() => {
		warnSpy.mockRestore();
	});

	it('支持禁用 require(esm) 时参数位于 -e 之前且不打印提示', () => {
		const args = buildLoaderArgs(new Set(['--inspect', FLAG]));

		expect(args).toContain(FLAG);
		expect(args).toContain('-e');
		expect(args.indexOf(FLAG)).toBeLessThan(args.indexOf('-e'));
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it('不支持禁用 require(esm) 时不加参数并打印提示', () => {
		const args = buildLoaderArgs(new Set(['--inspect']));

		expect(args).not.toContain(FLAG);
		expect(args).toContain('-e');
		expect(warnSpy).toHaveBeenCalledTimes(1);
		expect(warnSpy.mock.calls[0][0]).toContain('未能禁用 require(esm)');
	});
});
