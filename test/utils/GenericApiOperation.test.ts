import { INodeExecutionData, NodeApiError, NodeOperationError } from 'n8n-workflow';
import {
	createGenericApiOperation,
	GenericApiOperationConfig,
} from '../../utils/GenericApiOperation';
import { createFakeContext } from '../helpers/fakeExecuteFunctions';

/** 构造通用接口操作的差别项，request 可替换。 */
const config = (
	request: GenericApiOperationConfig['request'] = jest.fn(),
): GenericApiOperationConfig => ({
	optionDescription: '调用尚未覆盖的接口',
	methodHint: 'POST 会修改数据',
	examplePath: '/cgi-bin/example',
	baseURL: 'https://api.example.com',
	mediaGuide: '下载文件请改用获取素材',
	credentialType: 'exampleApi',
	nonJsonResponseMessage: '接口返回的内容不是 JSON',
	request,
});

/** 执行通用接口操作并返回抛出的错误。 */
const catchExecute = async (request: GenericApiOperationConfig['request']) => {
	const { ctx } = createFakeContext({ parameters: { method: 'GET', path: '/cgi-bin/x' } });
	return createGenericApiOperation(config(request))
		.execute(ctx, 2)
		.then(
			() => {
				throw new Error('未抛出错误');
			},
			(error: unknown) => error as NodeOperationError,
		);
};

describe('通用接口工厂：生成操作选项与参数（createGenericApiOperation）', () => {
	it('选项与参数使用传入的差别项，参数只在「通用接口 - 调用接口」下显示', () => {
		const { option, description } = createGenericApiOperation(config());
		expect(option).toEqual({
			name: '调用接口',
			value: 'request',
			action: '调用接口',
			description: '调用尚未覆盖的接口',
		});
		expect(description.map(({ name }) => name)).toEqual([
			'method',
			'path',
			'queryParameters',
			'jsonBody',
		]);
		expect(description[0].hint).toBe('POST 会修改数据');
		expect(description[1].placeholder).toBe('/cgi-bin/example');
		expect(description[1].hint).toBe(
			'以 / 开头，拼接在 https://api.example.com 之后；access_token 由节点自动附加',
		);
		for (const property of description) {
			expect(property.displayOptions?.show).toMatchObject({
				resource: ['generic'],
				operation: ['request'],
			});
		}
	});
});

describe('通用接口工厂：执行请求（execute）', () => {
	it('以传入的凭证与 generic 资源发送请求，输出 JSON', async () => {
		const request = jest.fn(async () => ({ json: { errcode: 0 } }) as INodeExecutionData);
		const { ctx } = createFakeContext({ parameters: { method: 'GET', path: '/cgi-bin/x' } });
		await expect(createGenericApiOperation(config(request)).execute(ctx, 0)).resolves.toEqual([
			{ json: { errcode: 0 } },
		]);
		expect(request).toHaveBeenCalledWith(
			ctx,
			{ method: 'GET', url: '/cgi-bin/x', qs: {} },
			{ credentialType: 'exampleApi', resource: 'generic', itemIndex: 0 },
		);
	});

	it('非 JSON 响应改报「通用接口只支持 JSON 响应」，说明带原说明与素材引导', async () => {
		const error = await catchExecute(async (ctx) => {
			throw new NodeOperationError(ctx.getNode(), '接口返回的内容不是 JSON', {
				description: 'content-type 为 text/html',
			});
		});
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toBe(
			'接口返回的内容不是 JSON，content-type 为 text/html；下载文件请改用获取素材',
		);
		expect(error.context.itemIndex).toBe(2);
	});

	it('NodeApiError 与其他 NodeOperationError 原样抛出', async () => {
		const { ctx } = createFakeContext();
		const apiError = new NodeApiError(ctx.getNode(), { errcode: 40001 });
		await expect(
			catchExecute(async () => {
				throw apiError;
			}),
		).resolves.toBe(apiError);
		const operationError = new NodeOperationError(ctx.getNode(), '凭证缺失');
		await expect(
			catchExecute(async () => {
				throw operationError;
			}),
		).resolves.toBe(operationError);
	});

	it('其他错误转为带 itemIndex 的 NodeOperationError', async () => {
		const error = await catchExecute(async () => {
			throw new Error('网络中断');
		});
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message).toBe('网络中断');
		expect(error.context.itemIndex).toBe(2);
	});

	it('响应带文件附件时报错并提示素材引导', async () => {
		const error = await catchExecute(
			async () =>
				({ json: {}, binary: { data: { data: '', mimeType: 'image/png' } } }) as INodeExecutionData,
		);
		expect(error.message).toBe('通用接口只支持 JSON 响应');
		expect(error.description).toBe('接口返回了文件附件；下载文件请改用获取素材');
		expect(error.context.itemIndex).toBe(2);
	});
});
