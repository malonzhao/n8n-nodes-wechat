# Spec Delta

## Purpose

定义 ClawBot 节点使用的凭证、调用 iLink Bot 接口时的鉴权与公共元数据、凭证测试，以及 ClawBot 节点统一的逐项执行、错误判定与消息 ID 输出约定。

## ADDED Requirements

### Requirement: 凭证字段

系统 SHALL 提供 `Wechat ClawBot API` 凭证，包含：必填且以密码框录入的 `Bot令牌(bot_token)`；默认值为 `https://ilinkai.weixin.qq.com` 的 `接口地址(baseurl)`；可选的 `扫码用户ID(ilink_user_id)`；可选的 `插件版本(channel_version)` 与 `Bot标识(bot_agent)`。字段提示 MUST 写明这些值来自「登录」资源中「查询扫码状态」的输出。

#### Scenario: 录入凭证

- **WHEN** 用户新建 `Wechat ClawBot API` 凭证
- **THEN** 表单展示上述五个字段，`Bot令牌(bot_token)` 以密码框显示，`接口地址(baseurl)` 预填默认地址，其余三个字段可以留空

#### Scenario: 缺少令牌

- **WHEN** 用户未填写 `Bot令牌(bot_token)` 就保存凭证
- **THEN** 表单阻止保存并提示该字段必填

### Requirement: 请求鉴权与公共元数据

使用凭证的每个 Bot 接口请求 SHALL 发往凭证中的接口地址，携带 `Authorization: Bearer <bot_token>`、`AuthorizationType: ilink_bot_token`、每次请求随机生成的 `X-WECHAT-UIN`、`iLink-App-Id` 与 `iLink-App-ClientVersion` 请求头，请求体 MUST 包含 `base_info.channel_version` 与 `base_info.bot_agent`。

#### Scenario: 默认版本声明

- **WHEN** 凭证中 `插件版本(channel_version)` 与 `Bot标识(bot_agent)` 均留空，节点发送一条文本消息
- **THEN** 请求体中的 `base_info.channel_version` 以官方插件的三段版本号开头、并以后缀标明本包，`base_info.bot_agent` 为标明本包的 `名称/版本` 形式

#### Scenario: 覆盖版本声明

- **WHEN** 用户在凭证中把 `插件版本(channel_version)` 填为 `2.5.0/n8n-nodes-wechat`
- **THEN** 请求体中的 `base_info.channel_version` 为 `2.5.0/n8n-nodes-wechat`，`iLink-App-ClientVersion` 按 2.5.0 编码

#### Scenario: 随机 UIN

- **WHEN** 节点连续发出两个 Bot 接口请求
- **THEN** 两个请求的 `X-WECHAT-UIN` 都是随机 uint32 十进制字符串的 base64 编码，且彼此独立生成

#### Scenario: 自定义接口地址

- **WHEN** 凭证中的 `接口地址(baseurl)` 为扫码结果返回的另一个地址
- **THEN** 使用该凭证的 Bot 接口请求都发往这个地址

### Requirement: 凭证测试

系统 SHALL 为 `Wechat ClawBot API` 凭证提供测试功能，调用一个只读接口判定 bot_token 是否可用。测试 MUST NOT 调用收取消息的接口，MUST NOT 向用户发出任何消息，并且在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 令牌可用

- **WHEN** 用户填写有效的 bot_token 并点击测试
- **THEN** 界面提示凭证可用，微信中没有出现新消息，Trigger 随后仍能收到测试期间用户发出的消息

#### Scenario: 令牌失效

- **WHEN** 用户填写已失效的 bot_token 并点击测试，接口返回 -14
- **THEN** 界面提示测试失败，说明令牌已失效，需要在「登录」资源中重新扫码

### Requirement: 按资源选择凭证

Wechat ClawBot 节点 SHALL 根据所选资源要求凭证：「登录」资源不要求凭证，「消息」资源要求 `Wechat ClawBot API` 凭证。

#### Scenario: 选择登录资源

- **WHEN** 用户在 Wechat ClawBot 节点中选择「登录」
- **THEN** 节点不显示也不要求凭证

#### Scenario: 选择消息资源

- **WHEN** 用户选择「消息」
- **THEN** 节点显示并要求 `Wechat ClawBot API` 凭证

### Requirement: 逐项执行

Wechat ClawBot 节点 SHALL 对每个输入 item 分别读取参数并执行，按输入顺序输出结果，每个输出 item MUST 关联到对应的输入 item；一个输入 item 产生多个请求时，其全部输出都关联到该输入 item。

#### Scenario: 多个输入

- **WHEN** 上游传入 3 个 item，节点执行「发送文本消息」
- **THEN** 节点按输入顺序发送 3 条消息并输出 3 个 item，每个输出关联到对应的输入

### Requirement: 接口错误判定

Bot 接口响应中的 `ret` 或 `errcode` 存在且不为 0 时，系统 SHALL 视为该 item 执行失败，错误信息 MUST 包含原始 `ret`、`errcode` 与 `errmsg`；HTTP 请求失败同样视为接口失败。节点开启「出错时继续」时 MUST 为该 item 输出错误信息并继续处理后续 item。

#### Scenario: 令牌失效

- **WHEN** 某个 item 的请求返回 `ret` 为 -14
- **THEN** 节点执行失败，错误信息包含 -14，解决提示为在「登录」资源中重新扫码并更新凭证中的 `Bot令牌(bot_token)`

#### Scenario: 参数缺失

- **WHEN** 请求返回 `ret` 为 -2
- **THEN** 节点执行失败，错误信息包含 -2，解决提示为检查接收方等参数是否填写；主动发送时请用户先在微信里给 ClawBot 发一条消息

#### Scenario: 用户未与 ClawBot 互动

- **WHEN** 获取输入状态凭据的请求返回 `ret` 为 -4
- **THEN** 节点执行失败，错误信息包含 -4，解决提示为请用户先在微信里给 ClawBot 发一条消息

#### Scenario: 出错时继续

- **WHEN** 节点开启「出错时继续」，3 个 item 中第 2 个返回 `ret` 不为 0
- **THEN** 节点输出 3 个 item，第 2 个为错误信息，第 1、3 个为正常结果

### Requirement: 消息 ID 无损输出

接口响应中的 `message_id`、`msg_id` 与 `svr_id` SHALL 以十进制字符串输出，数字位数与服务端返回的完全一致，不因超出 JavaScript 安全整数范围而丢失精度。

#### Scenario: 超大消息 ID

- **WHEN** 接口返回 `"message_id": 7225616052734251018`
- **THEN** 节点输出中的 `message_id` 为字符串 `"7225616052734251018"`
