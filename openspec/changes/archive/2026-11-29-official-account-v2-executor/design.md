# Design

## Context

动机见 proposal.md - Why。行为契约见：
- `specs/official-account/credentials/spec.md`
- `specs/official-account/generic-api/spec.md`
- `specs/wechat-work/credentials/spec.md`（delta）

与实现相关的现状如下。

**公众号节点**
- `WechatOfficialAccount.node.ts` 的 `execute` 只读第 0 个 item，执行优先级为：
  1. 操作导出的 `execute(ctx)`；
  2. 资源导出的 `execute(ctx)`；
  3. routing 声明。
- 走 routing 时，把 qs/body 的键名映射成同名节点参数，取值经 `getNodeParameters` + `flattenSameKeyArrays`，不剔除空值，也不判定 errcode。
- 自带 `execute(ctx)` 的只有两处：`response` 资源，以及 `template/sendTemplateMessage`。这个签名返回 `INodeExecutionData[][]`。
- `WechatOfficialAccount.type.ts` 的 `Operation.execute` 也按这个签名声明。

**企业微信执行器**（`nodes/WechatWork/GenericFunctions.ts`）
- 逐项执行，执行优先级为 `execute(ctx, i)` > `buildRequest` > routing。
- 通用能力：pruneEmpty、errcode 判定与提示、40014/42001 重放、附件转二进制、游标分页、Custom API Call 报错。
- 专属分支：消息推送凭证走 `httpRequestWithAuthentication` 直接请求，不换 token，也不解析附件。
- 企业微信的 actions 与测试依赖以下 10 个导出：`API_CREDENTIAL`、`MESSAGE_PUSH_CREDENTIAL`、`executeWechatWork`、`wechatWorkRequest`、`pruneEmpty`、`isPlainObject`、`NON_JSON_RESPONSE_MESSAGE`、`parseDispositionFileName`、`CUSTOM_API_CALL_KEY`、`getErrcodeHint`。

**取参方式兼容**：公众号 routing 的取参方式与企业微信 `buildRoutingRequest` 一致，同样用 `getNodeParameters` 并压平同名的 fixedCollection。所以绝大多数公众号操作不用改 description，就能交给新执行器执行。

**凭证**
- 公众号凭证以 `GET /cgi-bin/token` 换取 token。
- 测试规则 `responseSuccessBody: errcode == 0` 从不触发。原因是 n8n 在 `body[key] === value` 时判失败，而 `get_api_domain_ip` 成功时不返回 errcode。

**Custom API Call**：n8n 会给凭证定义了 `authenticate` 的节点注入 Custom API Call（见上一个变更的 design）。公众号凭证也定义了 `authenticate`，所以同样会被注入。v1 执行器选中它时会抛 TypeError。

**已知缺陷归属**：GET 请求带 body 等 routing 声明错误属于变更 ③。三个变更合并后才发布，所以 v2 在发布前就会修好这些问题。

## Goals / Non-Goals

**Goals:**
- 企业微信与公众号 v2 共用同一份执行语义，差异只出现在配置中。
- 企业微信对外行为与现有导出不变，现有测试不修改就能全部通过。
- 公众号 v1 的执行路径与输出逐字节不变，用表征测试锁定。

**Non-Goals:**
- 不处理 Trigger 与被动回复的语义。v2 的被动回复在本变更中只是过渡实现。
- 不新增 offset、openid 类分页，执行器只保证分页方式可扩展。
- 不修改 routing 声明、参数类型与默认值。

## Decisions

### D1 共用执行器放在 `utils/WechatExecutor.ts`，以配置工厂的形式提供

**迁过去的通用逻辑**：`isPlainObject`、`pruneEmpty`、errcode 读取与提示匹配、`createHttpClient`、`parseDispositionFileName`、`parseFullResponse`、`buildRoutingRequest`、`toUploadSource`、`requestAllPages`、逐项执行循环。

**对外入口**：`createWechatExecutor(config)`，返回本节点的 `request(ctx, source, context)` 与 `execute(ctx, resources)`。

**config 字段**：
- `productName`：用于"…接口返回错误""…接口返回的内容不是 JSON"；
- `tokenInvalidErrcodes`；
- `resourceCredentials`；
- `errcodeHints`；
- `customApiCallError(ctx, resource, operation, itemIndex)`：返回 `NodeOperationError`；
- `staticAuthCredentials`：凭证类型列表。列出的凭证直接以 `httpRequestWithAuthentication` 请求，不换 token，也不解析附件。企业微信把消息推送凭证填在这里。
- `baseURL`：接口基础地址，`staticAuthCredentials` 的请求以它补全相对路径（这类凭证没有 baseURL 字段）；换 token 的凭证仍使用凭证中的 baseURL。

**共用类型**：`Operation`、`Resource`、`OperationExecute`、`RequestBuilder`、`Pagination`、`OperationResult` 移到 `utils/WechatExecutor.ts`，`WechatWork.type.ts` 原样再导出。

**企业微信侧**：`nodes/WechatWork/GenericFunctions.ts` 用企业微信的配置实例化执行器，保留上面 10 个导出，名称、签名、返回值不变：
- `wechatWorkRequest` 包装实例的 `request`；
- `executeWechatWork` 包装实例的 `execute`；
- 其余常量与函数从 utils 再导出，或保留原值。

`ERRCODE_HINTS` 与 Custom API Call 文案留在各节点的 `GenericFunctions.ts`，符合项目"提示统一登记在 GenericFunctions.ts"的约定。

**否决的备选**：
- 公众号复制一份。否决原因：约 400 行重复，修 bug 要改两处，两边语义会逐渐分叉。
- 公众号直接 import 企业微信的 GenericFunctions。否决原因：节点间直接耦合，消息推送分支和企业微信的文案、常量都会带进来。

### D2 节点版本与分发

**版本**：`version: [1, 2]`。n8n 给新拖入的节点使用最大版本，因此不设 `defaultVersion`。

**入口分支**：`execute()` 按 `this.getNode().typeVersion` 分流：
- `< 2`：调用 `executeV1`。它就是现有的 `execute` 函数体，原样移进 `nodes/WechatOfficialAccount/GenericFunctions.ts`，逻辑不改。
- 否则：调用公众号执行器实例的 `execute`。

**旧 execute 改名**：
- 问题：v1 与 v2 都在找名为 `execute` 的导出，签名却不同。v2 按优先级会误用 v1 的 `execute(ctx)`。
- 做法：response 资源与 sendTemplateMessage 原有的 `execute(ctx)` 改名为 `legacyExecute`，`executeV1` 改为读取 `legacyExecute`，行为不变。
- `execute` 这个名字留给新签名 `(ctx, itemIndex)`，与企业微信及 CLAUDE.md 的约定一致。
- `WechatOfficialAccount.type.ts` 的 `Resource`、`Operation` 改为共用类型，另加可选的 `legacyExecute`。
- 否决的备选：v2 读取 `executeV2`。否决原因：新代码会长期背着版本后缀，与项目约定不一致。

**资源列表**：
- 声明两个同名的 `resource` 参数，分别用 `displayOptions.show['@version']` 限定 `[1]` 与 `[2]`。
- v1 的选项不变；v2 的选项在末尾追加「通用接口」。
- 各操作的 description 只按 `resource` 与 `operation` 显示，两个版本共用。
- 否决的备选：只用一个 `resource` 参数，v1 执行到「通用接口」时报错。否决原因：违反 spec 中"v1 的资源列表保持不变"。

**v2 被动回复（过渡实现）**：`response` 资源的 `execute(ctx, i)` 适配 `legacyExecute`。只在 `i === 0` 时调用，返回其第一个输出的 json；其余 item 返回空数组，不产生输出。变更 ② 会整体替换这部分。

**sendTemplateMessage**：v2 改为导出 `buildRequest`。
- 「模板内容」是字符串时用 `jsonParse` 解析，是对象时直接使用。
- 结果必须是普通对象，否则抛 `NodeOperationError`。
- 其余字段沿用 routing 取参，再经 `pruneEmpty`。
- v1 继续走 `legacyExecute`。

### D3 access_token 改用稳定版接口

**获取 token**：
- `preAuthentication` 改为 `POST {baseURL}/cgi-bin/stable_token`，以 JSON 发送 `{ grant_type: 'client_credential', appid, secret }`，不带 `force_refresh`。
- 失败时抛出的错误包含 errcode 与 errmsg。
- 公众号的 IP 白名单在换取 token 时校验，出口 IP 不在白名单时 40164 由 stable_token 返回，凭证测试的 rule 与节点的 `ERRCODE_HINTS` 都来不及生效。因此 errcode 为 40164 时，preAuthentication 在错误信息中附加「把 n8n 服务器的出口 IP 加入 IP 白名单」的提示，凭证测试、v1、v2 都能看到。
- 公众号的 `createHttpClient` 由共用实现提供，带上 `!expiresAt ||` 判断，与企业微信一致。

**重放**：`tokenInvalidErrcodes` 设为 `[40001, 40014, 42001]`。重放时仍以普通模式重新获取 token：
- token 被别人强刷作废时，平台会返回新的 token；
- 不消耗每天 20 次的强刷额度；
- 不会作废其他系统持有的稳定版 token。

**否决的备选**：保留 `/cgi-bin/token`，只加 40001 重放。否决原因：普通版接口每次调用都会作废上一个 token。n8n 与同一 AppID 的其他系统会互相顶掉对方的 token，重放反而会加剧争抢。

**影响面**：凭证没有版本，v1 节点下次刷新 token 时也会改走稳定版接口。已缓存的普通版 token 在到期前继续有效，切换没有感知。

### D4 凭证测试

- 测试请求仍是 `get_api_domain_ip`。
- rules 改为 `responseSuccessBody: errcode == 40164`，失败信息说明 IP 不在白名单，并提示到公众号后台配置。
- 按上一个变更的实测结论，凭证测试会先执行 `preAuthentication`，所以 AppSecret 错误会以 D3 的错误信息展示。
- 不改用节点的 `testedBy`，遵守 CLAUDE.md 的约定。

### D5 公众号的 errcode 提示与报错文案

- 公众号的 `ERRCODE_HINTS` 登记 40164、48001、43004、45015、45009，均不限资源。
- 错误信息的格式为 `微信公众号接口返回错误：errcode=…，errmsg=…`。
- 资源到凭证的映射：除 `response` 外，所有资源都映射到 `wechatOfficialAccountApi`。节点的 credentials 声明保持不变，仍对所有资源必填。

### D6 通用接口

**参数与执行**：资源 `generic`、操作 `request`，参数名与企业微信相同：`method`、`path`、`queryParameters`、`jsonBody`。用自定义 `execute(ctx, i)` 实现，理由同企业微信的 D2：需要拒绝附件，不能交给执行器原样输出。

**校验共用**：以下逻辑抽到 `utils/WechatExecutor.ts` 的共用函数中，企业微信的 `generic/request.operation.ts` 改为调用它们，行为不变：
- 路径校验；
- 路径查询串与「查询参数」合并；
- access_token 检测；
- 请求体解析。

**各自保留的部分**：两边的 description（placeholder、提示文案）分别写在各自的操作文件里。公众号的 placeholder 用 `/cgi-bin/ticket/getticket`，非 JSON 响应的提示指向「素材管理」中的获取素材操作。

### D7 Custom API Call

由共用执行器在读取 `resource`、`operation` 后统一识别，交给公众号的 `customApiCallError` 构造错误：
- 资源选中 Custom API Call：指向「通用接口 - 调用接口」。
- 接口类资源的操作选中 Custom API Call：指向「通用接口 - 调用接口」，并说明 HTTP Request 节点只在 HTTP 401 时刷新凭证，而公众号 token 失效返回的是 HTTP 200 加 errcode。
- `response` 资源的操作选中 Custom API Call：说明不支持。

v1 不处理这种情况，保持冻结。

### D8 测试

**测试辅助**：`test/helpers/fakeExecuteFunctions.ts` 增加可选的 `typeVersion`，默认值为 1，企业微信测试不用改。实现时还增加了可选的 `nodeName`、`nodeType`，并把伪造的 `returnJsonArray` 改为与 n8n-core 一致（元素已有 `json` 键时不再包一层），使 v1 表征测试反映真实输出；企业微信执行路径不调用该函数。

**新增 `test/nodes/WechatOfficialAccount/`**：
- `v1.test.ts`：先于重构编写的表征测试，锁定 v1 的现有行为：只读第 0 个 item、不判定 errcode、附件输出、sendTemplateMessage 与被动回复的输出。
- `executor.test.ts`：逐项执行、pairedItem、errcode 与提示、出错时继续、40001/40014/42001 重放、pruneEmpty、附件与中文文件名、Custom API Call 的 3 种入口。
- `generic.test.ts`、`template.test.ts`：分别覆盖通用接口与发送模板消息。
- `test/credentials/WechatOfficialAccountCredentials.test.ts`：覆盖 stable_token 请求、错误信息、测试规则。

**回归**：企业微信全部现有测试不修改，必须通过。

### D9 项目约定同步

CLAUDE.md 的改动：
- 「公众号节点未经立项不得改变行为……不要迁到企业微信的执行器上」改为：公众号 v1 执行路径冻结；v2 与企业微信共用 `utils/WechatExecutor.ts`。
- `missing-paired-item` 豁免说明改为"仅公众号节点 v1 执行路径"。实现结果：v1 代码移入 `GenericFunctions.ts` 后该规则不再触发（只检查节点文件），豁免成为未使用的指令，因此连同清单条目一并删除。
- 「token 重放（40014/42001）」补充说明：公众号还包括 40001。
- 结构说明补上 `utils/WechatExecutor.ts`。

## Risks / Trade-offs

- [抽取执行器波及企业微信] → 保留 10 个导出的签名，企业微信测试不修改就要全部通过。本变更按高风险档处理，实现后由独立的 reviewer 审查 diff。
- [同名 `resource` 参数加 `@version` 可能触发 lint 或编辑器异常] → 第一组任务里先做最小验证，跑 lint 并在本地 n8n 打开 v1、v2 节点。不可行时回到 spec 讨论。
- [v1 表征测试遗漏某些行为] → 表征测试在任何重构之前写好并通过，重构后不允许修改断言。
- [稳定版 token 的返回值临近过期] → 平台在最后 5 分钟会换发新 token。即使偶尔每次执行都刷新，调用量也远低于每分钟 1 万次的限制。
- [永久素材返回文件时可能不带 `Content-Disposition: attachment`，v2 会误判为非 JSON] → 本地 n8n 实测 `getMaterial`。如果确实不带，由变更 ③ 调整这几个下载操作的识别方式。
- [v2 的被动回复与 GET+body 等问题在本变更结束时仍未修好] → ①②③ 在同一分支完成后才合并 main，用户不会拿到中间状态。
- [已有工作流不会自动升级到 v2] → README 说明重新添加节点即可使用 v2，并列出 v2 的行为差异。

## Migration Plan

- **开发分支**：从 main 建 `feat/official-account-v2`，本变更与变更 ②、③ 依次在这个分支上实现、验收、提交。push main 会自动发版，所以全部完成后只合并一次 main，按 `feat` 升级 minor 版本。
- **已有工作流**：v1 节点保持 v1，执行方式不变。凭证在下次刷新 token 时切换到稳定版接口，无需操作。
- **回滚**：
  - 回退 npm 版本即可恢复 v1 的全部行为。
  - 回退后，已保存的 v2 节点会因版本不存在而无法加载，需要在 README 的变更说明中提示。
  - 凭证回退后恢复使用普通版接口，无需迁移数据。

## Open Questions

- 永久素材返回文件时的响应头（见 Risks），不影响本变更的方案，结论交给变更 ③。
