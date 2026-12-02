# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
