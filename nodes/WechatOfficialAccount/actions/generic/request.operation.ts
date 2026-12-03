import { createGenericApiOperation } from '../../../../utils/GenericApiOperation';
import {
	BASE_URL,
	NON_JSON_RESPONSE_MESSAGE,
	OFFICIAL_ACCOUNT_CREDENTIAL,
	officialAccountRequest,
} from '../../GenericFunctions';

/** 公众号「通用接口 - 调用接口」操作，只接受 JSON 响应。 */
const operation = createGenericApiOperation({
	optionDescription:
		'以 Wechat OfficialAccount API 凭证调用节点尚未覆盖的公众号服务端接口，自动附加 access_token',
	methodHint: 'POST 接口会真实修改公众号数据，建议先用测试号验证',
	examplePath: '/cgi-bin/ticket/getticket',
	baseURL: BASE_URL,
	mediaGuide: '下载文件请改用「素材管理」中的获取素材操作（获取临时素材 / 获取永久素材）',
	credentialType: OFFICIAL_ACCOUNT_CREDENTIAL,
	nonJsonResponseMessage: NON_JSON_RESPONSE_MESSAGE,
	request: officialAccountRequest,
});

export const { option, description, execute } = operation;
