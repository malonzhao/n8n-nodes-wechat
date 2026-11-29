const { decideBump } = require('../../scripts/update-version') as {
	decideBump: (subjects: string[]) => string | null;
};

describe('decideBump 版本升级判定', () => {
	it('feat 开头升 minor', () => {
		expect(decideBump(['feat: 新增客户标签操作'])).toBe('minor');
	});

	it('fix 开头升 patch', () => {
		expect(decideBump(['fix: 修复 token 刷新'])).toBe('patch');
	});

	it('chore 与 doc 开头不升级', () => {
		expect(decideBump(['chore: 调整构建脚本', 'doc: 更新 README'])).toBeNull();
	});

	it('fix 主题末尾的半角感叹号仍按 patch 处理', () => {
		expect(decideBump(['fix: 修复登录失败!'])).toBe('patch');
	});

	it('feat 后紧跟半角感叹号仍按 minor 处理', () => {
		expect(decideBump(['feat!: 调整输出结构'])).toBe('minor');
	});

	it('半角感叹号出现在 chore 主题中不升级', () => {
		expect(decideBump(['chore!: 清理脚本'])).toBeNull();
	});

	it('主题含 BREAKING CHANGE 升 major', () => {
		expect(decideBump(['feat: BREAKING CHANGE 删除旧参数'])).toBe('major');
	});

	it('fix 与 feat 混合时取 minor', () => {
		expect(decideBump(['fix: 修复分页', 'feat: 新增操作', 'fix: 修复文案'])).toBe('minor');
	});

	it('major 优先于其他升级类型', () => {
		expect(
			decideBump(['feat: 新增操作', 'chore: BREAKING CHANGE 移除旧节点', 'fix: 修复分页']),
		).toBe('major');
	});

	it('空列表不升级', () => {
		expect(decideBump([])).toBeNull();
	});
});
