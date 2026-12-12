# wecom/generic-api Specification

## Purpose

让工作流以 Wechat WeCom API 凭证调用 Wechat WeCom 节点尚未覆盖的任意企业微信服务端接口，并在用户选中 n8n 自动注入的「Custom API Call」时给出明确的引导与报错。

## Requirements

### Requirement: 通用接口配置项
Wechat WeCom 节点 SHALL 提供资源「通用接口」及其操作「调用接口」，使用 `Wechat WeCom API` 凭证。表单 MUST 包含：请求方法（GET 或 POST）、必填的接口路径、可选的查询参数（名称与值成对填写）；请求方法为 POST 时还 MUST 提供 JSON 请求体。

#### Scenario: 选择通用接口
- **WHEN** 用户在 Wechat WeCom 节点中选择资源「通用接口」
- **THEN** 操作列表中出现「调用接口」，节点只要求 `Wechat WeCom API` 凭证，表单展示请求方法、接口路径与查询参数

#### Scenario: 切换为 GET
- **WHEN** 用户把请求方法选为 GET
- **THEN** 表单不再显示 JSON 请求体

### Requirement: 发起接口请求
「调用接口」SHALL 把接口路径拼接到凭证的接口基础地址上，携带用户填写的查询参数，并自动附加 access_token；POST 时以 JSON 发送请求体。成功时 MUST 把接口返回的 JSON 原样作为一个输出 item，关联到对应的输入 item。

#### Scenario: GET 请求
- **WHEN** 用户选择 GET，接口路径填 `/cgi-bin/agent/get`，查询参数 `agentid` 填 `1000002`
- **THEN** 节点向 `https://qyapi.weixin.qq.com/cgi-bin/agent/get` 发送带 `agentid=1000002` 与 access_token 的请求，输出接口返回的 JSON

#### Scenario: POST 请求
- **WHEN** 用户选择 POST，接口路径填 `/cgi-bin/externalcontact/groupchat/list`，请求体填 `{"status_filter":0,"limit":10}`
- **THEN** 节点以 JSON 发送该请求体，输出接口返回的 JSON

#### Scenario: 多个输入
- **WHEN** 上游传入 3 个 item，路径中的参数来自表达式
- **THEN** 节点按每个 item 解析参数发起 3 次请求，输出 3 个 item，顺序与输入一致

### Requirement: 接口路径校验
接口路径 SHALL 以单个 `/` 开头，相对于凭证的接口基础地址。填写绝对 URL（如 `https://example.com/...`）或以 `//` 开头的地址时，节点 MUST 在本地报错，且不发起任何请求，避免 access_token 被发往其他域名。

#### Scenario: 绝对 URL
- **WHEN** 用户把接口路径填为 `https://example.com/cgi-bin/user/get`
- **THEN** 节点报错，说明接口路径需以 `/` 开头且不能是完整地址，且没有发出请求

#### Scenario: 缺少开头的斜杠
- **WHEN** 用户把接口路径填为 `cgi-bin/user/get`
- **THEN** 节点报错，说明接口路径需以 `/` 开头

### Requirement: 不允许自行填写 access_token
access_token SHALL 只由节点根据凭证附加。用户在查询参数中填写名为 `access_token` 的参数，或在接口路径的查询串中带上 `access_token` 时，节点 MUST 在本地报错，并说明节点会自动附加 access_token，不发起请求。

#### Scenario: 查询参数中填写 access_token
- **WHEN** 用户在查询参数中添加名称为 `access_token` 的参数
- **THEN** 节点报错并说明 access_token 由节点自动附加，没有发出请求

### Requirement: 请求体校验
请求方法为 POST 时，请求体 SHALL 是一个 JSON 对象；无法解析为 JSON，或解析结果不是对象时，节点 MUST 在本地报错，且不发起请求。

#### Scenario: 请求体不是 JSON
- **WHEN** 用户把请求体填为 `{status_filter:0`
- **THEN** 节点报错，说明请求体不是合法的 JSON 对象，且没有发出请求

#### Scenario: 请求体是数组
- **WHEN** 用户把请求体填为 `[1,2]`
- **THEN** 节点报错，说明请求体需要是 JSON 对象

### Requirement: 接口错误与 token 失效
「调用接口」SHALL 遵循 Wechat WeCom 节点统一的接口错误判定与 token 失效重试约定：errcode 存在且不为 0 时该 item 失败，错误信息包含 errcode 与 errmsg，「出错时继续」时输出错误并继续；返回 40014 或 42001 时，刷新 access_token 后重放一次。

#### Scenario: 接口返回错误
- **WHEN** 接口返回 `{"errcode":40003,"errmsg":"invalid userid"}`
- **THEN** 节点报错，错误信息包含 40003 与 invalid userid

#### Scenario: token 已过期
- **WHEN** 缓存的 access_token 未到期，但接口返回 errcode 42001
- **THEN** 节点刷新 access_token 后重放该请求，重放成功时正常输出结果

### Requirement: 只接受 JSON 响应
「调用接口」SHALL 只输出 JSON 响应。接口返回文件附件或无法解析为 JSON 的内容时，节点 MUST 报错，说明通用接口只支持 JSON 响应，并提示下载文件改用「素材管理 - 获取临时素材」；不得输出二进制数据。

#### Scenario: 返回文件
- **WHEN** 用户通过「调用接口」请求 `/cgi-bin/media/get`，接口返回文件附件
- **THEN** 节点报错，提示改用「素材管理 - 获取临时素材」，输出中没有二进制数据

### Requirement: 接口权限提示
通过「调用接口」请求的接口返回 errcode 48002 时，错误信息 SHALL 提示确认凭证中的 Secret 是否有权调用该接口，例如通讯录、客户联系等接口需要对应的 Secret 或授权。该提示 MUST 只出现在通用接口的请求中，「客户联系」资源原有的 48002 提示保持不变。

#### Scenario: 无权限
- **WHEN** 用户用自建应用 Secret 通过「调用接口」请求一个需要通讯录 Secret 的接口，接口返回 errcode 48002
- **THEN** 节点报错，错误信息包含 48002 以及确认 Secret 权限的提示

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
