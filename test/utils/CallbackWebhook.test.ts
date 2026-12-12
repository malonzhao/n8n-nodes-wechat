import { IDataObject, IHookFunctions, NodeOperationError } from 'n8n-workflow';
import {
	completeCallback,
	createCallbackWebhookMethods,
	decryptCallback,
	readQueryStrings,
	rejectCallback,
} from '../../utils/CallbackWebhook';
import { createFakeWebhookContext } from '../helpers/fakeWebhookFunctions';
import { AES_KEY, wechatWeComEncrypt } from '../helpers/wechatWeComCrypto';

/** 执行函数并返回抛出的 NodeOperationError。 */
const catchThrown = (fn: () => unknown) => {
	try {
		fn();
	} catch (error) {
		return error as NodeOperationError;
	}
	throw new Error('未抛出错误');
};

describe('回调 webhook：读取查询参数（readQueryStrings）', () => {
	it('按 keys 的顺序取字符串参数，缺失或不是字符串的取空串', () => {
		const result = readQueryStrings({ nonce: 'n', timestamp: 123, extra: 'x', echostr: ['a'] }, [
			'timestamp',
			'nonce',
			'echostr',
			'msg_signature',
		]);
		expect(result).toEqual({ timestamp: '', nonce: 'n', echostr: '', msg_signature: '' });
		expect(Object.keys(result)).toEqual(['timestamp', 'nonce', 'echostr', 'msg_signature']);
	});

	it.each([undefined, null])('query 为 %p 时全部取空串', (query) => {
		expect(readQueryStrings(query, ['signature', 'nonce'])).toEqual({ signature: '', nonce: '' });
	});
});

describe('回调 webhook：拒绝请求（rejectCallback）', () => {
	it('记录带 Trigger 名的警告日志，以 403 空响应体应答，不触发工作流', () => {
		const { ctx, response, logger } = createFakeWebhookContext();
		expect(rejectCallback(ctx, 'Wechat WeCom Trigger', '缺少签名参数')).toEqual({
			noWebhookResponse: true,
		});
		expect(logger.warn).toHaveBeenCalledWith('Wechat WeCom Trigger 拒绝回调请求：缺少签名参数');
		expect(response.status).toHaveBeenCalledWith(403);
		expect(response.end).toHaveBeenCalledWith();
		expect(response.send).not.toHaveBeenCalled();
	});
});

describe('回调 webhook：解密密文（decryptCallback）', () => {
	it('解密成功时返回明文与 receiveId', () => {
		const { ctx } = createFakeWebhookContext();
		expect(decryptCallback(ctx, wechatWeComEncrypt('<xml/>', 'corp'), AES_KEY, '说明')).toEqual({
			message: '<xml/>',
			receiveId: 'corp',
		});
	});

	it('密钥无效时抛出带原因的 NodeOperationError，说明取调用方传入的文案', () => {
		const { ctx } = createFakeWebhookContext();
		const error = catchThrown(() => decryptCallback(ctx, 'abc', 'short', '请核对密钥'));
		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error.message.startsWith('回调解密失败：')).toBe(true);
		expect(error.description).toBe('请核对密钥');
	});
});

describe('回调 webhook：以回调内容触发工作流（completeCallback）', () => {
	const data: IDataObject = { msgtype: 'text' };

	it('立即返回时先以空响应应答再触发工作流', () => {
		const { ctx, response } = createFakeWebhookContext({
			parameters: { responseMode: 'immediate' },
		});
		expect(completeCallback(ctx, data)).toEqual({
			noWebhookResponse: true,
			workflowData: [[{ json: data }]],
		});
		expect(response.status).toHaveBeenCalledWith(200);
		expect(response.send).toHaveBeenCalledWith('');
	});

	it('未设置响应方式时按立即返回处理', () => {
		const { ctx, response } = createFakeWebhookContext();
		expect(completeCallback(ctx, data)).toEqual({
			noWebhookResponse: true,
			workflowData: [[{ json: data }]],
		});
		expect(response.send).toHaveBeenCalledWith('');
	});

	it('被动回复时不应答，只触发工作流', () => {
		const { ctx, response } = createFakeWebhookContext({ parameters: { responseMode: 'passive' } });
		expect(completeCallback(ctx, data)).toEqual({ workflowData: [[{ json: data }]] });
		expect(response.status).not.toHaveBeenCalled();
		expect(response.send).not.toHaveBeenCalled();
	});
});

describe('回调 webhook：生成 webhookMethods（createCallbackWebhookMethods）', () => {
	const hook = { getNode: () => ({ name: 'Trigger' }) } as unknown as IHookFunctions;
	const labels = { triggerName: 'Wechat WeCom Trigger', description: '请重新复制配置' };

	it('只有 default 一组，checkExists 恒为 false，delete 恒为 true', async () => {
		const methods = createCallbackWebhookMethods(() => undefined, labels);
		expect(Object.keys(methods)).toEqual(['default']);
		await expect(methods.default.checkExists.call(hook)).resolves.toBe(false);
		await expect(methods.default.delete.call(hook)).resolves.toBe(true);
	});

	it('validate 没有返回原因时激活成功，并以当前 hook 上下文调用 validate', async () => {
		const validate = jest.fn(() => undefined);
		const methods = createCallbackWebhookMethods(validate, labels);
		await expect(methods.default.create.call(hook)).resolves.toBe(true);
		expect(validate).toHaveBeenCalledWith(hook);
	});

	it('validate 返回原因时抛出带 Trigger 名与说明的 NodeOperationError', async () => {
		const methods = createCallbackWebhookMethods(() => 'Token 不能为空', labels);
		const error = await methods.default.create.call(hook).catch((caught: unknown) => caught);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as NodeOperationError).message).toBe(
			'Wechat WeCom Trigger 配置无效：Token 不能为空',
		);
		expect((error as NodeOperationError).description).toBe('请重新复制配置');
	});
});
