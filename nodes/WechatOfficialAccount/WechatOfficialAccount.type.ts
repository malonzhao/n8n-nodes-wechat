import { AllEntities, IExecuteFunctions, INodeExecutionData } from 'n8n-workflow';
import {
	Operation as SharedOperation,
	Resource as SharedResource,
} from '../../utils/WechatExecutor';

export type {
	OperationExecute,
	OperationResult,
	Pagination,
	RequestBuilder,
} from '../../utils/WechatExecutor';

/** v1 执行路径使用的执行函数，只处理第 0 个输入 item。 */
export type LegacyExecute = (ctx: IExecuteFunctions) => Promise<INodeExecutionData[][]>;

/** 公众号资源模块的导出，可带 v1 执行路径使用的 legacyExecute。 */
export interface Resource extends SharedResource {
	legacyExecute?: LegacyExecute;
}

/** 公众号操作模块的导出，可带 v1 执行路径使用的 legacyExecute。 */
export interface Operation extends SharedOperation {
	legacyExecute?: LegacyExecute;
}

type NodeMap = {
	comment:
		| 'openArticleComment'
		| 'closeComment'
		| 'deleteComment'
		| 'listComment'
		| 'electComment'
		| 'unelectComment'
		| 'replyComment'
		| 'deleteReplyComment';

	customerService:
		| 'createSession'
		| 'closeSession'
		| 'getSession'
		| 'getSessionList'
		| 'getWaitingList'
		| 'setSessionTyping'
		| 'sendMessage'
		| 'getMessageList'
		| 'createAccount'
		| 'updateAccount'
		| 'deleteAccount'
		| 'getAccounts'
		| 'getOnlineAccounts'
		| 'bindAccount';

	draft:
		| 'switchDraft'
		| 'createDraft'
		| 'getDraft'
		| 'updateDraft'
		| 'deleteDraft'
		| 'batchGetDraft'
		| 'countDraft'
		| 'getProductionDom';

	generic: 'request';

	material:
		| 'createMaterial'
		| 'getMaterial'
		| 'deleteMaterial'
		| 'getHDVoice'
		| 'batchGetMaterial'
		| 'getMaterialCount'
		| 'uploadImage'
		| 'getMedia'
		| 'uploadTempMedia';

	menu:
		| 'createConditionalMenu'
		| 'deleteConditionalMenu'
		| 'createCustomMenu'
		| 'deleteCustomMenu'
		| 'getCustomMenu'
		| 'getCustomMenuInfo'
		| 'tryMatchMenu';

	publish:
		| 'getPublish'
		| 'getPublishArticle'
		| 'batchGetPublish'
		| 'draftPublish'
		| 'deletePublish';

	response:
		| 'respondText'
		| 'respondImage'
		| 'respondVoice'
		| 'respondVideo'
		| 'respondMusic'
		| 'respondNews';

	template:
		| 'createTemplate'
		| 'deleteTemplate'
		| 'getAllTemplates'
		| 'getIndustry'
		| 'queryBlockTmplMsg'
		| 'sendTemplateMessage'
		| 'setIndustry';

	user:
		| 'getFans'
		| 'getUserInfo'
		| 'batchGetUserInfo'
		| 'updateRemark'
		| 'getBlacklist'
		| 'batchBlacklist'
		| 'batchUnblacklist'
		| 'createTag'
		| 'updateTag'
		| 'deleteTag'
		| 'getTags'
		| 'batchTagging'
		| 'batchUntagging'
		| 'getTagFans'
		| 'getTagIdList';
};

export type IWechatOfficialAccount = AllEntities<NodeMap>;
