# Proposal

## Why

本包目前只支持微信公众号/服务号，README 已将"新增企业微信支持"列为下一步；当前分支虽有企业微信节点骨架，但存在阻断问题：`HttpRequest` 单例导致公众号与企业微信节点在同一 n8n 进程内互相串用凭证与 baseURL，Trigger 的 POST 回调验签必然失败，群机器人（企业微信 v4.1.41 起更名为「消息推送」）被迫走 corpid/secret 鉴权且 key 明文落在工作流里。需要在首个版本里把企业微信最常用的四类自动化场景（消息推送、接收消息与事件、应用消息、客户联系）做成可用、可验证的能力。

## What Changes

- 新增两种凭证：`wechatWorkApi`（corpid、corpsecret、可选 agentid，自动获取并缓存 access_token）与 `wechatWorkMessagePushApi`（消息推送 key，可直接粘贴完整 Webhook 地址，提供不发出消息的凭证测试）；Wechat Work 节点按资源自动选择所需凭证。
- 去掉 `utils/HttpRequest` 的进程级单例，每次执行使用独立的请求客户端，保证公众号与企业微信节点互不干扰（公众号节点对外行为不变）。
- 企业微信节点采用新的执行语义：逐个输入 item 执行；`errcode` 不为 0 视为失败并支持"出错时继续"；access_token 提前失效（40014/42001）时自动刷新并重试一次。公众号节点保持现状。
- 新增资源「消息推送（原群机器人）」：文本（含 @ 成员/手机号）、Markdown、MarkdownV2、图片（由二进制自动计算 base64 与 md5）、图文、文件与语音（可传二进制自动上传或直接填 media_id）、模板卡片；资源、操作、凭证与提示统一使用企业微信现行的「消息推送」名称，key 无效（93000）时给出核对提示。
- 重写 Wechat Work Trigger：修复 POST 验签；aesKey 必填；可选校验 receiveid；递归解析嵌套 XML；新增「响应方式」开关，默认立即返回空串避免企业微信重试，可切换为由「被动回复」操作在 5 秒内返回加密 XML；说明中注明只接收自建应用回调，不支持智能机器人 API 模式。
- 新增资源「被动回复」：文本、图片、语音、视频、图文。
- 新增资源「应用消息」：文本、Markdown、图片、语音、视频、文件、文本卡片、图文、模板卡片，以及撤回应用消息。
- 新增资源「素材管理」：上传临时素材、上传图片、获取临时素材（以二进制输出）。
- 完善资源「客户联系」：配置了客户联系功能的成员列表、客户列表、客户详情、批量获取客户详情、修改客户备注、客户群列表、客户群详情；列表类操作提供「返回全部」自动分页。
- 显式引入 jest 并新增 `npm test`，为验签、加解密、回调解析、消息推送图片编码、errcode 与 token 重试等逻辑补单元测试。
- README 增加企业微信章节；版本号由 CI 按 `feat` 提交自动升至 1.1.0。

不在本次范围：智能机器人（含 API 模式的长连接与 URL 回调，它与消息推送、自建应用回调是不同的产品）、通讯录、微信客服、审批等办公类接口；公众号节点执行语义对齐；公众号凭证测试规则的修正（现有 `errcode: 0` 规则拦不住测试接口本身返回的错误，例如 IP 白名单问题）。

## Capabilities

### New Capabilities
- `wechat-work/credentials`: 企业微信凭证类型、access_token 获取缓存与失效重试、跨节点凭证隔离，以及企业微信节点通用的调用与报错约定。
- `wechat-work/message-push`: 通过内部群聊中「消息推送」（原群机器人）的 Webhook key 向该群推送各类消息。
- `wechat-work/callback`: 接收企业微信回调（URL 验证、验签解密、事件解析）、响应方式选择与被动回复。
- `wechat-work/app-message`: 以自建应用身份发送、撤回应用消息，以及应用消息依赖的素材上传与获取。
- `wechat-work/external-contact`: 客户联系中的客户与客户群查询及客户备注维护。

### Modified Capabilities
（无）

## Impact

- 代码：`credentials/WechatWorkApi.credentials.ts`、新增 `credentials/WechatWorkMessagePushApi.credentials.ts`、`nodes/WechatWork/**`、`utils/HttpRequest.ts`、`utils/WechatCrypto.ts`（增加 receiveid 校验能力，原有方法签名与行为保持兼容）、`nodes/WechatOfficialAccount/GenericFunctions.ts`（适配非单例客户端）。
- 配置：`package.json` 登记新凭证、新增 `test` 脚本、`devDependencies` 增加 `jest`，同步 `package-lock.json`；版本号不手动修改，合并后由 CI 升至 1.1.0。
- 外部依赖：企业微信服务端 API（`https://qyapi.weixin.qq.com`）；使用者需在企业微信后台为自建应用配置可信 IP，否则接口返回 60020。
- 文档：`README.md`。
