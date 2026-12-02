# Spec Delta

## Purpose

定义 Wechat ClawBot 节点「消息」资源如何向绑定用户发送文本、设置输入状态与发送工具调用进度，以及接收方与上下文令牌的取值规则，让工作流既能回复 Trigger 收到的消息，也能主动给用户发消息。

## ADDED Requirements

### Requirement: 发送文本消息

「发送文本消息」操作 SHALL 以 bot 身份向接收方发送 `文本内容(text)`：每条消息 `message_type` 为 2、`message_state` 为 2，带有每条消息各自生成的唯一 `client_id`，`item_list` 只含一个文本项。操作 MUST 为每条发出的消息输出一个 item，内容为接口的原始响应。

#### Scenario: 回复文本

- **WHEN** 用户填写接收方、上下文令牌与文本「明天晴」，执行「发送文本消息」
- **THEN** 请求体的 `msg` 包含该接收方、上下文令牌，以及一个 `type` 为 1、`text_item.text` 为「明天晴」的项

#### Scenario: 文本为空

- **WHEN** `文本内容(text)` 为空
- **THEN** 节点报错并指明 `文本内容(text)`，不发出请求

#### Scenario: 运行ID

- **WHEN** 用户在选项中填写 `运行ID(run_id)`
- **THEN** 请求体的 `msg.run_id` 为所填的值；未填写时请求体不包含 `run_id`

### Requirement: 长文本拆分

文本超过 4000 个字符时，「发送文本消息」SHALL 按原顺序拆成多条依次发送，每条不超过 4000 个字符，且不拆开同一个字符。选项「自动拆分长文本」默认开启；关闭时 MUST 原样发送整段文本。

#### Scenario: 拆分

- **WHEN** 文本有 9000 个字符，「自动拆分长文本」开启
- **THEN** 节点依次发出 3 条消息，长度分别为 4000、4000、1000 个字符，输出 3 个 item，都关联到同一个输入 item

#### Scenario: emoji 位于边界

- **WHEN** 第 4000 个字符位置恰好是一个由两个 UTF-16 码元组成的 emoji
- **THEN** 该 emoji 完整地出现在某一条消息中，没有被拆成两半

### Requirement: 接收方取值

「消息」资源中的接收方参数（发送类操作的 `接收方(to_user_id)`，「设置输入状态」的 `用户ID(ilink_user_id)`）SHALL 按以下顺序取值：参数填写时使用所填的值；留空时使用本次执行上游唯一的 Wechat ClawBot Trigger 所输出消息的 `from_user_id`；仍然没有时使用凭证中的 `扫码用户ID(ilink_user_id)`。三者都没有时 MUST 报错，错误信息同时指明该接收方参数与凭证字段，且不发出请求。

#### Scenario: 回复 Trigger 消息

- **WHEN** 工作流为 Wechat ClawBot Trigger 接 AI Agent 再接「发送文本消息」，接收方留空
- **THEN** 消息发给触发本次执行的那条消息的 `from_user_id`

#### Scenario: 留空使用凭证

- **WHEN** 由定时触发器触发「发送文本消息」，接收方留空，凭证中的扫码用户ID 为 `user_a@im.wechat`
- **THEN** 消息发给 `user_a@im.wechat`

#### Scenario: 都为空

- **WHEN** 接收方留空，上游没有 Wechat ClawBot Trigger，凭证中也没有扫码用户ID
- **THEN** 节点报错并指明 `接收方(to_user_id)` 与 `扫码用户ID(ilink_user_id)`

### Requirement: 上下文令牌取值

「消息」资源的 `上下文令牌(context_token)` SHALL 按以下顺序取值：参数填写时使用所填的值；留空时，若本次执行上游唯一的 Wechat ClawBot Trigger 输出的消息来自同一接收方，使用该消息的 `context_token`；否则使用同一工作流中 Trigger 为同一凭证、同一接收方缓存的令牌；仍然没有时请求不携带上下文令牌。

#### Scenario: 手动填写

- **WHEN** 上下文令牌参数填写为某个值
- **THEN** 请求携带所填的值，不读取上游 Trigger 与缓存

#### Scenario: 回复 Trigger 消息

- **WHEN** 工作流为 Wechat ClawBot Trigger 接 AI Agent 再接「发送文本消息」，接收方与上下文令牌都留空
- **THEN** 请求携带触发本次执行的那条消息的 `context_token`，即使工作流缓存中保存的是更早的令牌

#### Scenario: 同一工作流中主动发送

- **WHEN** 同一工作流中有 Wechat ClawBot Trigger 与定时触发器，用户此前给 ClawBot 发过消息，定时触发器触发「发送文本消息」且上下文令牌留空
- **THEN** 请求携带 Trigger 为该用户缓存的最近一个上下文令牌

#### Scenario: 没有可用令牌

- **WHEN** 上下文令牌留空，且工作流中没有该用户的缓存令牌
- **THEN** 请求不携带上下文令牌；服务端返回错误时节点按接口错误报错；`上下文令牌(context_token)` 的提示 MUST 说明：用户在本次绑定后没有给 ClawBot 发过消息时，接口可能返回成功但消息不会送达

### Requirement: 设置输入状态

「设置输入状态」操作 SHALL 先为 `用户ID(ilink_user_id)` 获取输入状态凭据，再按 `状态(status)` 设置「正在输入」或「取消输入」，并输出设置接口的原始响应。获取凭据失败时 MUST 按接口错误报错，且不再调用设置接口。

#### Scenario: 显示正在输入

- **WHEN** 用户选择状态「正在输入」并执行
- **THEN** 节点先获取该用户的输入状态凭据，再以 `status` 为 1 调用设置接口

#### Scenario: 取消输入

- **WHEN** 用户选择状态「取消输入」并执行
- **THEN** 设置接口请求中的 `status` 为 2

#### Scenario: 获取凭据失败

- **WHEN** 获取输入状态凭据的接口返回 `ret` 不为 0
- **THEN** 节点报错，错误信息包含返回的 `ret` 与 `errmsg`，不调用设置接口

### Requirement: 发送工具调用进度

「发送工具调用进度」操作 SHALL 按「进度类型」发送一条工具调用开始（`type` 为 11，含 `tool_name` 与可选的 `tool_call_id`）或工具调用结束（`type` 为 12，另含 `status`）消息。结束时的 `调用结果(status)` 可选成功、失败、已阻止，分别对应 `completed`、`failed`、`blocked`。

#### Scenario: 开始调用工具

- **WHEN** 用户选择进度类型「开始」，工具名称为「天气查询」
- **THEN** 请求体 `item_list` 中只有一个 `type` 为 11 的项，`tool_call_start_item.tool_name` 为「天气查询」

#### Scenario: 调用结束

- **WHEN** 用户选择进度类型「结束」，调用结果为「失败」
- **THEN** 请求体 `item_list` 中只有一个 `type` 为 12 的项，`tool_call_result_item.status` 为 `failed`

#### Scenario: 关联同一次运行

- **WHEN** 开始、结束与最终文本回复填写了相同的 `运行ID(run_id)`
- **THEN** 三个请求的 `msg.run_id` 相同
