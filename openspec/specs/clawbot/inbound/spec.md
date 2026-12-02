# clawbot/inbound Specification

## Purpose

定义 Wechat ClawBot Trigger 如何以长轮询接收绑定用户发给 ClawBot 的私聊消息并触发工作流，包括游标持久化、上下文令牌缓存、令牌失效、上下线通知与停用行为。

## Requirements

### Requirement: 长轮询接收消息
工作流激活后，Wechat ClawBot Trigger SHALL 持续以长轮询收取新消息，下一次等待时限采用服务端建议的 `longpolling_timeout_ms`。每条符合条件的消息 MUST 单独触发一次工作流执行，执行中只有该条消息一个 item。

#### Scenario: 收到一条消息
- **WHEN** 工作流已激活，用户在微信里给 ClawBot 发送「你好」
- **THEN** 工作流被触发一次，输出一个 item，其中文本为「你好」

#### Scenario: 一次收到多条消息
- **WHEN** 一次长轮询返回 3 条用户消息
- **THEN** 工作流按消息顺序被触发 3 次，每次只有对应的一条消息

#### Scenario: 长轮询超时
- **WHEN** 等待时限内没有新消息
- **THEN** Trigger 不触发工作流，并立即发起下一次长轮询

### Requirement: 输出原始消息
Trigger SHALL 原样输出接口返回的消息对象，包括 `from_user_id`、`context_token`、`create_time_ms`、`item_list` 等字段；语音的转写文本、引用消息 `ref_msg` 与媒体消息的元数据 MUST 保留在输出中。消息 ID 字段按 `clawbot/credentials` 的约定以字符串输出。开启「下载媒体」时，输出按 `clawbot/media` 的约定另外带有二进制数据，下载失败时 `json` 中另外带有 `media_download_error` 字段；接口返回的字段 MUST 保持不变。

#### Scenario: 文本消息
- **WHEN** 用户发送文本「查一下明天天气」
- **THEN** 输出 item 的 `item_list[0].type` 为 1，`item_list[0].text_item.text` 为「查一下明天天气」

#### Scenario: 语音消息
- **WHEN** 用户发送一条语音
- **THEN** 输出 item 的 `item_list[0].type` 为 3，`item_list[0].voice_item.text` 为微信返回的转写文本

#### Scenario: 引用消息
- **WHEN** 用户引用 bot 之前的一条回复并发送文本
- **THEN** 输出 item 中保留接口返回的 `ref_msg`，节点不尝试还原被引用的内容

#### Scenario: 开启下载媒体
- **WHEN** 「下载媒体」开启，用户发送一张图片
- **THEN** 输出 item 的 `json` 中接口返回的字段与未开启时相同，另外带有图片的二进制数据

### Requirement: 忽略 bot 自己的消息
Trigger SHALL 跳过 `message_type` 为 2（bot 发出）的消息，不为其触发工作流。

#### Scenario: bot 回复回流
- **WHEN** 长轮询返回一条 `message_type` 为 2 的消息
- **THEN** 工作流不被触发

### Requirement: 按消息类型过滤
Trigger SHALL 提供多选参数「消息类型」，可选文本、图片、语音、文件、视频，默认全选。消息的内容类型不在所选范围内时 MUST NOT 触发工作流。画布副标题 MUST 显示所选消息类型的中文名称。

#### Scenario: 只接收文本
- **WHEN** 「消息类型」只选择文本，用户发送一张图片
- **THEN** 工作流不被触发

#### Scenario: 副标题
- **WHEN** 「消息类型」选择文本与语音
- **THEN** 画布上 Trigger 下方显示所选的「文本」「语音」

### Requirement: 游标持久化
Trigger SHALL 把服务端返回的非空 `get_updates_buf` 原样保存在节点的工作流静态数据中，下一次长轮询原样回传。n8n 重启或工作流重新激活后 MUST 从已保存的游标继续收取；没有已保存的游标时以空字符串开始。

#### Scenario: 重新激活
- **WHEN** 工作流停用期间用户发送了一条消息，随后工作流重新激活
- **THEN** Trigger 以停用前保存的游标继续收取，按服务端返回的结果触发工作流

#### Scenario: 空游标
- **WHEN** 服务端返回的 `get_updates_buf` 为空字符串
- **THEN** 已保存的游标保持不变

### Requirement: 缓存上下文令牌
Trigger 每收到一条用户消息，SHALL 把该消息的 `context_token` 按所用凭证与 `from_user_id` 写入工作流的全局静态数据，覆盖该用户之前缓存的令牌，供同一工作流中的「消息」资源使用。

#### Scenario: 覆盖旧令牌
- **WHEN** 同一用户先后发送两条消息
- **THEN** 缓存中该用户的上下文令牌为第二条消息的 `context_token`

### Requirement: 令牌失效处理
长轮询返回 `ret` 或 `errcode` 为 -14 时，Trigger SHALL 报告一个说明需要在「登录」资源中重新扫码并更新凭证的错误，然后暂停收取一小时再重试；暂停期间工作流停用时 MUST 立即完成停用；凭证换上新的 bot_token 后，重新激活或测试的 Trigger MUST 立即恢复收取，不再等待原暂停期。

#### Scenario: 令牌失效
- **WHEN** 长轮询返回 `ret` 为 -14
- **THEN** n8n 记录一次 Trigger 错误，错误说明包含 -14 与重新扫码的提示，Trigger 在一小时内不再请求接口

#### Scenario: 暂停期间停用
- **WHEN** Trigger 处于令牌失效后的暂停期，用户停用工作流
- **THEN** 停用立即完成，不需要等待暂停结束

#### Scenario: 更新令牌后恢复
- **WHEN** Trigger 处于令牌失效后的暂停期，用户重新扫码并把新的 bot_token 填入凭证，再重新激活工作流
- **THEN** Trigger 立即开始长轮询，不等待原暂停期结束

### Requirement: 其他失败退避
长轮询遇到其他错误或网络失败时，Trigger SHALL 在 2 秒后重试；连续失败 3 次后 MUST 等待 30 秒再重试，并重新开始计数。这类失败 MUST 写入 n8n 日志，不触发工作流。

#### Scenario: 连续失败
- **WHEN** 长轮询连续 3 次返回 `ret` 不为 0 且不为 -14
- **THEN** Trigger 前两次失败后各等待 2 秒重试，第 3 次失败后等待 30 秒再重试

### Requirement: 上下线通知
Trigger 激活时 SHALL 通知服务端客户端已启动，停用时 SHALL 通知服务端客户端已停止。通知失败 MUST 只写入日志，不阻止激活或停用。

#### Scenario: 激活
- **WHEN** 用户激活包含 Trigger 的工作流
- **THEN** Trigger 先发送启动通知，再开始长轮询

#### Scenario: 通知失败
- **WHEN** 启动通知返回 HTTP 错误
- **THEN** 工作流仍然激活成功，Trigger 照常开始长轮询

### Requirement: 停用立即中断
工作流停用时，Trigger SHALL 立即取消正在等待的长轮询请求，停用后 MUST NOT 再触发工作流。

#### Scenario: 停用
- **WHEN** 长轮询请求正在等待服务端返回时用户停用工作流
- **THEN** 请求被取消，停用在数秒内完成，之后用户发送的消息不触发该工作流

### Requirement: 手动测试
用户在编辑器中测试 Trigger 时，Trigger SHALL 等待并输出下一条符合条件的消息。Trigger 说明 MUST 提示同一凭证只应由一个 Trigger 收取消息，手动测试或多个工作流同时收取时，同一条消息可能被每个 Trigger 各处理一次。

#### Scenario: 测试 Trigger
- **WHEN** 用户点击测试 Trigger，然后在微信里给 ClawBot 发送一条文本
- **THEN** 编辑器中显示该条消息的输出

### Requirement: 触发去重键
正式运行时，Trigger SHALL 在触发工作流的同时为每条带 `message_id` 的消息提供一个去重键，使支持去重键的 n8n 版本拒绝为同一条消息创建第二次执行。去重键 MUST 由工作流、Trigger 节点与 `message_id` 共同决定，长度不超过 255 个字符，且不包含令牌与用户标识的明文。n8n 不支持去重键时 MUST 照常触发。手动测试时 MUST NOT 提供去重键。

#### Scenario: 同一条消息再次下发
- **WHEN** 一条消息已经触发并创建了执行，n8n 在保存消息记录之前崩溃，重启后同一条消息再次下发
- **THEN** Trigger 以相同的去重键再次触发，n8n 不创建第二次执行

#### Scenario: 两个工作流使用同一凭证
- **WHEN** 两个工作流的 Trigger 用同一个凭证收到同一条消息
- **THEN** 两个 Trigger 提供的去重键不同，两个工作流各自触发一次

#### Scenario: 不支持去重键的 n8n
- **WHEN** 节点运行在不支持去重键的 n8n 版本上，收到一条消息
- **THEN** 工作流照常触发一次，没有报错

#### Scenario: 手动测试
- **WHEN** 正式运行已经为某条消息创建了执行，用户在编辑器中测试 Trigger 并收到同一条消息
- **THEN** 手动测试照常输出该消息
