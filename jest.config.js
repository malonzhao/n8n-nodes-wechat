process.env.TZ = 'Asia/Shanghai';

module.exports = {
	testEnvironment: 'node',
	roots: ['<rootDir>/test'],
	transform: {
		'^.+\\.ts$': ['ts-jest', { diagnostics: { ignoreCodes: [151002] } }],
	},
	collectCoverageFrom: ['credentials/*.ts', 'nodes/**/*.ts', 'utils/*.ts'],
};
