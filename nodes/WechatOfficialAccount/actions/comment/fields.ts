import { INodeProperties } from 'n8n-workflow';

/** 留言管理各操作共用的「消息数据ID(msg_data_id)」参数。 */
export const msgDataIdProperty: INodeProperties = {
	displayName: '消息数据ID(msg_data_id)',
	name: 'msg_data_id',
	type: 'string',
	required: true,
	default: '',
	hint: '群发消息接口返回的 msg_data_id',
};

/** 留言管理各操作共用的「图文索引(index)」参数。 */
export const indexProperty: INodeProperties = {
	displayName: '图文索引(index)',
	name: 'index',
	type: 'number',
	default: 0,
	hint: '多图文消息中要操作的文章序号，从 0 开始，0 表示第一篇',
};

/** 针对单条留言的操作共用的「留言ID(user_comment_id)」参数。 */
export const userCommentIdProperty: INodeProperties = {
	displayName: '留言ID(user_comment_id)',
	name: 'user_comment_id',
	type: 'string',
	required: true,
	default: '',
	hint: '「获取文章留言列表」输出的 comment 中的 user_comment_id',
};

/** 定位文章的数值字段到参数显示名的映射。 */
export const articleIntegerLabels: Record<string, string> = {
	msg_data_id: msgDataIdProperty.displayName,
	index: indexProperty.displayName,
};

/** 定位单条留言的数值字段到参数显示名的映射。 */
export const commentIntegerLabels: Record<string, string> = {
	...articleIntegerLabels,
	user_comment_id: userCommentIdProperty.displayName,
};
