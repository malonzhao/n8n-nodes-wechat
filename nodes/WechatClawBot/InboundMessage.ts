import { IDataObject, INodePropertyOptions } from 'n8n-workflow';

/** 「消息类型」的选项。 */
export const MESSAGE_TYPE_OPTIONS: INodePropertyOptions[] = [
	{ name: '文本', value: 'text' },
	{ name: '图片', value: 'image' },
	{ name: '语音', value: 'voice' },
	{ name: '文件', value: 'file' },
	{ name: '视频', value: 'video' },
];

/** 消息内容项 type 到「消息类型」取值的映射。 */
export const ITEM_TYPE_VALUES: Record<number, string> = {
	1: 'text',
	2: 'image',
	3: 'voice',
	4: 'file',
	5: 'video',
};

/** 「消息类型」取值到中文名的映射，用于副标题。 */
export const MESSAGE_TYPE_NAMES = Object.fromEntries(
	MESSAGE_TYPE_OPTIONS.map((option) => [option.value, option.name]),
);

/** 返回消息的 message_id 字符串，没有时返回空字符串。 */
export const messageIdOf = (message: IDataObject): string => {
	const id = message.message_id;
	return typeof id === 'string' || typeof id === 'number' ? String(id) : '';
};
