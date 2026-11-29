# Tasks

## 1. 准备与 v1 表征（design D2、D8、Migration Plan）

- [x] 1.1 从 main 建分支 `feat/official-account-v2`。本变更与变更 ②、③ 都在这个分支上提交。
  - 验证：`git branch --show-current` 输出 `feat/official-account-v2`。
- [x] 1.2 `test/helpers/fakeExecuteFunctions.ts` 增加可选的 `typeVersion`，默认为 1。
  - 验证：企业微信现有测试不修改即全部通过，`npm test` 通过。
- [x] 1.3 在任何重构之前，新增 `test/nodes/WechatOfficialAccount/v1.test.ts`，锁定 v1 的现有行为，覆盖：
  - 多个 item 只按第 0 个发一次请求；
  - errcode 不为 0 时照常输出 JSON；
  - routing 的 qs/body 键名映射与同名 fixedCollection 的压平；
  - 附件响应输出为 `binary.data`；
  - sendTemplateMessage 的输出；
  - 被动回复明文与安全模式的应答与输出。
  - 验证：基于当前代码 `npm test` 通过。后续任务不得修改这些断言。

## 2. 抽取共用执行器（spec: wechat-work/credentials，design D1、D6、D9）

- [x] 2.1 新增 `utils/WechatExecutor.ts`：
  - 迁入 D1 列出的通用逻辑与共用类型；
  - 提供 `createWechatExecutor(config)`，config 字段为 `productName`、`tokenInvalidErrcodes`、`resourceCredentials`、`errcodeHints`、`customApiCallError`、`staticAuthCredentials`、`baseURL`；
  - 迁入通用接口的路径校验、查询串合并、access_token 检测与请求体解析函数。
  - 验证：新增 `test/utils/WechatExecutor.test.ts`，覆盖以下几点，并且 `npx tsc --noEmit` 通过：
    - 两个配置实例的报错前缀与提示互不串用；
    - 重放 errcode 按配置生效；
    - `staticAuthCredentials` 中的凭证不换 token；
    - `customApiCallError` 在资源与操作两个入口都会被调用。
- [x] 2.2 `nodes/WechatWork/GenericFunctions.ts` 改为用企业微信的配置实例化共用执行器，保留 design Context 中列出的 10 个导出，名称、签名、返回值都不变。`WechatWork.type.ts` 改为再导出共用类型。`generic/request.operation.ts` 改为调用共用的校验函数。
  - 验证：
    - `git diff --stat test/nodes/WechatWork` 为空；
    - `npm test` 全部通过；
    - `npm run lint` 为 0 个错误，只有 `icon-prefer-themed-variants` 警告。
- [x] 2.3 更新项目 CLAUDE.md：
  - 结构说明加入 `utils/WechatExecutor.ts`；
  - 「token 重放（40014/42001）」补充说明公众号还包括 40001。
  - 验证：CLAUDE.md 中出现上述两处表述。

## 3. 公众号凭证（spec: official-account/credentials，design D3、D4）

- [x] 3.1 `preAuthentication` 改为 `POST /cgi-bin/stable_token`，以 JSON 发送 `grant_type`、`appid`、`secret`，不带 `force_refresh`。失败时抛出的错误包含 errcode 与 errmsg。
  - 验证：新增 `test/credentials/WechatOfficialAccountCredentials.test.ts`，断言：
    - 请求的方法、地址与请求体，且请求体中没有 `force_refresh`；
    - 成功时返回 sessionToken 与 expiresAt；
    - errcode 不为 0 时，错误信息包含 errcode 与 errmsg。
- [x] 3.2 凭证测试规则改为 `responseSuccessBody: errcode == 40164`，失败信息提示配置 IP 白名单。
  - 验证：凭证测试的单元测试断言该规则的 key、value 与提示文字。
- [x] 3.3 README 公众号「凭证设置」章节补充两点：token 改用稳定版接口，不会被同一 AppID 的其他系统顶掉；凭证测试能识别 IP 白名单问题。
  - 验证：README 中出现上述说明。

## 4. 公众号节点 v2（spec: official-account/credentials，design D2、D5、D7、D9）

- [x] 4.1 节点改为 `version: [1, 2]`，并完成以下改动：
  - 声明两个同名的 `resource` 参数，分别用 `@version` 限定 `[1]` 与 `[2]`，此时两份选项相同；
  - 现有的 `execute` 函数体原样移入 `GenericFunctions.ts` 的 `executeV1`；
  - response 与 sendTemplateMessage 原有的 `execute(ctx)` 改名为 `legacyExecute`，`executeV1` 改为读取它；
  - `WechatOfficialAccount.type.ts` 改用共用类型并加入 `legacyExecute`，NodeMap 补齐 `customerService`，response 的值改为实际的 `respondText` 等。
  - 验证：
    - `v1.test.ts` 不修改即通过；
    - `npm run lint` 与 `npx tsc --noEmit` 通过；
    - 在 `npm run dev` 启动的本地 n8n 中，v1 与 v2 节点都能打开，资源列表显示正常。如果同名参数不可行，停下来回到 spec 讨论。
- [x] 4.2 在 `nodes/WechatOfficialAccount/GenericFunctions.ts` 中实例化公众号执行器：
  - `productName` 为「微信公众号」；
  - 重放 errcode 为 `[40001, 40014, 42001]`；
  - `ERRCODE_HINTS` 登记 40164、48001、43004、45015、45009；
  - 资源到凭证的映射中，除 response 外的资源都映射到 `wechatOfficialAccountApi`；
  - `customApiCallError` 按 D7 实现。
  - 节点的 `execute()` 按 typeVersion 分流。
  - 验证：新增 `test/nodes/WechatOfficialAccount/executor.test.ts`，覆盖以下几点：
    - 3 个 item 逐项请求，输出带 pairedItem；
    - errcode 不为 0 时报错，信息包含 errcode、errmsg 与提示；
    - 出错时继续，输出 3 个 item，中间一个是错误；
    - 40001、40014、42001 各重放一次，总共两次业务调用；
    - pruneEmpty 剔除空串，保留 0 与 false；
    - 附件与中文文件名；
    - Custom API Call 的 3 种入口，都不出现 TypeError。
- [x] 4.3 sendTemplateMessage 新增 `buildRequest`：「模板内容」接受 JSON 文本与对象，其他情况在本地报错。
  - 验证：新增 `test/nodes/WechatOfficialAccount/template.test.ts`，覆盖：
    - 文本与对象两种输入；
    - 非法 JSON、非对象报错且未发请求；
    - 未填写的 url、miniprogram、client_msg_id 被剔除；
    - errcode 不为 0 时报 `NodeApiError`；
    - 多 item 逐项执行。
- [x] 4.4 v2 被动回复按 D2 适配 `legacyExecute`，作为过渡实现。
  - 验证：单元测试断言，v2 收到 2 个 item 时只为第 0 个应答，输出 1 个 item。
- [x] 4.5 新增跨节点隔离用例：公众号 v2 与企业微信并发执行，两边都返回 errcode 不为 0。
  - 验证：两边的请求地址、报错前缀与提示分别属于各自节点。
- [x] 4.6 更新 CLAUDE.md：
  - 「公众号节点未经立项不得改变行为……」改为"v1 执行路径冻结，v2 与企业微信共用 `utils/WechatExecutor.ts`"；
  - `missing-paired-item` 豁免：v1 代码移入 `GenericFunctions.ts` 后该规则不再触发，删除逐行豁免，并删除 CLAUDE.md 清单中的对应条目。
  - README 公众号章节新增「节点版本」说明：v2 与 v1 的行为差异、已有工作流保持 v1、重新添加节点即可使用 v2。
  - 验证：CLAUDE.md 与 README 中出现上述内容，且 CLAUDE.md 的 lint 豁免清单中不再有 `missing-paired-item`。

## 5. 通用接口（spec: official-account/generic-api，design D6、D7）

- [x] 5.1 新增 `nodes/WechatOfficialAccount/actions/generic/`（`index.ts`、`request.operation.ts`），定义资源「通用接口」(`generic`) 与操作「调用接口」(`request`)，并在以下位置登记：
  - v2 的资源列表；
  - `actions/index.ts`；
  - NodeMap；
  - 资源到凭证的映射。
  - 验证：节点测试断言 v2 的资源列表包含 `generic`、v1 的不包含，请求体参数只在 POST 时显示，`npm run lint` 通过。
- [x] 5.2 实现「调用接口」的 `execute`：使用共用的校验函数与公众号执行器实例的 `request`，结果含 binary 时报错并提示改用「素材管理」中的获取素材操作。
  - 验证：新增 `test/nodes/WechatOfficialAccount/generic.test.ts`，覆盖 spec 的全部场景：
    - GET 与 POST 请求的构造；
    - 3 个 item 逐项请求；
    - 绝对 URL、缺少开头斜杠、access_token 出现在查询参数或路径中时，都报错且未发请求；
    - 非法 JSON 与数组请求体报错；
    - errcode 报错与 40001 重放；
    - 附件响应报错且没有二进制输出。
- [x] 5.3 README 公众号部分新增「通用接口」章节，内容包括：
  - 用法；
  - 路径与 access_token 的限制；
  - 只支持 JSON 响应；
  - POST 写接口会真实生效；
  - 在 HTTP Request 节点中使用公众号凭证时，token 失效后不会自动刷新。
  - 验证：README 中出现上述内容，字段名与节点表单一致。

## 6. 集成验收

- [x] 6.1 全量检查，以下命令全部通过：
  - `npm run lint`：0 个错误，只有 `icon-prefer-themed-variants` 警告；
  - `npx tsc --noEmit`；
  - `npm test`；
  - `npm run build`；
  - `openspec validate official-account-v2-executor --strict`。
  - 验证：记录各命令的退出码与 lint 警告清单。
- [x] 6.2 在本地 n8n（`npm run dev`，需要可用的公众号或测试号）中实测以下各项：
  - 凭证测试通过；
  - 用 curl 调一次普通版 `/cgi-bin/token` 后，v2 节点仍然成功；
  - 用 curl 以 `force_refresh=true` 作废稳定版 token 后，v2 节点自动重放成功；
  - 打开升级前保存的 v1 工作流，行为不变；
  - v2 的多 item 执行、errcode 报错、出错时继续；
  - 「获取临时素材」输出二进制；
  - 记录「获取永久素材」返回图片时的响应头，结论交给变更 ③；
  - 通用接口 GET `/cgi-bin/ticket/getticket` 与 POST `/cgi-bin/qrcode/create`；
  - Custom API Call 的 3 种入口的报错文字；
  - 同一进程中先执行公众号、再执行企业微信、再执行公众号，三次都成功。
  - 验证：逐项记录结果。无法构造的项（例如 40164）写明原因。
- [x] 6.3 按高风险档，在实现完成后派一个新上下文的 reviewer，对照 proposal、specs、design 审查完整 diff。
  - 验证：reviewer 提出的问题全部修复，或者逐条说明不修的理由，再复跑 6.1。

## Workflow follow-up

- 在 `feat/official-account-v2` 分支提交，提交主题以 `feat` 开头且不含 `BREAKING CHANGE`，正文按全局约定的结构写。`git push` 与开 PR 前需要用户确认。
- 本变更完成后不合并 main，接着在同一分支实现变更 ② `official-account-trigger-v2` 与变更 ③。
- 合并 main 之前，依次归档三个变更，把 `official-account/*` 同步为主 spec，并更新 `wechat-work/credentials`。
