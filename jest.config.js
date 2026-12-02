process.env.TZ = 'Asia/Shanghai';

module.exports = {
	testEnvironment: 'node',
	roots: ['<rootDir>/test'],
	transform: {
		'^.+\\.ts$': ['ts-jest', { diagnostics: { ignoreCodes: [151002] } }],
		'^.+/node_modules/mime/.+\\.js$': [
			'ts-jest',
			{ tsconfig: { allowJs: true }, diagnostics: false },
		],
	},
	transformIgnorePatterns: ['/node_modules/(?!mime/)'],
	collectCoverageFrom: ['credentials/*.ts', 'nodes/**/*.ts', 'utils/*.ts'],
};
