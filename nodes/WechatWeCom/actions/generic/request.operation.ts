import { createGenericApiOperation } from '../../../../utils/GenericApiOperation';
import {
	API_CREDENTIAL,
	BASE_URL,
	NON_JSON_RESPONSE_MESSAGE,
	wechatWeComRequest,
} from '../../GenericFunctions';

/** 企业微信「通用接口 - 调用接口」操作，只接受 JSON 响应。 */
const operation = createGenericApiOperation({
	optionDescription:
		'以 Wechat WeCom API 凭证调用节点尚未覆盖的企业微信服务端接口，自动附加 access_token',
	methodHint: 'POST 接口会真实修改企业数据，建议先在测试企业中验证',
	examplePath: '/cgi-bin/user/get',
	baseURL: BASE_URL,
	mediaGuide: '下载临时素材请改用「素材管理 - 获取临时素材」',
	credentialType: API_CREDENTIAL,
	nonJsonResponseMessage: NON_JSON_RESPONSE_MESSAGE,
	request: wechatWeComRequest,
});

export const { option, description, execute } = operation;
