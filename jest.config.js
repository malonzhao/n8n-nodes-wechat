process.env.TZ = 'Asia/Shanghai';

module.exports = {
	testEnvironment: 'node',
	roots: ['<rootDir>/test'],
	transform: {
		'^.+\\.ts$': 'ts-jest',
		'^.+/node_modules/mime/.+\\.js$': ['ts-jest', { tsconfig: { allowJs: true }, diagnostics: false }],
	},
	transformIgnorePatterns: ['/node_modules/(?!mime/)'],
	moduleNameMapper: {
		'^@utils/(.*)$': '<rootDir>/utils/$1',
		'^@nodes/(.*)$': '<rootDir>/nodes/$1',
		'^@credentials/(.*)$': '<rootDir>/credentials/$1',
	},
	collectCoverageFrom: ['credentials/*.ts', 'nodes/**/*.ts', 'utils/*.ts'],
};
