import { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { ElementCompact, Options, js2xml, xml2js } from 'xml-js';
import FormData from 'form-data';
import { extension } from 'mime-types';
/**
 * 将对象转换为XML格式字符串
 */
export const obj2xml = (obj: ElementCompact, options: Options.JS2XML = {}): string => {
	return js2xml(obj, {
		compact: true,
		textFn: (v: string, _, o: unknown) => (typeof o === 'string' ? `<![CDATA[${v}]]>` : v),
		...options,
	});
};
/**
 * 将XML格式字符串转成成对象
 */
export const xml2obj = (xml: string, options: Options.XML2JS = {}): ElementCompact => {
	return xml2js(xml, {
		compact: true,
		textFn: (v) => {
			return !isNaN(Number(v)) ? Number(v) : ['true', 'false'].includes(v) ? v === 'true' : v;
		},
		...options,
	}) as ElementCompact;
};
/** 递归把「只含一个同名数组键」的对象缩减为该数组，null 与其他值原样保留。 */
export const flattenSameKeyArrays = (obj: unknown): unknown => {
	if (Array.isArray(obj)) return obj.map((item) => flattenSameKeyArrays(item));
	if (typeof obj === 'object' && obj !== null) {
		const result: Record<string, unknown> = {};
		for (const key in obj) {
			if (Object.prototype.hasOwnProperty.call(obj, key)) {
				const value = flattenSameKeyArrays((obj as IDataObject)[key]) as IDataObject;
				if (
					typeof value === 'object' &&
					value !== null &&
					!Array.isArray(value) &&
					Object.keys(value).length === 1 &&
					value[key] !== undefined &&
					Array.isArray(value[key])
				) {
					result[key] = value[key];
				} else {
					result[key] = value;
				}
			}
		}
		return result;
	}
	return obj;
};

export const getNodeParameters = (ctx: IExecuteFunctions, itemIndex = 0): IDataObject => {
	const result = Object.keys(ctx.getNode().parameters)
		.filter((k) => !['resource', 'operation'].includes(k))
		.reduce((p, c) => ({ ...p, [c]: ctx.getNodeParameter(c, itemIndex) }), {});
	return flattenSameKeyArrays(result) as IDataObject;
};

/** 上传文件名的扩展名改写表，键为推断出的扩展名，值为微信接受的扩展名。 */
const UPLOAD_EXTENSION_REWRITES = new Map([['mpga', 'mp3']]);

export const buildUploadOptions = async (
	ctx: IExecuteFunctions,
	reqOptions: IHttpRequestOptions,
	itemIndex = 0,
) => {
	if (!reqOptions?.body || !Object.prototype.toString.call(reqOptions.body).includes('Object')) {
		return reqOptions;
	}
	const formData = new FormData();
	for (const k of Object.keys(reqOptions.body)) {
		const v = (reqOptions.body as IDataObject)[k];
		if (k.endsWith('BINARY_PROPERTY_NAME')) {
			const fileField = k.replace('BINARY_PROPERTY_NAME', '');
			const binaryMeta = ctx.helpers.assertBinaryData(itemIndex, v as string);
			const contentType = binaryMeta.mimeType;
			let { fileName: filename, fileExtension } = binaryMeta;
			const binaryData: Buffer = await ctx.helpers.getBinaryDataBuffer(itemIndex, v as string);
			if (!fileExtension) fileExtension = extension(contentType) || '';
			const rewrite = UPLOAD_EXTENSION_REWRITES.get(fileExtension);
			if (rewrite) {
				const suffix = filename?.slice(-fileExtension.length - 1) ?? '';
				fileExtension = suffix.toLowerCase() === `.${fileExtension}` ? suffix.slice(1) : rewrite;
			}
			if (fileExtension)
				filename = filename?.replace(`.${fileExtension}`, '') + `.${fileExtension}`;
			formData.append(fileField, binaryData, { contentType, filename });
		} else {
			formData.append(k, JSON.stringify(v));
		}
	}
	reqOptions.headers = { ...reqOptions.headers, ...formData.getHeaders() };
	reqOptions.body = formData;
	return reqOptions as IHttpRequestOptions;
};
