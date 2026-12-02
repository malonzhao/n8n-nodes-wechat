import FormData from 'form-data';
import { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { buildUploadOptions, getNodeParameters } from '../../utils/Helpers';
import { binaryItem, createFakeContext } from '../helpers/fakeExecuteFunctions';

describe('共用工具：逐项读取节点参数（getNodeParameters）', () => {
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

	describe('参数值为 null', () => {
		const read = (parameters: IDataObject) =>
			getNodeParameters(
				createFakeContext({ parameters: { resource: 'demo', operation: 'demo', ...parameters } })
					.ctx,
			);

		it('顶层参数为 null 时原样保留', () => {
			expect(read({ next_openid: null, media_id: 'M' })).toEqual({
				next_openid: null,
				media_id: 'M',
			});
		});

		it('collection 子字段为 null 时原样保留', () => {
			expect(read({ description: { title: null, introduction: '简介' } })).toEqual({
				description: { title: null, introduction: '简介' },
			});
		});

		it('fixedCollection 数组元素中有 null 时缩减同名数组并原样保留 null', () => {
			expect(read({ button: { button: [{ name: '菜单', key: null }, null] } })).toEqual({
				button: [{ name: '菜单', key: null }, null],
			});
		});

		it('同名数组旁边有 null 时仍正常缩减', () => {
			expect(read({ button: { button: [{ name: '菜单' }] }, remark: null })).toEqual({
				button: [{ name: '菜单' }],
				remark: null,
			});
		});
	});
});

describe('共用工具：构造上传请求（buildUploadOptions）', () => {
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

	describe('MIME 为 audio/mpeg', () => {
		const upload = async (meta: { fileName: string; fileExtension?: string }) => {
			const { ctx } = createFakeContext({
				items: [binaryItem('data', Buffer.from('E'), { mimeType: 'audio/mpeg', ...meta })],
			});
			const options = await buildUploadOptions(ctx, request());
			return (options.body as FormData).getBuffer().toString();
		};

		it.each([
			['没有 fileExtension 时补全为 mp3', { fileName: 'voice' }, 'voice.mp3'],
			[
				'fileExtension 为 mpga 时改为 mp3',
				{ fileName: 'speech', fileExtension: 'mpga' },
				'speech.mp3',
			],
			[
				'文件名已以 .mp3 结尾时不重复补全',
				{ fileName: 'speech.mp3', fileExtension: 'mpga' },
				'speech.mp3',
			],
		])('%s', async (_, meta, expected) => {
			const body = await upload(meta);
			expect(body).toContain(`name="media"; filename="${expected}"\r\n`);
			expect(body).not.toContain('.mpga"');
		});

		it.each([
			['文件名以 .mpga 结尾时保持不变', 'clip.mpga'],
			['文件名以大写的 .MPGA 结尾时保持不变', 'CLIP.MPGA'],
		])('%s', async (_, fileName) => {
			const body = await upload({ fileName, fileExtension: 'mpga' });
			expect(body).toContain(`name="media"; filename="${fileName}"\r\n`);
			expect(body).not.toContain('.mp3"');
		});
	});
});
