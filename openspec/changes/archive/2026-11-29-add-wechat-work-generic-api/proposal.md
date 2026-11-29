# Proposal

## Why

Wechat Work 节点只覆盖了消息推送、应用消息、素材、客户联系几类接口，用户需要调用通讯录、审批等未覆盖的接口时没有可靠的途径。n8n 会给凭证定义了 `authenticate` 的节点自动注入「Custom API Call」选项，并引导用户改用 HTTP Request 节点。这条路有两个问题：
- 在本节点中执行该选项时，报错笼统，例如 `Could not get parameter "operation"`。
- HTTP Request 只在 HTTP 401 时刷新凭证，而企业微信 token 过期返回的是 HTTP 200 加 errcode 42001。所以配 Wechat Work API 凭证使用约 2 小时后，会持续失败。

## What Changes

- **新增资源「通用接口」**，包含操作「调用接口」，以 Wechat Work API 凭证调用任意企业微信服务端接口：
  - 请求：方法为 GET 或 POST；填写以 `/` 开头的接口路径、查询参数，POST 时还可以填写 JSON 请求体。节点自动附加 access_token。
  - 复用现有执行器：token 缓存、40014/42001 刷新后重放一次、errcode 判定与提示、逐项执行、出错时继续，并遵循 n8n 的代理设置。
  - 安全：拒绝绝对 URL，以及在路径或查询参数中自行填写 access_token，避免 token 被发往其他域名或被静默覆盖。
  - 响应：只接受 JSON。返回文件或非 JSON 内容时报错，并提示改用「素材管理」。
- **在本节点中执行「Custom API Call」时给出明确的中文报错**，不论它是在资源还是操作中选中的：
  - 使用 Wechat Work API 凭证的资源，指向「通用接口 - 调用接口」；
  - 消息推送资源，指向 HTTP Request 节点及 Wechat Work Message Push API 凭证；
  - 被动回复资源，说明不支持。
- **errcode 提示补充**：通用接口返回 48002 时，提示确认凭证的 Secret 是否有该接口的权限。
- **README 新增「通用接口」章节**，说明：
  - 用法与限制；
  - 不同接口需要对应权限的 Secret 或可信 IP；
  - 通过 Custom API Call / HTTP Request 使用 Wechat Work API 凭证时，token 过期后不会自动刷新的限制。

不在本次范围：
- multipart 上传与二进制下载（已由「素材管理」覆盖）；
- 分页与「返回全部」；
- 隐藏 Custom API Call 选项；
- 在凭证内就地刷新 token；
- 公众号节点的同类问题（另开变更）。

## Capabilities

### New Capabilities
- `wechat-work/generic-api`: 以 Wechat Work API 凭证调用节点尚未覆盖的任意企业微信服务端接口，以及在节点中选中 n8n 注入的「Custom API Call」时的引导与报错。

### Modified Capabilities
（无。「按资源选择凭证」中「其余资源只要求 Wechat Work API 凭证」已覆盖新资源，逐项执行与 errcode 判定的约定也直接适用。）

## Impact

- 代码：
  - 新增 `nodes/WechatWork/actions/generic/`；
  - 修改 `nodes/WechatWork/actions/index.ts`、`nodes/WechatWork/WechatWork.node.ts`（资源列表、凭证的 displayOptions）、`nodes/WechatWork/WechatWork.type.ts`；
  - 修改 `nodes/WechatWork/GenericFunctions.ts`：资源到凭证的映射、Custom API Call 的识别与报错、errcode 提示表支持同一 errcode 按来源给出不同提示、非 JSON 响应的处理。
- 测试：在 `test/nodes/WechatWork/` 下新增通用接口与 Custom API Call 的用例。
- 文档：`README.md`。
- 外部依赖：企业微信服务端 API（`https://qyapi.weixin.qq.com`），不新增 npm 依赖。
- 版本：不手动修改，合并后由 CI 按 `feat` 提交自动升级 minor 版本。
