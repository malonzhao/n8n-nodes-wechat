import { pruneEmpty } from '../nodes/WechatWeCom/GenericFunctions';
import { getNodeParameters } from '../utils/Helpers';
import { WechatWeComApi } from '../credentials/WechatWeComApi.credentials';
import packageJson from '../package.json';

describe('冒烟', () => {
	it('jest 可以运行，且三个路径别名都能解析', () => {
		expect(typeof pruneEmpty).toBe('function');
		expect(typeof getNodeParameters).toBe('function');
		expect(new WechatWeComApi().name).toBe('wechatWeComApi');
	});
});

describe('package.json 登记的节点与凭证', () => {
	it('n8n.nodes 与预期清单完全一致', () => {
		expect(packageJson.n8n.nodes).toEqual([
			'dist/nodes/WechatOfficialAccount/WechatOfficialAccount.node.js',
			'dist/nodes/WechatOfficialAccount/WechatOfficialAccountTrigger.node.js',
			'dist/nodes/WechatWeCom/WechatWeCom.node.js',
			'dist/nodes/WechatWeCom/WechatWeComTrigger.node.js',
			'dist/nodes/WechatClawBot/WechatClawBot.node.js',
			'dist/nodes/WechatClawBot/WechatClawBotTrigger.node.js',
		]);
	});

	it('n8n.credentials 与预期清单完全一致', () => {
		expect(packageJson.n8n.credentials).toEqual([
			'dist/credentials/WechatOfficialAccountApi.credentials.js',
			'dist/credentials/WechatWeComApi.credentials.js',
			'dist/credentials/WechatWeComMessagePushApi.credentials.js',
			'dist/credentials/WechatClawBotApi.credentials.js',
		]);
	});
});
