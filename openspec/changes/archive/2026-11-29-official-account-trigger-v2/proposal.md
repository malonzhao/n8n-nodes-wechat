# Proposal

## Why

Wechat OfficialAccount Trigger 与被动回复仍沿用首版实现，有以下问题：

- **超时重试**：POST 回调固定等待工作流应答。工作流一旦超过 5 秒（例如接入 AI 回复），微信会重试，同一条消息被执行多次；工作流报错时 n8n 返回 500，粉丝看到"该公众号暂时无法提供服务"。
- **输出结构随加密模式变化**：
  - 明文模式下，n8n 自带的 XML 解析会把连续空白压成一个空格（已实测：用户消息中的空行会丢失），所有值都是字符串；
  - 安全模式下，数字会被转成 number，导致 MsgId 丢精度；嵌套事件只保留第一个子元素。
- **校验不符合文档**：
  - 验签失败时抛异常，返回 500；
  - 安全模式下仍校验 `signature`，而文档要求只校验 `msg_signature`；
  - 不核对解密后的 AppID；
  - 节点配置与后台的加密模式不一致时，不报错，只静默输出空数据；
  - 后台的数据格式设为 JSON 时，Trigger 直接崩溃。
- **被动回复有缺陷**：
  - 按显示名称查找 Trigger，节点改名后失效；
  - 不求值 Trigger 参数中的表达式；
  - 音乐回复被写成了 `<Video>`；
  - 内容中出现 `]]>` 时没有转义；
  - 内容中的 `<`、`>` 被转义后原样显示给粉丝，例如粉丝看到的是 `&lt;`（变更 ① 的 v1 表征测试已按现状锁定）。

企业微信的 Trigger 与被动回复已经解决了同类问题。本变更以 light versioning 推出 Trigger v2，并重写主节点 v2 的被动回复。它依赖变更 ① `official-account-v2-executor`。

## What Changes

- **Trigger 改为 `version: [1, 2]`**：新添加的 Trigger 使用 v2；v1 的执行方式不变，webhook path 不变。
- **v2 新增「响应方式」**，可选「立即返回」（默认）或「被动回复」：
  - 立即返回：验签解密成功后立即以空响应应答微信，再执行工作流；
  - 被动回复：等待工作流中的「被动回复」操作生成应答。
- **v2 的验签与拒绝**：
  - 明文模式校验 `signature`；
  - 兼容模式与安全模式校验 `msg_signature`，然后解密，并核对 AppID 与凭证中的一致；
  - 以下情况都返回 403、写日志，不触发工作流：缺少签名参数、签名错误、配置的加密方式与请求不一致、请求体是 JSON、AppID 不一致。日志中说明原因和修正方法。
- **BREAKING（仅 v2）统一输出结构**：三种加密模式输出的结构相同，与 Wechat Work Trigger 一致：
  - 字段名小写；
  - 嵌套元素转为对象，重复元素转为数组；
  - MsgId 等超出安全整数范围的数字保留为字符串，其余整数转为数值；
  - 文本原样保留，不压缩空白。
- **v2 激活时校验配置**：Token 须为 3–32 位英文或数字；兼容模式与安全模式下，EncodingAESKey 须为 43 个字符。
- **v2 被动回复（主节点 v2）**，替换变更 ① 中的过渡实现：
  - 按节点类型查找唯一的上游 Trigger，并求值其参数中的表达式；
  - 上游 Trigger 为「立即返回」时报错，提示改为「被动回复」；上游是 v1 Trigger 时视为被动回复；
  - 只为第一个 item 应答；
  - 兼容模式与安全模式下，以主节点所选凭证中的 AppID 加密应答（n8n 不允许读取其他节点的凭证）；
  - 内容中的 `<`、`>`、`&` 原样送达粉丝，`]]>` 安全转义；
  - 所有报错带 itemIndex；
  - 输出回复内容，以及 `success`、`responded` 两个标识。
- **共享层修复（v1 也生效）**：音乐回复改为输出 `<Music>` 元素。
- **项目约定**：CLAUDE.md 中「公众号节点 v1 执行路径冻结」补充例外：只允许经立项的共享层缺陷修复（本变更的音乐回复、变更 ③ 的共享层修复），并在 README「节点版本」中列出；结构说明登记 `utils/CallbackParser.ts`、`utils/PassiveReply.ts`。
- **文案修正（两个版本都生效）**：Trigger 的说明、激活提示和 subtitle 改为描述公众号回调，不再出现 "Server-Sent Events"。
- **共用代码**：回调 XML 解析和被动回复的通用逻辑移到 `utils/`。Wechat Work 改为引用它们，除下一条外行为不变。
- **`]]>` 处理（真机验证后补充，两组节点都生效）**：
  - 接收：微信推送用户文本时不拆分其中的 `]]>`，原解析器会截断内容，后面有 `<` 或 `&` 时直接解析失败。改为容错解析，完整保留原文。
  - 回复：微信只读取元素的第一段内容，按 XML 标准拆成多段 CDATA 会被截断。含 `]]>` 的文本改用实体转义，不再使用 CDATA。

不在本次范围：
- 支持 JSON 数据格式。本次只做拒绝并给出提示；日后以新增参数的方式支持，不需要出 v3。
- 对微信重试做去重。
- 修复 v1 Trigger 明文模式下空白被压缩的问题，以及 v1 被动回复把 `<`、`>` 转义显示的问题。v1 执行路径冻结，在 README 中说明。
- 新增被动回复类型，以及调整被动回复参数结构。

## Capabilities

### New Capabilities
- `official-account/callback`：Wechat OfficialAccount Trigger 接收公众号推送的消息与事件，包括：
  - URL 验证、验签解密与 AppID 核对；
  - 回调内容的结构化；
  - 立即返回与被动回复两种应答方式；
  - 主节点「被动回复」操作的行为与前置条件。

### Modified Capabilities
- `wechat-work/callback`：改为引用共用代码；「回调内容解析」容错未拆分的 `]]>`，「被动回复消息」中含 `]]>` 的文本改用实体转义。

## Impact

- 代码：
  - 修改 `nodes/WechatOfficialAccount/WechatOfficialAccountTrigger.node.ts`、`nodes/WechatOfficialAccount/actions/response/*`；
  - `utils/` 新增回调解析与被动回复的共用模块；
  - `nodes/WechatWork/CallbackParser.ts`、`nodes/WechatWork/actions/response/index.ts` 改为引用共用模块。
- 测试：
  - 新增 `test/nodes/WechatOfficialAccount/trigger.test.ts`；
  - `test/nodes/WechatOfficialAccount/response.test.ts` 已由变更 ① 创建，本变更替换其中的过渡实现用例；
  - 新增 v1 音乐回复用例，变更 ① 的 `v1.test.ts`、`v1.supplement.test.ts` 不修改；
  - `test/helpers/fakeWebhookFunctions.ts` 支持 `rawBody` 与 `typeVersion`，`returnJsonArray` 与 n8n-core 对齐；
  - 企业微信现有测试全部通过；只有 `test/nodes/WechatWork/response.test.ts` 中锁定 `]]>` 拆分写法的一条用例按新规则修改。
- 文档：README 公众号「Trigger」「被动回复」与「节点版本」章节；CLAUDE.md 的结构说明与 v1 冻结条目。
- 外部依赖：无新增 npm 依赖。
- 发布：与变更 ①、③ 在 `feat/official-account-v2` 分支一起完成后，只合并一次 main。
