import { IBinaryData, IDataObject, INodeExecutionData, ITriggerFunctions } from 'n8n-workflow';
import {
	buildDownloadUrl,
	CdnMediaRef,
	decryptMedia,
	downloadCdnMedia,
	formatMegabytes,
	isOverLimit,
	MediaAbortedError,
	MediaError,
	parseAesKey,
} from './Media';
import { isPlainObject } from './GenericFunctions';
import { ITEM_TYPE_VALUES, MESSAGE_TYPE_NAMES, messageIdOf } from './InboundMessage';

/** 媒体内容项 type 到内容字段名的映射。 */
const MEDIA_ITEM_FIELDS: Record<number, string> = {
	2: 'image_item',
	3: 'voice_item',
	4: 'file_item',
	5: 'video_item',
};

/** 图片内容项的 type。 */
const IMAGE_ITEM_TYPE = 2;

/** 语音内容项的 type。 */
const VOICE_ITEM_TYPE = 3;

/** 文件内容项的 type。 */
const FILE_ITEM_TYPE = 4;

/** 「下载媒体」开启时的下载配置。 */
export interface MediaDownloadConfig {
	binaryPropertyName: string;
	maxBytes: number;
}

/** 消息中第一个媒体内容项的类型与内容字段。 */
interface MediaItem {
	type: number;
	detail: IDataObject;
}

/** 返回 item_list 中第一个图片、语音、文件或视频内容项，没有时返回 undefined。 */
const findMediaItem = (message: IDataObject): MediaItem | undefined => {
	const items = Array.isArray(message.item_list) ? message.item_list : [];
	for (const item of items) {
		if (!isPlainObject(item)) continue;
		const type = Number((item as IDataObject).type);
		const field = MEDIA_ITEM_FIELDS[type];
		if (field === undefined) continue;
		const detail = (item as IDataObject)[field];
		return { type, detail: isPlainObject(detail) ? (detail as IDataObject) : {} };
	}
	return undefined;
};

/** 返回媒体内容项声明的大小（字节），没有可用的大小字段时返回 undefined。 */
const declaredSizeOf = ({ type, detail }: MediaItem): number | undefined => {
	const fields: Record<number, string[]> = {
		2: ['hd_size', 'mid_size'],
		4: ['len'],
		5: ['video_size'],
	};
	for (const field of fields[type] ?? []) {
		const raw = detail[field];
		if (raw === undefined || raw === null || raw === '') continue;
		const size = Number(raw);
		if (Number.isFinite(size) && size > 0) return size;
	}
	return undefined;
};

/** 解密密钥的取值结果：key 为 undefined 表示不解密，reason 为缺少或无法识别密钥的原因。 */
interface MediaKeyResult {
	key?: Buffer;
	reason?: string;
}

/** 返回媒体的解密密钥，图片优先用十六进制的 aeskey，图片没有任何密钥时不解密。 */
const resolveMediaKey = ({ type, detail }: MediaItem, media: CdnMediaRef): MediaKeyResult => {
	const hexKey = typeof detail.aeskey === 'string' ? detail.aeskey.trim() : '';
	if (type === IMAGE_ITEM_TYPE && /^[0-9a-fA-F]{32}$/.test(hexKey)) {
		return { key: Buffer.from(hexKey, 'hex') };
	}
	const aesKey = typeof media.aes_key === 'string' ? media.aes_key.trim() : '';
	if (aesKey !== '') return { key: parseAesKey(aesKey) };
	if (type !== IMAGE_ITEM_TYPE) return { reason: '缺少解密密钥' };
	return hexKey === '' ? {} : { reason: '密钥格式无法识别' };
};

/** 按媒体类型把解密后的内容转为二进制数据，并设置文件名与 MIME 类型。 */
const prepareMediaBinary = async (
	ctx: ITriggerFunctions,
	{ type, detail }: MediaItem,
	content: Buffer,
): Promise<IBinaryData> => {
	if (type === IMAGE_ITEM_TYPE) {
		const binary = await ctx.helpers.prepareBinaryData(content);
		binary.fileName = binary.fileExtension ? `image.${binary.fileExtension}` : 'image';
		return binary;
	}
	if (type === VOICE_ITEM_TYPE) {
		return await ctx.helpers.prepareBinaryData(content, 'voice.silk', 'audio/silk');
	}
	if (type === FILE_ITEM_TYPE) {
		const fileName =
			(typeof detail.file_name === 'string' ? detail.file_name.trim() : '') || 'file';
		const binary = await ctx.helpers.prepareBinaryData(content, fileName);
		binary.fileName = fileName;
		delete binary.directory;
		return binary;
	}
	return await ctx.helpers.prepareBinaryData(content, 'video.mp4', 'video/mp4');
};

/** 媒体下载的结果：明文内容、失败原因，或已被中止。 */
type MediaFetchResult = { content: Buffer } | { reason: string } | { aborted: true };

/** 下载并解密媒体内容，失败与中止都以结果返回。 */
const fetchMediaContent = async (
	ctx: ITriggerFunctions,
	config: MediaDownloadConfig,
	mediaItem: MediaItem,
	signal: AbortSignal,
): Promise<MediaFetchResult> => {
	const declared = declaredSizeOf(mediaItem);
	if (declared !== undefined && isOverLimit(declared, config.maxBytes)) {
		return {
			reason: `文件大小 ${formatMegabytes(declared)} 超过上限 ${formatMegabytes(config.maxBytes)}`,
		};
	}
	const media = (
		isPlainObject(mediaItem.detail.media) ? mediaItem.detail.media : {}
	) as CdnMediaRef;
	try {
		const url = buildDownloadUrl(media);
		const { key, reason } = resolveMediaKey(mediaItem, media);
		if (reason !== undefined) return { reason };
		const downloaded = await downloadCdnMedia(
			async (options) => await ctx.helpers.httpRequest(options),
			url,
			{ maxBytes: config.maxBytes, signal },
		);
		return { content: key ? decryptMedia(downloaded, key) : downloaded };
	} catch (error) {
		if (error instanceof MediaAbortedError || signal.aborted) return { aborted: true };
		if (error instanceof MediaError) return { reason: error.message };
		return { reason: `下载失败：${(error as Error).message}` };
	}
};

/** 为需要下载媒体的消息生成输出 item，失败时在 json 中附带 media_download_error；下载被中止时返回 undefined。 */
export const buildMediaItem = async (
	ctx: ITriggerFunctions,
	config: MediaDownloadConfig,
	message: IDataObject,
	signal: AbortSignal,
): Promise<INodeExecutionData | undefined> => {
	const mediaItem = findMediaItem(message);
	if (!mediaItem) return { json: message };
	const fetched = await fetchMediaContent(ctx, config, mediaItem, signal);
	if ('aborted' in fetched || signal.aborted) return undefined;
	let reason = 'reason' in fetched ? fetched.reason : '';
	if ('content' in fetched) {
		try {
			const binary = await prepareMediaBinary(ctx, mediaItem, fetched.content);
			if (signal.aborted) return undefined;
			return { json: message, binary: { [config.binaryPropertyName]: binary } };
		} catch (error) {
			reason = `保存二进制数据失败：${(error as Error).message}`;
		}
	}
	const typeName = MESSAGE_TYPE_NAMES[ITEM_TYPE_VALUES[mediaItem.type]] ?? '媒体';
	ctx.logger.warn(
		`Wechat ClawBot Trigger 下载${typeName}失败（message_id=${messageIdOf(message)}）：${reason}`,
	);
	return { json: { ...message, media_download_error: reason } };
};
