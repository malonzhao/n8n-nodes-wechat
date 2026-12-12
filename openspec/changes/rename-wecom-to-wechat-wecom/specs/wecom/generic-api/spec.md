# Spec Delta

## MODIFIED Requirements

### Requirement: 通用接口配置项
Wechat WeCom 节点 SHALL 提供资源「通用接口」及其操作「调用接口」，使用 `Wechat WeCom API` 凭证。表单 MUST 包含：请求方法（GET 或 POST）、必填的接口路径、可选的查询参数（名称与值成对填写）；请求方法为 POST 时还 MUST 提供 JSON 请求体。

#### Scenario: 选择通用接口
- **WHEN** 用户在 Wechat WeCom 节点中选择资源「通用接口」
- **THEN** 操作列表中出现「调用接口」，节点只要求 `Wechat WeCom API` 凭证，表单展示请求方法、接口路径与查询参数

#### Scenario: 切换为 GET
- **WHEN** 用户把请求方法选为 GET
- **THEN** 表单不再显示 JSON 请求体

### Requirement: 接口错误与 token 失效
「调用接口」SHALL 遵循 Wechat WeCom 节点统一的接口错误判定与 token 失效重试约定：errcode 存在且不为 0 时该 item 失败，错误信息包含 errcode 与 errmsg，「出错时继续」时输出错误并继续；返回 40014 或 42001 时，刷新 access_token 后重放一次。

#### Scenario: 接口返回错误
- **WHEN** 接口返回 `{"errcode":40003,"errmsg":"invalid userid"}`
- **THEN** 节点报错，错误信息包含 40003 与 invalid userid

#### Scenario: token 已过期
- **WHEN** 缓存的 access_token 未到期，但接口返回 errcode 42001
- **THEN** 节点刷新 access_token 后重放该请求，重放成功时正常输出结果

### Requirement: Custom API Call 引导
用户在 Wechat WeCom 节点的资源或任一操作中选中 n8n 注入的「Custom API Call」并执行时，节点 SHALL 报出明确的中文错误，不得输出笼统的参数缺失或不支持的操作。错误说明 MUST 随资源而不同：
- 使用 `Wechat WeCom API` 凭证的资源，指向「通用接口 - 调用接口」，并说明在 HTTP Request 节点中使用该凭证时 access_token 过期后不会自动刷新；
- 消息推送资源，指向 HTTP Request 节点及 `Wechat WeCom Message Push API` 凭证；
- 被动回复资源，说明不支持。

#### Scenario: 资源选中 Custom API Call
- **WHEN** 用户把资源选为「Custom API Call」后执行节点
- **THEN** 节点报错，说明 Wechat WeCom 节点不能执行 Custom API Call，并提示改用「通用接口 - 调用接口」

#### Scenario: 应用消息的操作选中 Custom API Call
- **WHEN** 用户在「应用消息」资源下把操作选为「Custom API Call」后执行
- **THEN** 节点报错并提示改用「通用接口 - 调用接口」，而不是提示「不支持的操作」

#### Scenario: 消息推送的操作选中 Custom API Call
- **WHEN** 用户在「消息推送（原群机器人）」资源下把操作选为「Custom API Call」后执行
- **THEN** 节点报错，提示改用 HTTP Request 节点并选择 `Wechat WeCom Message Push API` 凭证
