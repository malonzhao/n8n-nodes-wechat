# Proposal

## Why

公众号节点仍沿用首版的执行方式，存在以下问题：
- 无论输入多少个 item，只按第 0 个 item 发一次请求。
- 不判定 errcode：接口报错时节点仍显示成功，错误 JSON 被当作正常输出。
- 没有 pairedItem，也不支持「出错时继续」。
- access_token 失效后不会重放请求。公众号普通版 access_token 只要被同一 AppID 的其他系统重新获取就会作废，接口返回 40001，节点会一直失败，直到缓存过期。
- 凭证测试规则从不生效，测不出 IP 白名单之类的问题。

企业微信节点已经有一套经过验证的执行器，上一个变更把公众号的对齐明确列为后续工作。本次把这套执行器抽出来两边共用，并以 light versioning 推出公众号节点 v2，v1 工作流不受影响。

## What Changes

- **抽出共用执行器**，放到 `utils/`。
  - 承担的工作：逐项执行、errcode 判定与排查提示、token 失效刷新后重放一次、出错时继续、pairedItem、剔除空的可选字段、附件响应转二进制、游标分页。
  - 由各节点配置的部分：产品名、需要重放的 errcode、资源与凭证的映射、提示表、Custom API Call 文案。
  - Wechat Work 节点改为调用它，对外行为不变。
- **Wechat OfficialAccount 节点改为 `version: [1, 2]`**，新建的节点默认使用 v2。
  - v1 的执行路径保持不变。
  - **BREAKING（仅 v2）**：
    - 每个输入 item 各发一次请求。
    - errcode 不为 0 时该 item 失败，错误信息包含 errcode、errmsg 与排查提示。
    - 支持「出错时继续」，输出带 pairedItem。
    - 空的可选字段不再发送。
  - v2 在接口返回 40001、40014、42001 时，刷新 access_token 并重放一次。
  - v2 中，「发送模板消息」的「模板内容」也接受表达式直接返回的对象。
- **Wechat OfficialAccount API 凭证**（v1、v2 都生效）：
  - 改用稳定版接口 `/cgi-bin/stable_token` 获取 access_token。它签发的 token 与普通版接口的相互隔离，不会被其他系统顶掉。
  - 获取失败时，错误信息包含 errcode 与 errmsg。
  - 凭证测试在 IP 不在白名单（40164）时判为失败，并提示配置 IP 白名单。
- **新增资源「通用接口」及操作「调用接口」**（仅 v2）：以公众号凭证调用节点尚未覆盖的接口，例如群发、二维码、数据统计。约束与企业微信的同名资源一致：
  - 自动附加并刷新 access_token；
  - 拒绝绝对 URL，也拒绝自行填写的 access_token；
  - 只接受 JSON 响应。
- **v2 中选中 Custom API Call 时给出明确的中文报错**：接口类资源引导到「通用接口 - 调用接口」，被动回复资源说明不支持。v1 不变。
- **文档**：更新 README 的公众号章节，更新项目 CLAUDE.md 中公众号相关的约定与 lint 豁免说明。

不在本次范围：
- Trigger 与被动回复的行为调整，由变更 ② `official-account-trigger-v2` 负责。本变更中，v2 的被动回复暂时沿用 v1 的实现。
- 操作层的修整，由变更 ③ 负责，包括：
  - 列表接口的「返回全部」（offset/count、openid 等分页方式）；
  - 请求方法、参数类型与默认值的修正；
  - 文案规范化。
- 重排参数结构，例如把可选字段收进「选项」。v1 与 v2 共用同一份参数定义，v2 只新增参数。
- v1 执行路径的任何变化。

## Capabilities

### New Capabilities
- `official-account/credentials`：公众号凭证、access_token 的获取缓存与失效重放、凭证测试，以及公众号节点的版本划分与 v2 统一的逐项执行、报错约定。
- `official-account/generic-api`：以公众号凭证调用节点尚未覆盖的公众号服务端接口，以及在节点中选中「Custom API Call」时的引导与报错。

### Modified Capabilities
- `wechat-work/credentials`：「跨节点凭证隔离」中"公众号节点的对外行为 MUST 保持不变"一句，改为只约束公众号节点 v1 的执行行为。

## Impact

- 代码：
  - 新增 `utils/` 下的共用执行器；
  - `nodes/WechatWork/GenericFunctions.ts` 改为基于共用执行器实现，现有导出保持不变；
  - 修改 `nodes/WechatOfficialAccount/WechatOfficialAccount.node.ts`、`GenericFunctions.ts`、`WechatOfficialAccount.type.ts`、`actions/index.ts`、`actions/template/sendTemplateMessage.operation.ts`；
  - 新增 `nodes/WechatOfficialAccount/actions/generic/`；
  - 修改 `credentials/WechatOfficialAccountApi.credentials.ts`。
- 测试：
  - 新增 `test/nodes/WechatOfficialAccount/`；
  - `test/helpers/fakeExecuteFunctions.ts` 支持指定 typeVersion；
  - 企业微信现有测试全部通过，作为抽取执行器的回归。
- 文档：`README.md`、`CLAUDE.md`。
- 外部依赖：公众号服务端 API（`https://api.weixin.qq.com`），不新增 npm 依赖。
- 发布：push 到 main 会自动发版，所以本变更与变更 ②、③ 都提交到同一个 feature 分支，全部完成后只合并一次 main。v1 继续保留，对 npm 包而言不是破坏性变更，按 `feat` 升级 minor 版本，提交主题不得含 `BREAKING CHANGE`。
