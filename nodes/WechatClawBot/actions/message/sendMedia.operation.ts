import { createHash, randomBytes } from 'crypto';
import {
	IBinaryData,
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeProperties,
	INodePropertyOptions,
	JsonObject,
	NodeApiError,
	NodeOperationError,
	updateDisplayOptions,
} from 'n8n-workflow';
import { clawBotRequest } from '../../GenericFunctions';
import {
	buildUploadUrl,
	cipherSize,
	encryptMedia,
	MediaAbortedError,
	MediaError,
	uploadCdnMedia,
} from '../../Media';
import {
	buildMessageBody,
	contextTokenOption,
	RECIPIENT_LABEL,
	recipientOption,
	runIdOption,
	SEND_MESSAGE_URL,
} from './outbound';
import { describeValue, readText, resolveTarget } from './recipient';

/** 申请 CDN 上传地址的接口地址。 */
export const GET_UPLOAD_URL = '/ilink/bot/getuploadurl';

/** 「二进制字段」参数的显示名。 */
export const BINARY_FIELD_LABEL = '二进制字段';

/** 「媒体类型」参数的显示名。 */
export const MEDIA_TYPE_LABEL = '媒体类型';

/** 选项与二进制数据都没有文件名时使用的文件名。 */
export const DEFAULT_FILE_NAME = 'file';

/** 媒体消息中 media.encrypt_type 的取值。 */
export const MEDIA_ENCRYPT_TYPE = 1;

/** 可以发送的媒体类型。 */
export type MediaKind = 'image' | 'video' | 'file';

/** 媒体类型对应的 getuploadurl 的 media_type。 */
export const UPLOAD_MEDIA_TYPES: Record<MediaKind, number> = { image: 1, video: 2, file: 3 };

/** 媒体类型对应的消息内容项 type。 */
export const MEDIA_ITEM_TYPES: Record<MediaKind, number> = { image: 2, video: 5, file: 4 };

/** 「媒体类型」允许的取值，auto 为按 MIME 类型自动判断。 */
export const MEDIA_TYPE_VALUES = ['auto', 'image', 'video', 'file'];

export const option: INodePropertyOptions = {
	name: '发送媒体消息',
	value: 'sendMedia',
	action: '发送媒体消息',
	description:
		'只支持与扫码绑定的本人私聊；支持图片、视频与文件，不支持语音；需要附带文字时在前面接一个「发送文本消息」',
};

const properties: INodeProperties[] = [
	{
		displayName: BINARY_FIELD_LABEL,
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		placeholder: 'data',
		hint: '输入 item 中存放要发送的图片、视频或文件的二进制字段名，默认为 data',
	},
	{
		displayName: '选项',
		name: 'options',
		type: 'collection',
		placeholder: '添加选项',
		default: {},
		options: [
			{
				displayName: MEDIA_TYPE_LABEL,
				name: 'mediaType',
				type: 'options',
				options: [
					{ name: '自动判断', value: 'auto' },
					{ name: '图片', value: 'image' },
					{ name: '视频', value: 'video' },
					{ name: '文件', value: 'file' },
				],
				default: 'auto',
				hint: '自动判断时按二进制数据的 MIME 类型决定：image/* 按图片发送，video/* 按视频发送，其他按文件发送',
			},
			{
				displayName: '文件名(file_name)',
				name: 'file_name',
				type: 'string',
				default: '',
				placeholder: '月报.xlsx',
				hint: '只在按文件发送时使用，即微信中显示的文件名；留空时取二进制数据自带的文件名',
			},
			recipientOption,
			contextTokenOption,
			runIdOption,
		],
	},
];

export const description: INodeProperties[] = updateDisplayOptions(
	{ show: { resource: ['message'], operation: ['sendMedia'] } },
	properties,
);

/** 读取「二进制字段」指定的二进制数据的元数据与内容，字段为空或不存在时报错。 */
const readBinary = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<{ metadata: IBinaryData; buffer: Buffer }> => {
	const field = readText(ctx.getNodeParameter('binaryPropertyName', itemIndex, 'data'));
	if (!field) {
		throw new NodeOperationError(ctx.getNode(), `「${BINARY_FIELD_LABEL}」不能为空`, {
			itemIndex,
			description: `请在「${BINARY_FIELD_LABEL}」中填写输入 item 里存放要发送内容的二进制字段名，默认为 data`,
		});
	}
	if (!ctx.getInputData()[itemIndex]?.binary?.[field]) {
		throw new NodeOperationError(
			ctx.getNode(),
			`输入 item 中没有「${BINARY_FIELD_LABEL}」指定的二进制数据：${field}`,
			{
				itemIndex,
				description: `请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「${BINARY_FIELD_LABEL}」`,
			},
		);
	}
	const metadata = ctx.helpers.assertBinaryData(itemIndex, field);
	const buffer = await ctx.helpers.getBinaryDataBuffer(itemIndex, field);
	return { metadata, buffer };
};

/** 按「媒体类型」或二进制数据的 MIME 类型确定发送的媒体类型。 */
const resolveMediaKind = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	rawMediaType: unknown,
	mimeType: string | undefined,
): MediaKind => {
	const selected = readText(rawMediaType) || 'auto';
	if (!MEDIA_TYPE_VALUES.includes(selected)) {
		throw new NodeOperationError(
			ctx.getNode(),
			`「${MEDIA_TYPE_LABEL}」的取值无效：${describeValue(rawMediaType)}`,
			{
				itemIndex,
				description:
					'请选择「自动判断」「图片」「视频」或「文件」，使用表达式时结果须为 auto、image、video 或 file',
			},
		);
	}
	if (selected !== 'auto') return selected as MediaKind;
	const mime = String(mimeType ?? '')
		.trim()
		.toLowerCase();
	if (mime.startsWith('image/')) return 'image';
	if (mime.startsWith('video/')) return 'video';
	return 'file';
};

/** 把媒体模块与其他异常转为节点错误，已是节点错误时原样返回。 */
const toNodeError = (
	ctx: IExecuteFunctions,
	itemIndex: number,
	error: unknown,
): NodeApiError | NodeOperationError => {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	if (error instanceof MediaError && error.kind === 'api') {
		const rejected = error.status !== undefined && error.status >= 400 && error.status < 500;
		return new NodeApiError(ctx.getNode(), { message: error.message } as JsonObject, {
			itemIndex,
			message: error.message,
			description: rejected
				? 'CDN 拒绝了这次上传，重新执行会重新申请上传地址；持续失败时请检查文件大小与类型'
				: '请稍后重新执行，每次执行都会重新申请上传地址；持续失败时请检查 n8n 能否访问微信 CDN',
			...(error.status !== undefined ? { httpCode: String(error.status) } : {}),
		});
	}
	if (error instanceof MediaAbortedError) {
		return new NodeOperationError(ctx.getNode(), error, {
			itemIndex,
			description: '执行已被取消，这条媒体消息没有发出',
		});
	}
	if (error instanceof MediaError) {
		return new NodeOperationError(ctx.getNode(), error, {
			itemIndex,
			description: 'getuploadurl 返回的上传地址不符合要求（只允许 HTTPS），重新执行通常无效',
		});
	}
	return new NodeOperationError(ctx.getNode(), error as Error, {
		itemIndex,
		description: '请稍后重新执行；持续失败时请检查 n8n 能否访问微信 CDN',
	});
};

/** 按 getuploadurl 的响应确定上传地址并上传密文，返回 CDN 响应头中的下载参数。 */
const uploadCipher = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
	upload: IDataObject,
	filekey: string,
	cipher: Buffer,
): Promise<string> => {
	let failure: unknown;
	try {
		const url = buildUploadUrl({
			upload_full_url: readText(upload.upload_full_url),
			upload_param: readText(upload.upload_param),
			filekey,
		});
		return await uploadCdnMedia(
			async (options) => await ctx.helpers.httpRequest(options),
			url,
			cipher,
			{ signal: ctx.getExecutionCancelSignal() },
		);
	} catch (error) {
		failure = error;
	}
	throw toNodeError(ctx, itemIndex, failure);
};

/** 构造图片、视频或文件消息的内容项。 */
const buildMediaItem = (
	kind: MediaKind,
	media: IDataObject,
	plainSize: number,
	fileName: string,
): IDataObject => {
	const type = MEDIA_ITEM_TYPES[kind];
	if (kind === 'image') return { type, image_item: { media, mid_size: cipherSize(plainSize) } };
	if (kind === 'video') return { type, video_item: { media, video_size: cipherSize(plainSize) } };
	return { type, file_item: { media, file_name: fileName, len: String(plainSize) } };
};

/** 加密上传二进制数据后以 bot 身份发出一条媒体消息，输出发送接口的原始响应。 */
export const execute = async (
	ctx: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> => {
	const { metadata, buffer } = await readBinary(ctx, itemIndex);
	const options = ctx.getNodeParameter('options', itemIndex, {}) as IDataObject;
	const kind = resolveMediaKind(ctx, itemIndex, options?.mediaType, metadata.mimeType);
	const target = await resolveTarget(ctx, itemIndex, {
		userId: options?.to_user_id,
		contextToken: options?.context_token,
		userLabel: RECIPIENT_LABEL,
	});
	const filekey = randomBytes(16).toString('hex');
	const key = randomBytes(16);
	const aeskey = key.toString('hex');
	const requestContext = { itemIndex, resource: 'message' };
	const { json: upload } = await clawBotRequest(
		ctx,
		{
			method: 'POST',
			url: GET_UPLOAD_URL,
			body: {
				filekey,
				media_type: UPLOAD_MEDIA_TYPES[kind],
				to_user_id: target.userId,
				rawsize: buffer.length,
				rawfilemd5: createHash('md5').update(buffer).digest('hex'),
				filesize: cipherSize(buffer.length),
				no_need_thumb: true,
				aeskey,
			},
		},
		requestContext,
	);
	const encryptQueryParam = await uploadCipher(
		ctx,
		itemIndex,
		upload,
		filekey,
		encryptMedia(buffer, key),
	);
	const media: IDataObject = {
		encrypt_query_param: encryptQueryParam,
		aes_key: Buffer.from(aeskey).toString('base64'),
		encrypt_type: MEDIA_ENCRYPT_TYPE,
	};
	const fileName = readText(options?.file_name) || readText(metadata.fileName) || DEFAULT_FILE_NAME;
	const body = buildMessageBody(
		target,
		buildMediaItem(kind, media, buffer.length, fileName),
		readText(options?.run_id),
	);
	return clawBotRequest(ctx, { method: 'POST', url: SEND_MESSAGE_URL, body }, requestContext);
};
