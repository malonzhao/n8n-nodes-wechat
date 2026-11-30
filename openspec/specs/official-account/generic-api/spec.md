# official-account/generic-api Specification

## Purpose

让工作流以 Wechat OfficialAccount API 凭证调用节点尚未覆盖的任意公众号服务端接口，并在用户选中 n8n 自动注入的「Custom API Call」时给出明确的引导与报错。

## Requirements

### Requirement: 通用接口配置项
v2 的 Wechat OfficialAccount 节点 SHALL 提供资源「通用接口」及其操作「调用接口」，使用 `Wechat OfficialAccount API` 凭证。表单 MUST 包含：
- 请求方法（GET 或 POST）；
- 必填的接口路径；
- 可选的查询参数，名称与值成对填写；
- 请求方法为 POST 时，还有 JSON 请求体。

v1 节点的资源列表 MUST 保持不变，不出现「通用接口」。

#### Scenario: 选择通用接口
- **WHEN** 用户在 v2 节点中选择资源「通用接口」
- **THEN** 操作列表中出现「调用接口」，表单展示请求方法、接口路径与查询参数

#### Scenario: 切换为 GET
- **WHEN** 用户把请求方法选为 GET
- **THEN** 表单不再显示 JSON 请求体

#### Scenario: v1 节点
- **WHEN** 用户打开升级前保存的工作流中的 v1 节点，展开资源列表
- **THEN** 资源列表与升级前一致，没有「通用接口」

### Requirement: 发起接口请求
「调用接口」SHALL 按以下方式发起请求：
- 把接口路径拼接到凭证的接口基础地址上；
- 携带用户填写的查询参数，并自动附加 access_token；
- POST 时以 JSON 发送请求体。

成功时 MUST 把接口返回的 JSON 原样作为一个输出 item，关联到对应的输入 item。

#### Scenario: GET 请求
- **WHEN** 用户选择 GET，接口路径填 `/cgi-bin/ticket/getticket`，查询参数 `type` 填 `jsapi`
- **THEN** 节点向 `https://api.weixin.qq.com/cgi-bin/ticket/getticket` 发送带 `type=jsapi` 与 access_token 的请求，输出接口返回的 JSON

#### Scenario: POST 请求
- **WHEN** 用户选择 POST，接口路径填 `/cgi-bin/qrcode/create`，请求体填 `{"expire_seconds":604800,"action_name":"QR_SCENE","action_info":{"scene":{"scene_id":123}}}`
- **THEN** 节点以 JSON 发送该请求体，输出接口返回的 JSON

#### Scenario: 多个输入
- **WHEN** 上游传入 3 个 item，请求参数来自表达式
- **THEN** 节点按每个 item 解析参数发起 3 次请求，输出 3 个 item，顺序与输入一致

### Requirement: 接口路径校验
接口路径 SHALL 以单个 `/` 开头，相对于凭证的接口基础地址。填写绝对 URL（如 `https://example.com/...`）或以 `//` 开头的地址时，节点 MUST 在本地报错且不发起任何请求，避免 access_token 被发往其他域名。

#### Scenario: 绝对 URL
- **WHEN** 用户把接口路径填为 `https://example.com/cgi-bin/user/info`
- **THEN** 节点报错，说明接口路径需以 `/` 开头且不能是完整地址，没有发出请求

#### Scenario: 缺少开头的斜杠
- **WHEN** 用户把接口路径填为 `cgi-bin/user/info`
- **THEN** 节点报错，说明接口路径需以 `/` 开头

### Requirement: 不允许自行填写 access_token
access_token SHALL 只由节点根据凭证附加。以下两种情况，节点 MUST 在本地报错，说明节点会自动附加 access_token，且不发起请求：
- 查询参数中有名为 `access_token` 的参数；
- 接口路径的查询串中带有 `access_token`。

#### Scenario: 查询参数中填写 access_token
- **WHEN** 用户在查询参数中添加名称为 `access_token` 的参数
- **THEN** 节点报错并说明 access_token 由节点自动附加，没有发出请求

#### Scenario: 路径中带 access_token
- **WHEN** 用户把接口路径填为 `/cgi-bin/user/info?access_token=abc`
- **THEN** 节点报错并说明 access_token 由节点自动附加，没有发出请求

### Requirement: 请求体校验
请求方法为 POST 时，请求体 SHALL 是一个 JSON 对象。请求体无法解析为 JSON，或解析结果不是对象时，节点 MUST 在本地报错，且不发起请求。

#### Scenario: 请求体不是 JSON
- **WHEN** 用户把请求体填为 `{expire_seconds:60`
- **THEN** 节点报错，说明请求体不是合法的 JSON 对象，没有发出请求

#### Scenario: 请求体是数组
- **WHEN** 用户把请求体填为 `[1,2]`
- **THEN** 节点报错，说明请求体需要是 JSON 对象

### Requirement: 接口错误与 token 失效
「调用接口」SHALL 遵循 v2 节点统一的约定：
- errcode 存在且不为 0 时，该 item 失败，错误信息包含 errcode 与 errmsg；开启「出错时继续」时输出错误并继续；
- 返回 40001、40014 或 42001 时，重新获取 access_token 后重放一次。

#### Scenario: 接口返回错误
- **WHEN** 接口返回 `{"errcode":40013,"errmsg":"invalid appid"}`
- **THEN** 节点报错，错误信息包含 40013 与 invalid appid

#### Scenario: token 已失效
- **WHEN** 缓存的 access_token 未到期，但接口返回 errcode 40001
- **THEN** 节点重新获取 access_token 后重放该请求，重放成功时正常输出结果

### Requirement: 只接受 JSON 响应
「调用接口」SHALL 只输出 JSON 响应。接口返回文件附件，或返回的内容无法解析为 JSON 时，节点 MUST 报错，说明通用接口只支持 JSON 响应，并提示下载文件请改用「素材管理」中的获取素材操作。节点不得输出二进制数据。

#### Scenario: 返回文件
- **WHEN** 用户通过「调用接口」请求 `/cgi-bin/media/get`，接口返回文件附件
- **THEN** 节点报错，提示改用「素材管理」中的获取素材操作，输出中没有二进制数据

### Requirement: Custom API Call 引导
用户在 v2 节点的资源或任一操作中选中 n8n 注入的「Custom API Call」并执行时，节点 SHALL 报出明确的中文错误，不得输出笼统的参数缺失、不支持的操作或运行时异常。错误说明 MUST 随资源而不同：
- 接口类资源：指向「通用接口 - 调用接口」，并说明在 HTTP Request 节点中使用该凭证时，access_token 失效后不会自动刷新；
- 被动回复资源：说明不支持。

#### Scenario: 资源选中 Custom API Call
- **WHEN** 用户在 v2 节点中把资源选为「Custom API Call」后执行
- **THEN** 节点报错，说明公众号节点不能执行 Custom API Call，并提示改用「通用接口 - 调用接口」

#### Scenario: 用户管理的操作选中 Custom API Call
- **WHEN** 用户在「用户管理」资源下把操作选为「Custom API Call」后执行
- **THEN** 节点报错，提示改用「通用接口 - 调用接口」，并说明 HTTP Request 节点不会自动刷新 access_token

#### Scenario: 被动回复的操作选中 Custom API Call
- **WHEN** 用户在「被动回复」资源下把操作选为「Custom API Call」后执行
- **THEN** 节点报错，说明被动回复不支持 Custom API Call
