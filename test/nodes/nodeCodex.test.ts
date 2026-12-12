import * as fs from 'fs';
import * as path from 'path';
import { INodeType } from 'n8n-workflow';
import packageJson from '../../package.json';

/** 仓库根目录。 */
const ROOT = path.resolve(__dirname, '../..');

/** 节点元数据中文档链接的地址前缀。 */
const DOCS_URL_PREFIX = `${packageJson.homepage}/blob/main/docs/`;

/** 各平台目录对应的文档文件与搜索别名，即 node-discovery spec 的别名表。 */
const PLATFORMS: Record<string, { docFile: string; alias: string[] }> = {
	WechatOfficialAccount: { docFile: 'official-account.md', alias: ['微信', '公众号', 'weixin'] },
	WechatWeCom: { docFile: 'wecom.md', alias: ['微信', '企业微信', 'wecom', 'weixin', 'wechat'] },
	WechatClawBot: { docFile: 'clawbot.md', alias: ['微信', 'weixin'] },
};

/** 节点元数据文件的结构。 */
interface NodeCodex {
	node: string;
	nodeVersion: string;
	codexVersion: string;
	categories: string[];
	resources: {
		primaryDocumentation: Array<{ url: string }>;
		credentialDocumentation: Array<{ url: string }>;
	};
	alias: string[];
}

/** 从 package.json 登记的节点入口推出的源码信息。 */
const NODES = packageJson.n8n.nodes.map((entry) => {
	const match = /^dist\/nodes\/([^/]+)\/([^/]+)\.node\.js$/.exec(entry);
	if (!match) {
		throw new Error(`无法解析 package.json 中的节点入口: ${entry}`);
	}
	const [, platform, className] = match;
	return {
		entry,
		platform,
		className,
		sourceFile: path.join(ROOT, 'nodes', platform, `${className}.node.ts`),
		codexFile: path.join(ROOT, 'nodes', platform, `${className}.node.json`),
	};
});

/** 读取并解析节点元数据文件。 */
function readCodex(codexFile: string): NodeCodex {
	return JSON.parse(fs.readFileSync(codexFile, 'utf8')) as NodeCodex;
}

/** 实例化节点类并返回其描述中的 name。 */
function nodeNameOf(sourceFile: string, className: string): string {
	const NodeClass = require(sourceFile)[className] as new () => INodeType;
	return new NodeClass().description.name;
}

describe('节点元数据（.node.json）', () => {
	it('package.json 登记了六个节点，且都属于已知平台', () => {
		expect(NODES).toHaveLength(6);
		for (const { platform } of NODES) {
			expect(Object.keys(PLATFORMS)).toContain(platform);
		}
	});

	describe.each(NODES)('节点元数据：$entry', ({ platform, className, sourceFile, codexFile }) => {
		const expected = PLATFORMS[platform];

		it('节点文件同目录存在同名的 .node.json', () => {
			expect(fs.existsSync(codexFile)).toBe(true);
		});

		it('node 为 n8n-nodes-wechat.<节点 name>', () => {
			const codex = readCodex(codexFile);
			expect(codex.node).toBe(`${packageJson.name}.${nodeNameOf(sourceFile, className)}`);
		});

		it('字段依次为 node、nodeVersion、codexVersion、categories、resources、alias', () => {
			const codex = readCodex(codexFile);
			expect(Object.keys(codex)).toEqual([
				'node',
				'nodeVersion',
				'codexVersion',
				'categories',
				'resources',
				'alias',
			]);
			expect(codex.nodeVersion).toBe('1.0');
			expect(codex.codexVersion).toBe('1.0');
		});

		it('categories 为 Communication', () => {
			expect(readCodex(codexFile).categories).toEqual(['Communication']);
		});

		it('alias 与别名表一致', () => {
			expect(readCodex(codexFile).alias).toEqual(expected.alias);
		});

		it.each(['primaryDocumentation', 'credentialDocumentation'] as const)(
			'resources.%s 恰好一条且指向仓库中存在的平台文档',
			(key) => {
				const links = readCodex(codexFile).resources[key];
				expect(links).toHaveLength(1);
				const { url } = links[0];
				expect(url).toBe(`${DOCS_URL_PREFIX}${expected.docFile}`);
				expect(url).not.toContain('#');
				expect(fs.existsSync(path.join(ROOT, 'docs', expected.docFile))).toBe(true);
			},
		);
	});

	it('主节点与其 Trigger 的别名相同', () => {
		const triggers = NODES.filter(({ className }) => className.endsWith('Trigger'));
		expect(triggers).toHaveLength(3);
		for (const trigger of triggers) {
			const main = NODES.find(
				({ platform, className }) =>
					platform === trigger.platform && `${className}Trigger` === trigger.className,
			);
			expect(main).toBeDefined();
			expect(readCodex(trigger.codexFile).alias).toEqual(readCodex(main!.codexFile).alias);
		}
	});
});
