import { IExecuteFunctions, IHttpRequestOptions, NodeOperationError } from 'n8n-workflow';
import { buildUploadOptions } from './Helpers';
import { isPlainObject } from './ExecutorRequest';
import { Operation, RequestOptionsSource } from './ExecutorTypes';

/** 声明式请求体中表示上传二进制字段的键名后缀。 */
export const BINARY_PROPERTY_SUFFIX = 'BINARY_PROPERTY_NAME';

/** 上传操作中「二进制字段」参数的显示名。 */
export const BINARY_FIELD_LABEL = '二进制字段';

/** 请求体含二进制字段时返回每次调用都重新构造 multipart 请求的函数，否则原样返回请求选项。 */
export const toUploadSource = (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	itemIndex: number,
): RequestOptionsSource => {
	const { body } = options;
	if (!isPlainObject(body) || !Object.keys(body).some((k) => k.endsWith(BINARY_PROPERTY_SUFFIX))) {
		return options;
	}
	return () => buildUploadOptions(ctx, { ...options, body: { ...body } }, itemIndex);
};

/** 请求体中的二进制字段名为空，或输入 item 中没有该字段的二进制数据时抛出 NodeOperationError，值为二进制数据对象时不校验。 */
export const assertUploadBinary = (
	ctx: IExecuteFunctions,
	options: IHttpRequestOptions,
	itemIndex: number,
): void => {
	const { body } = options;
	if (!isPlainObject(body)) return;
	const binary = ctx.getInputData()[itemIndex]?.binary ?? {};
	for (const [key, value] of Object.entries(body)) {
		if (!key.endsWith(BINARY_PROPERTY_SUFFIX) || isPlainObject(value)) continue;
		const field = value === undefined || value === null ? '' : String(value);
		if (!field) {
			throw new NodeOperationError(ctx.getNode(), `「${BINARY_FIELD_LABEL}」不能为空`, {
				itemIndex,
				description: `请在「${BINARY_FIELD_LABEL}」中填写输入 item 里存放要上传文件的二进制字段名，默认为 data`,
			});
		}
		if (!binary[field]) {
			throw new NodeOperationError(
				ctx.getNode(),
				`输入 item 中没有「${BINARY_FIELD_LABEL}」指定的二进制数据：${field}`,
				{
					itemIndex,
					description: `请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「${BINARY_FIELD_LABEL}」`,
				},
			);
		}
	}
};

/** 把 routing 模板中声明、但因值为空被剔除的二进制键以空串补回请求体，供上传前校验使用。 */
export const withDeclaredBinaryKeys = (
	operation: Operation,
	options: IHttpRequestOptions,
): IHttpRequestOptions => {
	const template = operation.option.routing?.request?.body;
	const { body } = options;
	if (!isPlainObject(template) || !isPlainObject(body)) return options;
	const missing = Object.keys(template).filter(
		(key) => key.endsWith(BINARY_PROPERTY_SUFFIX) && !(key in body),
	);
	if (!missing.length) return options;
	return { ...options, body: { ...body, ...Object.fromEntries(missing.map((key) => [key, ''])) } };
};
