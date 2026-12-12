import { AllEntities } from 'n8n-workflow';

export type {
	Operation,
	OperationExecute,
	OperationResult,
	Pagination,
	RequestBuilder,
	Resource,
} from '../../utils/WechatExecutor';

type NodeMap = {
	messagePush: 'sendMessage';
	message: 'sendAppMessage' | 'recallAppMessage';
	media: 'uploadTempMedia' | 'uploadImage' | 'getTempMedia';
	customer:
		| 'getFollowUserList'
		| 'getCustomerList'
		| 'getCustomerDetail'
		| 'batchGetCustomerDetail'
		| 'updateCustomerRemark'
		| 'getGroupChatList'
		| 'getGroupChatDetail';
	generic: 'request';
	response: 'respondText' | 'respondImage' | 'respondVoice' | 'respondVideo' | 'respondNews';
};

export type IWechatWeCom = AllEntities<NodeMap>;
