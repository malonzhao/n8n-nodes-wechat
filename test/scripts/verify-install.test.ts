const { buildLoaderArgs } = require('../../scripts/verify-install') as {
	buildLoaderArgs: (allowedFlags: { has: (flag: string) => boolean }) => string[];
};

const FLAG = '--no-experimental-require-module';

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
