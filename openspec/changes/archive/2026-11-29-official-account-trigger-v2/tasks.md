# Tasks

前置条件：变更 ① `official-account-v2-executor` 已在 `feat/official-account-v2` 分支上完成并提交。

## 1. 测试辅助与 v1 表征（design D7）

- [x] 1.1 `test/helpers/fakeWebhookFunctions.ts` 新增以下可选项，默认值保持现有行为：`rawBody`、`typeVersion`（默认 1）、`headers`、`logger.warn` 的 mock；并把伪造的 `returnJsonArray` 改为与 n8n-core 一致（元素已有 `json` 键时不再包一层）。`test/helpers/wecomCrypto.ts` 新增三参数签名函数 `officialSign`。
  - 验证：企业微信现有测试不修改，全部通过。
- [x] 1.2 在修改 Trigger 之前，新增 `test/nodes/WechatOfficialAccount/trigger.test.ts` 的 v1 表征用例，覆盖：
  - GET 验证返回 echostr；
  - 明文、兼容、安全三种模式各自的现有输出；
  - 签名缺失或错误时抛错。
  - 验证：基于当前代码 `npm test` 通过；后续任务不得修改这些断言。

## 2. 共用模块（design D1）

- [x] 2.1 新增 `utils/CallbackParser.ts`，迁入 `parseCallbackXml`；`nodes/WechatWork/CallbackParser.ts` 改为再导出它。
  - 验证：`test/nodes/WechatWork/CallbackParser.test.ts` 不修改即通过。
- [x] 2.2 新增 `utils/PassiveReply.ts`，提供 `cdata`、`toXmlTree`、`resolveTriggerValue`、`isNodeOfType`、`findUniqueUpstreamTrigger`、`buildReplyXml`。企业微信的 `actions/response/index.ts` 改为调用它们，并保留原有导出与报错文案。
  - 验证：
    - `git diff --stat test/nodes/WechatWork` 为空；
    - `npm test` 通过；
    - `npm run lint` 0 个错误；
    - 新增 `test/utils/PassiveReply.test.ts`，覆盖 Trigger 查找的 0 个、1 个、多个，以及包名前缀和表达式求值。

## 3. Trigger v2（spec: official-account/callback，design D2–D4）

- [x] 3.1 Trigger 改为 `version: [1, 2]`，完成以下改动：
  - 新增仅 v2 显示的 `responseMode`；
  - 声明 v2 专用、必填的同名 `aesKey`；
  - POST webhook 的 `responseMode` 表达式改为 `=== "immediate" ? "onReceived" : "responseNode"`；
  - 更新 description、activationMessage、subtitle；
  - 把现有函数体原样移为 `webhookV1`，入口按 typeVersion 分流。
  - 验证：
    - 1.2 的 v1 表征用例不修改即通过；
    - `npm run lint` 与 `npx tsc --noEmit` 通过；
    - 在本地 n8n 中，v1 与 v2 Trigger 都能打开；v2 切换加解密方式时，aesKey 的显示与必填正确。① 已验证同名参数加 `@version` 可行，这里重点确认叠加 `encryptType` 条件后的表现；不可行时，停下来回到 spec 讨论。
- [x] 3.2 实现 `validateOfficialAccountConfig`，以及 `webhookMethods.default`（`checkExists`、`create`、`delete`）。只有 v2 在激活时校验。
  - 验证：单元测试覆盖以下情况，并断言 v1 的 `create` 始终返回 true：
    - Token 含空格、过短、过长、含符号；
    - 安全模式下 aesKey 为 42 个字符或含非法字符；
    - 明文模式下 aesKey 为空也能通过。
- [x] 3.3 实现 v2 的 GET 验证与 POST 处理，即 D4 的完整流程：rawBody、JSON 判定、模式一致性、明文验签、加密模式验签解密、AppID 核对、`parseCallbackXml`、两种响应方式。
  - 验证：`trigger.test.ts` 覆盖 spec 中 v2 的全部场景，每个拒绝场景都断言 403、`logger.warn` 的原因，以及没有返回 workflowData。具体包括：
    - 不依赖 signature；
    - AppID 不一致；
    - 兼容模式以密文为准；
    - 多行文本保留空行；
    - 嵌套事件转为数组；
    - 超长 MsgId 保留为字符串；
    - 同一消息在明文模式与安全模式下输出完全相同；
    - 立即返回先以空串应答。

## 4. 被动回复 v2（spec: official-account/callback，design D5、D6）

- [x] 4.1 六个回复操作各自导出 `build(ctx, i)`，读取现有参数名，音乐放在 `Music` 中，图文的 ArticleCount 取文章数。
  - 验证：单元测试逐个断言 build 的结果，空的可选字段被剔除。
- [x] 4.2 用 D5 的流程替换 ① 中的过渡实现，覆盖以下几点：Trigger 查找与参数求值、响应方式判定（v1 Trigger 视为被动回复）、只应答第一个 item、明文与加密两种应答、`<` `>` `&` 原样送达、`]]>` 转义、输出 success 与 responded；所有报错带 itemIndex。
  - 验证：用新用例替换 ① 在 `test/nodes/WechatOfficialAccount/response.test.ts` 中的两条过渡实现用例，覆盖以下场景，每个报错场景都断言没有调用 `sendResponse`，且报错带 itemIndex：
    - Trigger 改名后仍能找到；
    - 没有 Trigger、有多个 Trigger、Trigger 为立即返回时分别报错；
    - 上游为 v1 Trigger；
    - Trigger 参数为表达式；
    - 3 个 item 只应答一次，其余 item 输出 `responded: false`；
    - 安全模式应答解密后，AppID 与主节点凭证一致；
    - 内容含 `]]>`；
    - 内容为 `a < b & c > d` 时，应答明文中的文本与填写的一致；
    - 图文消息有两篇文章。
- [x] 4.3 `legacyExecute` 中音乐回复的键改为 `Music`，其余逻辑不动。① 的 v1 表征测试没有覆盖音乐回复，不修改任何 v1 断言，改为新增 v1 音乐回复用例。
  - 验证：
    - 新增的 v1 音乐回复用例断言应答中包含 `<Music>`，不再出现 `<Video>`；
    - `v1.test.ts` 与 `v1.supplement.test.ts` 不修改即通过。

## 5. 文档（design D8）

- [x] 5.1 改写 README 公众号的「Trigger」与「被动回复」章节，内容见 design D8：
  - 配置项与两种响应方式的适用场景；
  - 数据格式须选 XML；
  - 主节点与 Trigger 须使用同一公众号的凭证；
  - 换用 v2 后需要更新服务器地址；
  - v1 的已知问题：Trigger 明文模式压缩空白、被动回复把 `<` `>` 转义显示；
  - 「节点版本」中列出 v1 的例外：音乐回复改为 `<Music>`。
  - 验证：README 中出现上述内容，字段名与节点表单一致。
- [x] 5.2 按 design D9 更新 CLAUDE.md：
  - 「公众号节点 v1 执行路径冻结」补充例外：只允许经立项的共享层缺陷修复，并在 README「节点版本」中列出；
  - 结构说明登记 `utils/CallbackParser.ts`、`utils/PassiveReply.ts`。
  - 验证：CLAUDE.md 中出现上述两处表述。

## 6. 集成验收

- [x] 6.1 全量检查，以下命令全部通过：
  - `npm run lint`：0 个错误，只有 `icon-prefer-themed-variants` 警告；
  - `npx tsc --noEmit`；
  - `npm test`；
  - `npm run build`；
  - `openspec validate official-account-trigger-v2 --strict`。
  - 验证：记录各命令的退出码。
- [x] 6.2 在本地 n8n 中实测。前提：有公众号或测试号，并有微信能访问的公网 HTTPS 地址（例如内网穿透）。
  - 实测方式：沿用变更 ① 的命令行方式（`/tmp/n8n-cli`：curl 登录 REST 接口、建临时工作流并激活、读执行记录）；拒绝场景可以在本机构造签名与密文请求直接 curl 到 webhook，不必经过微信。
  - 用于实测的公众号是正式号，可以切换加密模式；但修改服务器地址与加密模式会影响它现有的回调，动手前先与用户确认。
  - 实测项：
    - v2 Trigger 在三种加解密方式下的服务器配置验证；
    - 粉丝消息触发工作流，多行文本保留空行；
    - 立即返回下，耗时 10 秒的工作流只执行一次；
    - 被动回复下，文本、图片、音乐、图文都能回复成功；
    - 安全模式下的加密回复；
    - 节点配置与后台模式不一致、后台数据格式为 JSON 时，返回 403，日志原因正确；
    - v1 Trigger 加 v1 被动回复的旧工作流仍能正常应答；
    - 企业微信 Trigger 回归。
  - 验证：逐项记录结果，无法构造的项写明原因。
- [x] 6.3 本变更跨 `utils`、企业微信与公众号，并涉及 webhook 响应，按高风险档处理：实现完成后派一个新上下文的 reviewer，对照 proposal、spec、design 审查完整 diff。
  - 验证：reviewer 提出的问题全部修复，或者逐条说明不修的理由，然后复跑 6.1。

## 7. `]]>` 处理（真机验证后补充，design D10）

- [x] 7.1 更新规划产物：公众号 spec 的「回调内容解析」「被动回复消息」，新增 `wechat-work/callback` 的 MODIFIED delta，design D10，proposal。
  - 验证：`openspec validate official-account-trigger-v2 --strict` 通过。
- [x] 7.2 `parseCallbackXml` 容错未拆分的 `]]>`。
  - 验证：新增 `test/utils/CallbackParser.test.ts`，覆盖以下情况；`test/nodes/WechatWork/CallbackParser.test.ts` 不修改即通过：
    - 未拆分的 `]]>` 后面是普通文字、`<`、`&`、换行；
    - 一段文本中有多个 `]]>`；
    - 按标准拆分的 CDATA 解析结果不变；
    - 嵌套元素与数字字段不受影响。
  - 公众号 v2 Trigger 的明文与安全模式各加一条用例：粉丝文本含 `]]>`。
- [x] 7.3 `buildReplyXml` 改为自行序列化：不含 `]]>` 的字符串写成单段 CDATA，含 `]]>` 的改用实体转义且不用 CDATA。
  - 验证：
    - `test/utils/PassiveReply.test.ts` 覆盖两种字符串、字面量 `&amp;`、数值、嵌套对象与数组；
    - 公众号 `response.test.ts` 的 `]]>` 用例改为断言 Content 不使用 CDATA、解析后文本一致；
    - 企业微信 `response.test.ts` 只修改「文本中包含 ]]> 时解密后内容不变」这一条，其余不动；
    - `v1.test.ts` 与 `v1.supplement.test.ts` 不修改即通过。
- [x] 7.4 README：公众号「被动回复操作」与 Trigger 输出、企业微信「被动回复」中说明 `]]>` 的处理；v1 的已知问题中补充 `]]>`。
  - 验证：README 中的描述与实现一致。
- [x] 7.5 验收：
  - 复跑 6.1；
  - 在真机验证工作流上复测（测试号只有明文模式）：粉丝发送含 `]]>` 与换行、`]]>` 之后没有 `<` 或 `&` 的文本，Trigger 输出完整；回复含 `]]>` 的文本时，粉丝看到完整内容。`]]>` 之后带 `<` 或 `&` 的情况受 n8n 预解析限制，只用安全模式的单元测试覆盖；
  - 派新上下文的 reviewer 审查第 7 节的 diff。
- [x] 7.6 处理第 7 节的审查意见（design D4、D10 已同步）：
  - 公众号 v2 加密模式改为从 n8n 预解析结果 `body.xml.encrypt` 取 Encrypt；
  - `parseCallbackXml` 改为先按标准解析，标准解析失败或有元素同时含 CDATA 与非空白文本时才容错；容错预处理改为线性实现；
  - spec 与 README 写明无法区分的情况；README 修正 v1 安全模式的表述，企业微信章节写明是推断。
  - 验证：
    - 兼容模式下粉丝文本含 `<Encrypt>` 字样时仍正常处理；
    - 审查列出的合法 XML 反例中，CDATA 之间夹空白、同名元素跨元素合并、同名元素嵌套的解析结果与标准解析一致；
    - 恶意输入（大量未闭合的 CDATA 开头、`<a><![CDATA[x]]> </a>` 重复）在 1MB 规模下耗时随规模线性增长；
    - 复跑 6.1。

## Workflow follow-up

- 在 `feat/official-account-v2` 分支提交。提交主题以 `feat` 开头，不含 `BREAKING CHANGE`。`git push` 与开 PR 前需要用户确认。
- 本变更完成后不合并 main，接着实现变更 ③。
- 合并 main 前，依次归档三个变更，把 `official-account/callback` 同步为主 spec。
