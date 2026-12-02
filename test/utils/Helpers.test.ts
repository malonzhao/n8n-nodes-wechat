import FormData from 'form-data';
import { IHttpRequestOptions } from 'n8n-workflow';
import { buildUploadOptions, getNodeParameters } from '../../utils/Helpers';
import { binaryItem, createFakeContext } from '../helpers/fakeExecuteFunctions';

describe('getNodeParameters', () => {
	const build = () =>
		createFakeContext({
			parameters: { resource: 'customer', operation: 'getGroupChatList' },
			itemParameters: [{ chat_id: 'chat-0' }, { chat_id: 'chat-1' }],
		});

	it('不传 itemIndex 时读取第 0 个 item，且不包含 resource 与 operation', () => {
		const { ctx, getNodeParameter } = build();
		expect(getNodeParameters(ctx)).toEqual({ chat_id: 'chat-0' });
		expect(getNodeParameter).toHaveBeenCalledWith('chat_id', 0);
	});

	it('传入 itemIndex 时读取指定 item', () => {
		const { ctx, getNodeParameter } = build();
		expect(getNodeParameters(ctx, 1)).toEqual({ chat_id: 'chat-1' });
		expect(getNodeParameter).toHaveBeenCalledWith('chat_id', 1);
	});
});

describe('buildUploadOptions', () => {
	const build = () =>
		createFakeContext({
			items: [
				binaryItem('data', Buffer.from('A'), { fileName: 'first', mimeType: 'image/png' }),
				binaryItem('data', Buffer.from('B'), {
					fileName: 'second.pdf',
					mimeType: 'application/pdf',
				}),
			],
		});
	const request = (): IHttpRequestOptions => ({
		method: 'POST',
		url: '/upload',
		body: { mediaBINARY_PROPERTY_NAME: 'data' },
	});

	it('不传 itemIndex 时读取第 0 个 item，无扩展名时按 MIME 补全', async () => {
		const { ctx } = build();
		const options = await buildUploadOptions(ctx, request());
		expect(options.body).toBeInstanceOf(FormData);
		expect((options.body as FormData).getBuffer().toString()).toContain(
			'name="media"; filename="first.png"',
		);
		expect(ctx.helpers.getBinaryDataBuffer).toHaveBeenCalledWith(0, 'data');
	});

	it('传入 itemIndex 时读取指定 item 的二进制字段', async () => {
		const { ctx } = build();
		const options = await buildUploadOptions(ctx, request(), 1);
		expect((options.body as FormData).getBuffer().toString()).toContain(
			'name="media"; filename="second.pdf"',
		);
		expect(ctx.helpers.assertBinaryData).toHaveBeenCalledWith(1, 'data');
		expect(ctx.helpers.getBinaryDataBuffer).toHaveBeenCalledWith(1, 'data');
	});

	it('MIME 为 image/jpeg 时文件名补全为 jpg', async () => {
		const { ctx } = createFakeContext({
			items: [binaryItem('data', Buffer.from('C'), { fileName: 'photo', mimeType: 'image/jpeg' })],
		});
		const options = await buildUploadOptions(ctx, request());
		const body = (options.body as FormData).getBuffer().toString();
		expect(body).toContain('name="media"; filename="photo.jpg"');
		expect(body).not.toContain('photo.jpeg');
	});

	it('MIME 无法识别时不补扩展名', async () => {
		const { ctx } = createFakeContext({
			items: [
				binaryItem('data', Buffer.from('D'), {
					fileName: 'photo',
					mimeType: 'application/x-unknown',
				}),
			],
		});
		const options = await buildUploadOptions(ctx, request());
		expect((options.body as FormData).getBuffer().toString()).toContain(
			'name="media"; filename="photo"\r\n',
		);
	});
});
