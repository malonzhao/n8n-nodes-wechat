const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PACKAGE_NAME = 'n8n-nodes-wechat';
const STRIPPED_FIELDS = ['devDependencies', 'peerDependencies', 'optionalDependencies'];
const NPM_INSTALL_ARGS = [
	'install',
	'--audit=false',
	'--fund=false',
	'--bin-links=false',
	'--install-strategy=shallow',
	'--ignore-scripts=true',
	'--package-lock=false',
];

/** 禁用 require(esm) 的 Node.js 参数。 */
const DISABLE_REQUIRE_ESM_FLAG = '--no-experimental-require-module';

/** 在子进程中逐个加载节点与凭证并实例化的脚本源码。 */
const LOADER_SOURCE = `
const path = require('path');
const files = JSON.parse(process.argv[1]);
const loaded = [];
const failed = [];
for (const file of files) {
	const className = path.basename(file).replace(/\\.(node|credentials)\\.js$/, '');
	try {
		const exported = require(file)[className];
		if (typeof exported !== 'function') {
			throw new Error('未导出类 ' + className);
		}
		new exported();
		loaded.push(file);
	} catch (error) {
		failed.push({ file, message: error && error.stack ? error.stack : String(error) });
	}
}
for (const file of loaded) {
	console.log('加载通过: ' + file);
}
for (const { file, message } of failed) {
	console.error('加载失败: ' + file + '\\n' + message);
}
process.exit(failed.length ? 1 : 0);
`;

/** 同步执行命令并在失败时抛出带命令上下文的错误。 */
function run(command, args, options = {}) {
	try {
		return execFileSync(command, args, { encoding: 'utf8', ...options });
	} catch (error) {
		throw new Error(`命令执行失败: ${command} ${args.join(' ')}\n${error.stderr || error.message}`);
	}
}

/** 打包当前仓库到临时目录并返回 tarball 的绝对路径。 */
function packTarball(tmpDir) {
	const output = run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', tmpDir], {
		cwd: ROOT,
	});
	const parsed = JSON.parse(output);
	const [info] = Array.isArray(parsed) ? parsed : Object.values(parsed);
	if (!info || !info.filename) {
		throw new Error(`无法从 npm pack 输出中解析 tarball 文件名:\n${output}`);
	}
	return path.join(tmpDir, path.basename(info.filename));
}

/** 按 n8n 安装社区包的流程解压 tarball、剥离非运行时依赖并安装，返回包目录。 */
function installLikeN8n(tmpDir, tarball) {
	const packageDir = path.join(tmpDir, 'nodes', 'node_modules', PACKAGE_NAME);
	fs.mkdirSync(packageDir, { recursive: true });
	run('tar', ['-xzf', tarball, '-C', packageDir, '--strip-components=1']);
	const manifestPath = path.join(packageDir, 'package.json');
	const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
	for (const field of STRIPPED_FIELDS) {
		delete manifest[field];
	}
	fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
	run('npm', NPM_INSTALL_ARGS, { cwd: packageDir, stdio: ['ignore', 'pipe', 'pipe'] });
	return { packageDir, manifest };
}

/** 创建仅含 n8n-workflow 的宿主模块目录并返回其路径。 */
function createShim(tmpDir) {
	const source = path.join(ROOT, 'node_modules', 'n8n-workflow');
	if (!fs.existsSync(source)) {
		throw new Error(`未找到 ${source}，请先执行 npm ci --ignore-scripts`);
	}
	const shimModules = path.join(tmpDir, 'shim', 'node_modules');
	fs.mkdirSync(shimModules, { recursive: true });
	fs.symlinkSync(source, path.join(shimModules, 'n8n-workflow'), 'junction');
	return shimModules;
}

/** 按允许的 Node.js 参数集合构造加载子进程的启动参数，支持时禁用 require(esm)。 */
function buildLoaderArgs(allowedFlags) {
	if (allowedFlags.has(DISABLE_REQUIRE_ESM_FLAG)) {
		return [DISABLE_REQUIRE_ESM_FLAG, '-e', LOADER_SOURCE];
	}
	console.warn(`当前 Node.js 不支持 ${DISABLE_REQUIRE_ESM_FLAG}，本次未能禁用 require(esm)`);
	return ['-e', LOADER_SOURCE];
}

/** 在隔离环境中加载 package.json 登记的全部节点与凭证，返回子进程退出码。 */
function loadEntries(tmpDir, packageDir, manifest, shimModules) {
	const entries = [...(manifest.n8n?.nodes ?? []), ...(manifest.n8n?.credentials ?? [])];
	if (!entries.length) {
		throw new Error('package.json 的 n8n.nodes 与 n8n.credentials 为空');
	}
	const files = entries.map((entry) => path.join(packageDir, entry));
	const loaderArgs = buildLoaderArgs(process.allowedNodeEnvironmentFlags);
	const result = spawnSync(process.execPath, [...loaderArgs, JSON.stringify(files)], {
		cwd: tmpDir,
		env: { ...process.env, NODE_PATH: shimModules },
		stdio: 'inherit',
	});
	if (result.error) {
		throw new Error(`启动加载子进程失败: ${result.error.message}`);
	}
	return result.status ?? 1;
}

/** 检查包目录中 package.json 登记的每个节点旁都有可解析且含 resources 对象的同名 .node.json，返回失败列表。 */
function checkNodeCodex(packageDir, manifest) {
	const failures = [];
	for (const entry of manifest.n8n?.nodes ?? []) {
		const codexFile = path.join(packageDir, `${entry}on`);
		if (!fs.existsSync(codexFile)) {
			failures.push({ entry, reason: `元数据文件 ${entry}on 不存在` });
			continue;
		}
		let codex;
		try {
			codex = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
		} catch (error) {
			failures.push({ entry, reason: `元数据文件 ${entry}on 无法解析: ${error.message}` });
			continue;
		}
		const { resources } = codex ?? {};
		if (typeof resources !== 'object' || resources === null || Array.isArray(resources)) {
			failures.push({ entry, reason: `元数据文件 ${entry}on 缺少 resources 对象` });
		}
	}
	return failures;
}

/** 校验安装后包目录中的节点元数据并输出结果，返回退出码。 */
function reportNodeCodex(packageDir, manifest) {
	const failures = checkNodeCodex(packageDir, manifest);
	for (const { entry, reason } of failures) {
		console.error(`元数据校验失败: ${entry}\n${reason}`);
	}
	if (failures.length) {
		return 1;
	}
	console.log(`元数据校验通过: ${(manifest.n8n?.nodes ?? []).length} 个节点`);
	return 0;
}

/** 模拟 n8n 安装社区包的流程并校验全部节点与凭证可以加载、节点元数据随包发布。 */
function main() {
	if (!fs.existsSync(path.join(ROOT, 'dist'))) {
		throw new Error('未找到 dist/，请先执行 npm run build');
	}
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `${PACKAGE_NAME}-verify-`));
	try {
		const tarball = packTarball(tmpDir);
		const { packageDir, manifest } = installLikeN8n(tmpDir, tarball);
		const shimModules = createShim(tmpDir);
		const loadStatus = loadEntries(tmpDir, packageDir, manifest, shimModules);
		const codexStatus = reportNodeCodex(packageDir, manifest);
		return loadStatus || codexStatus;
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

if (require.main === module) {
	try {
		process.exitCode = main();
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}

module.exports = { buildLoaderArgs, checkNodeCodex };
