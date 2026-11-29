import { pruneEmpty } from '../nodes/WechatWork/GenericFunctions';
import { getNodeParameters } from '../utils/Helpers';
import { WechatWorkApi } from '../credentials/WechatWorkApi.credentials';

describe('冒烟', () => {
	it('jest 可以运行，且三个路径别名都能解析', () => {
		expect(typeof pruneEmpty).toBe('function');
		expect(typeof getNodeParameters).toBe('function');
		expect(new WechatWorkApi().name).toBe('wechatWorkApi');
	});
});
