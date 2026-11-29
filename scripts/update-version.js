const { execSync } = require('child_process');

/** 根据提交主题列表决定版本升级类型，返回 major、minor、patch 或 null。 */
function decideBump(subjects) {
	let bump = null;
	for (const subject of subjects) {
		if (subject.includes('BREAKING CHANGE')) {
			return 'major';
		}
		if (subject.startsWith('feat')) {
			bump = 'minor';
		} else if (subject.startsWith('fix') && bump !== 'minor') {
			bump = 'patch';
		}
	}
	return bump;
}

/** 读取上一个 tag 之后（无 tag 时为全部历史）非合并提交的主题列表。 */
function readSubjects() {
	let lastTag = null;
	try {
		lastTag = execSync('git describe --tags --abbrev=0', {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
		}).trim();
	} catch {
		lastTag = null;
	}
	const range = lastTag ? `${lastTag}..HEAD` : 'HEAD';
	return execSync(`git log --format=%s --no-merges ${range}`, { encoding: 'utf8' })
		.split('\n')
		.filter((line) => line.trim());
}

if (require.main === module) {
	const bump = decideBump(readSubjects());
	if (bump) {
		console.log(bump);
	} else {
		process.exit(1);
	}
}

module.exports = { decideBump };
