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
	login: 'getLoginQrcode' | 'getQrcodeStatus';
	message: 'sendText' | 'sendMedia' | 'setTyping' | 'sendToolCallProgress';
};

export type IWechatClawBot = AllEntities<NodeMap>;
