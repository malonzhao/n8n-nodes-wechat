import { configWithoutCloudSupport } from '@n8n/node-cli/eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig(
	globalIgnores(['test']),
	configWithoutCloudSupport,
	{
		files: ['package.json'],
		rules: {
			'@n8n/community-nodes/no-runtime-dependencies': 'off',
			'@n8n/community-nodes/valid-peer-dependencies': 'off',
		},
	},
	{
		files: ['nodes/**/*.ts'],
		rules: {
			'n8n-nodes-base/node-param-display-name-miscased': 'off',
		},
	},
	{
		files: ['nodes/**/*Trigger.node.ts'],
		rules: {
			'@n8n/community-nodes/webhook-lifecycle-complete': 'off',
		},
	},
);
