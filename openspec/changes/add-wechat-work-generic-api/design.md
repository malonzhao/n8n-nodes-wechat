# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/wechat-work/generic-api/spec.md`。与实现相关的现状：

- **执行器**：`executeWechatWork` 对每个 item 先读取 `resource` 与 `operation`，再按 `execute`、`buildRequest`、routing 的顺序分发。
  - 当资源选中 Custom API Call 时，节点上不存在 `operation` 参数，`getNodeParameter('operation', i)` 直接抛出 `Could not get parameter "operation"`。
  - 当操作选中 Custom API Call 时，找不到对应的操作模块，报「不支持的操作」。
- **Custom API Call 的来源**：n8n 2.49.8 的 `LoadNodesAndCredentials.injectCustomApiCallOptions` 会给凭证定义了 `authenticate` 的节点，在 `resource` 与每个 `operation` 下拉的末尾注入 `{ name: 'Custom API Call', value: '__CUSTOM_API_CALL__' }`，无法关闭。n8n-workflow 1.120 没有导出这个值的常量。
- **请求与鉴权**：`wechatWorkRequest` 通过 `createHttpClient` 使用凭证的 BaseURL，token 剩余不足 5 分钟时先刷新；凭证的 generic `authenticate` 把 `access_token` 写入 qs，会覆盖请求中同名的参数。返回 40014/42001 时重放一次。
- **响应解析**：`parseFullResponse` 遇到 `Content-Disposition: attachment` 时输出二进制；否则对响应文本做 `JSON.parse`，遇到非 JSON 时直接抛出 SyntaxError。
- **errcode 提示表**：`ERRCODE_HINTS` 是 `Record<number, ErrcodeHint>`，每个 errcode 只能有一条提示。现有的 48002 只对 `customer` 资源生效。
- **axios 与绝对 URL**：当 `url` 是绝对地址时，axios 会忽略 `baseURL`。如果不校验路径，access_token 就可能被发到其他域名。

## Goals / Non-Goals

**Goals:**
- 通用接口复用现有执行器的请求、token 与错误处理链路，不另起一套请求逻辑。
- access_token 只会发往凭证配置的接口基础地址。
- Custom API Call 的识别集中在执行器入口，所有资源一致处理。

**Non-Goals:**
- 不改变现有资源与操作的请求和输出。
- 不改变 Custom API Call 在编辑器中的显示，也不修改凭证的 `authenticate`。
- 不为通用接口提供「返回全部」分页。

## Decisions

### D1 资源、操作与参数
- 资源值为 `generic`，显示为「通用接口」；操作值为 `request`，显示为「调用接口」。
  - 显示名特意避开 Custom API Call、HTTP、API 等字样，与 n8n 注入的选项区分开。
- 参数：
  - 请求方法 `method`：GET 或 POST，默认 GET，避免用户误触发写接口；
  - 接口路径 `path`：必填，placeholder 为 `/cgi-bin/user/get`；
  - 查询参数 `queryParameters`：fixedCollection，多值，每项有 `name` 与 `value`；
  - JSON 请求体 `jsonBody`：json 类型，默认 `{}`，只在 POST 时显示。
- 凭证：资源到凭证的映射加上 `generic → wechatWorkApi`，节点 credentials 的 displayOptions 中也加入 `generic`。

### D2 用自定义 `execute` 实现
「调用接口」实现自己的 `execute(ctx, i)`：先在本地完成全部校验并构造请求，再调用 `wechatWorkRequest(ctx, options, { credentialType: API_CREDENTIAL, resource: 'generic', itemIndex: i })`，然后检查结果。结果中有 binary 时抛错，提示改用「素材管理 - 获取临时素材」；否则原样返回 `result.json`。
- 备选：用 `buildRequest` 交给执行器发送。否决原因：执行器会把附件原样输出为二进制。若要拒绝，就得在执行器里为单个操作加特判。

### D3 接口路径与查询串
- 路径先 trim，必须匹配「以单个 `/` 开头」，即 `/` 后不能再紧跟 `/`。不匹配时在本地报错。
  - 这样绝对 URL 与 `//host` 这类协议相对地址都会被拒绝。
  - 不限制 `/cgi-bin/` 前缀，以兼容少数不在该前缀下的接口。
- 路径中自带的查询串（`?` 之后）拆出来解析为参数，与「查询参数」合并，同名时以「查询参数」为准。合并后的 `url` 不带查询串，避免 axios 拼出重复的参数。
- 「查询参数」中名称为空的项跳过；值原样保留，包括空字符串。用户显式添加的参数可能本来就需要空值，所以不调用 `pruneEmpty`。

### D4 禁止自行填写 access_token
合并后的查询参数中出现 `access_token`（不区分大小写）时，在本地报错。
- 备选：静默忽略，由凭证覆盖。否决原因：用户可能以为自己指定的 token 生效了，排查时更困惑。

### D5 请求体
- POST 时，`jsonBody` 为字符串就用 `jsonParse` 解析，结果必须是普通对象，否则在本地报错。
- 请求体原样发送，不剔除空值，理由同 D3。
- GET 时不读取、不发送请求体。

### D6 非 JSON 响应
`parseFullResponse` 的 `JSON.parse` 失败时，改为抛出 `NodeOperationError`：说明接口返回的内容不是 JSON，并附上 content-type。
- 这个改动对所有资源生效，只改善错误信息，正常响应的行为不变。
- 通用接口在 D2 中再处理附件的情况。

### D7 Custom API Call 的识别与报错
- 在 `GenericFunctions.ts` 定义 `CUSTOM_API_CALL_KEY = '__CUSTOM_API_CALL__'`。
- 执行器读取 `resource` 后：
  - `resource` 等于该值时，抛出指向「通用接口 - 调用接口」的错误，description 中补充消息推送可用 HTTP Request 的说明；
  - 否则用 `getNodeParameter('operation', i, '')` 读取 operation。等于该值时，按资源对应的凭证类型给出不同错误：
    - `wechatWorkApi`：指向「通用接口 - 调用接口」，并说明 HTTP Request 路径下 token 过期后不会自动刷新；
    - `wechatWorkMessagePushApi`：指向 HTTP Request 节点及消息推送凭证；
    - 无凭证（被动回复）：说明不支持。
- 这些错误照常进入执行器的 try/catch，「出错时继续」时作为错误 item 输出，与其他配置错误一致。

### D8 errcode 提示表支持多条规则
- `ERRCODE_HINTS` 的值改为 `ErrcodeHint | ErrcodeHint[]`，`getErrcodeHint` 返回第一条与来源匹配的规则。
- 48002 改为两条：保留原有的 `resource: 'customer'`，新增 `resource: 'generic'`，提示确认 Secret 是否有该接口权限。
- 其他条目不变。
- 备选：把 48002 的提示改成不区分资源的通用文字。否决原因：客户联系的提示更具体，已有测试锁定。

### D9 测试与验收
- 单元测试新增 `test/nodes/WechatWork/generic.test.ts`，覆盖：
  - GET 与 POST 请求的构造、路径查询串合并；
  - 路径校验、access_token 拒绝、请求体校验；
  - 附件与非 JSON 响应、40014/42001 重放、48002 提示；
  - 多 item。
- `executor.test.ts` 覆盖 Custom API Call 的 4 种入口（资源、API 凭证资源的操作、消息推送的操作、被动回复的操作）。
- `WechatWork.node.test.ts` 覆盖资源列表与凭证切换。
- 本地 n8n 实测：GET `agent/get`、POST `externalcontact/groupchat/list`、错误码路径、`media/get` 的附件报错、强制作废 token 后的重放，以及在 3 种资源中执行 Custom API Call 时的报错。

## Risks / Trade-offs

- [通用接口可以调用写接口，误用可能修改企业数据] → 默认 GET；README 提醒 POST 接口会真实生效，建议先在测试企业验证。
- [n8n 未来版本改变 Custom API Call 的注入值或注入方式] → 常量集中定义，单元测试锁定当前值；行为改变时只需调整一处。
- [少数接口的响应不含 errcode] → 按现有约定视为成功并原样输出。
- [HTTP Request 路径的 token 限制无法在本变更中消除] → 通过报错与 README 引导到「通用接口」，HTTP Request 路径的限制在文档中写明。

## Migration Plan

- 新增资源，不影响已有工作流；公众号节点不变。
- 发布：不手动改版本号，合并后由 CI 按 `feat` 提交升级 minor 版本。
- 回滚：回退 npm 版本即可，已有工作流不依赖新资源。
