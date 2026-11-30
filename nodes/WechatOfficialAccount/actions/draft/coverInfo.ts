import { IDataObject } from 'n8n-workflow';
import { isPlainObject } from '../../../../utils/WechatExecutor';

/** 封面裁剪项必须全部填写的坐标字段。 */
const CROP_COORDINATES = ['x1', 'y1', 'x2', 'y2'];

/** 判断封面裁剪项的四个坐标是否都已填写，0 与 '0' 视为已填写。 */
const isCompleteCrop = (crop: unknown): boolean =>
	isPlainObject(crop) &&
	CROP_COORDINATES.every(
		(key) => crop[key] !== undefined && crop[key] !== null && crop[key] !== '',
	);

/** 返回剔除坐标不完整的封面裁剪项后的文章，没有完整的裁剪项时去掉 cover_info。 */
export const pruneCoverInfo = (article: unknown): unknown => {
	if (!isPlainObject(article) || article.cover_info === undefined) return article;
	const result = { ...article } as IDataObject;
	const coverInfo = isPlainObject(article.cover_info) ? article.cover_info : {};
	const list = Array.isArray(coverInfo.crop_percent_list)
		? coverInfo.crop_percent_list.filter(isCompleteCrop)
		: [];
	if (list.length) result.cover_info = { ...coverInfo, crop_percent_list: list } as IDataObject;
	else delete result.cover_info;
	return result;
};
