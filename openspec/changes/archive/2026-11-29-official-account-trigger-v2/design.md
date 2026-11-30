# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/official-account/callback/spec.md`。本变更建立在变更 ① `official-account-v2-executor` 之上。

**① 已完成的部分**
- 主节点为 `version: [1, 2]`，v2 由 `utils/WechatExecutor.ts` 的公众号执行器逐项分发。
- response 资源原有的 `execute(ctx)` 已改名为 `legacyExecute`，供 v1 使用。
- v2 的 `response.execute(ctx, i)` 目前是过渡适配，本变更会替换它。
- `test/nodes/WechatOfficialAccount/response.test.ts` 已有两条过渡实现用例，其中「2 个 item 只输出 1 个」与本变更的规格（其余 item 输出 `responded: false`）冲突，需要替换。
- v1 由 `v1.test.ts`（9 条）与 `v1.supplement.test.ts`（4 条）锁定：
  - 被动回复只覆盖回复文本的明文与安全模式，没有覆盖音乐回复；
  - 已按现状锁定一个缺陷：内容中的 `<`、`>` 被转义后显示（`&amp;` 被还原，`&lt;`、`&gt;` 仍留在 CDATA 中）。
- 同名参数加 `@version` 的做法已在本地 n8n 2.49.8 上验证：同名 `resource` 在 v1、v2 节点中各自正常显示。
- CLAUDE.md 目前写「公众号节点 v1 执行路径冻结」，没有为共享层缺陷修复留出例外。

**现有 Trigger（`WechatOfficialAccountTrigger.node.ts`）**
- 两个 webhook 共用 path `official-account`：GET 为 `onReceived`，POST 固定为 `responseNode`。
- 所有模式都先校验 `signature`，失败时抛 `NodeOperationError`，n8n 会返回 500。
- 明文模式与兼容模式直接输出 `body.xml`。
- 安全模式先解密，再用 `xml2obj` 转换，对每个字段只取 `Object.values(...)[0]`。

**n8n 2.49.8 对请求体的处理**
- `text/xml` 请求体由 xml2js 解析，参数为 `normalize: true, normalizeTags: true, explicitArray: false`。
- `normalize` 会把连续空白替换为一个空格；值全部是字符串。
- 原始请求体保存在 `req.rawBody`，n8n-workflow 1.120 的类型声明了 `express.Request.rawBody: Buffer`。

**协议（服务号文档《消息加解密说明》）**
- 安全模式只校验 `msg_signature`，"不要使用 signature 验证"。
- 兼容模式下，可以回复明文，也可以回复密文。
- 解密后明文末尾的 AppID 需要开发者自己核对。
- 数据格式可以配置为 JSON 或 XML。
- URL 验证沿用现有实现：GET 请求以 `signature` 校验，以明文返回 `echostr`。

**可复用的企业微信实现**
- `nodes/WechatWork/CallbackParser.ts` 的 `parseCallbackXml`。
- `nodes/WechatWork/actions/response/index.ts` 的 `cdata`、`toXmlTree`、`resolveTriggerValue`，以及上游 Trigger 的查找与校验。
- 企业微信测试从原路径引用 `parseCallbackXml` 与 `cdata`。

**n8n 限制**：节点只能读取自己所选的凭证，无法读取上游 Trigger 的凭证实例。

## Goals / Non-Goals

**Goals:**
- v2 Trigger 在三种加密模式下的输出完全一致，且与 Wechat Work Trigger 采用同一套解析规则。
- 所有拒绝路径都返回 403 并写日志，便于用户从 n8n 日志排查后台配置。
- v1 Trigger 与 v1 被动回复除音乐回复外行为不变，用表征测试锁定。

**Non-Goals:**
- 不支持 JSON 数据格式，不对微信重试去重。
- 不调整被动回复的参数名与参数结构，只新增 v2 需要的读取逻辑。

## Decisions

### D1 共用代码搬到 `utils/`

**新增两个模块**
- `utils/CallbackParser.ts`：迁入 `parseCallbackXml`，逻辑不变。`nodes/WechatWork/CallbackParser.ts` 改为从这里再导出。
- `utils/PassiveReply.ts`，包含以下函数：
  - `cdata`、`toXmlTree`；
  - `resolveTriggerValue`：在当前 item 上下文中求值上游 Trigger 参数中的表达式；
  - `isNodeOfType(type, name)`：兼容社区节点的包名前缀；
  - `findUniqueUpstreamTrigger(ctx, typeName, itemIndex, labels)`：返回唯一的上游 Trigger 及其参数，没有或有多个时抛出带说明的 `NodeOperationError`，文案由 `labels` 提供；
  - `buildReplyXml(reply)`。

**企业微信侧**：`nodes/WechatWork/actions/response/index.ts` 改为调用上述函数。原有导出 `cdata`、`TRIGGER_NODE_TYPE`、`isWechatWorkTrigger` 保留，报错文案不变。

**否决的备选**：公众号直接 import 企业微信的文件。否决原因与变更 ① 的 D1 相同。

### D2 Trigger 的版本与参数

**版本**：`version: [1, 2]`。

**参数**：
- `token`、`encryptType` 两个版本共用。
- `aesKey` 声明两份：
  - v1 原样保留，非必填；
  - v2 新增一份同名参数，`required: true`，用 `@version: [2]` 加上 `encryptType` 为兼容或安全模式时显示。
  - 原因：v1 兼容模式下 aesKey 实际不会被使用，已有工作流可能把它留空。如果直接改成必填，这些 v1 节点会在编辑器中显示参数问题。
- `responseMode` 只在 v2 显示，取值为 `immediate`（立即返回）和 `passive`（被动回复），默认 `immediate`。

**POST webhook 的 `responseMode` 表达式**：`={{$parameter["responseMode"] === "immediate" ? "onReceived" : "responseNode"}}`。
- v1 没有这个参数，取到的是 undefined，因此仍然是 `responseNode`，行为不变。
- 否决的备选：照抄企业微信的 `=== "passive" ? "responseNode" : "onReceived"`。否决原因：v1 会被静默改为 `onReceived`。

**凭证**：保持 `required: true`。

**说明文案**（两个版本都生效，只改显示）：
- description：描述"接收公众号推送的消息与事件"；
- activationMessage：说明在公众号后台「设置与开发 - 基本配置 - 服务器配置」中填写 URL、Token、EncodingAESKey，并选择 XML 数据格式；
- subtitle：v2 显示「<加解密方式> · <响应方式>」，v1 只显示加解密方式。

### D3 激活时校验

- `webhookMethods.default.create`：只在 `typeVersion >= 2` 时校验，规则见 spec。v1 直接返回 true。
- `checkExists` 返回 false，`delete` 返回 true，与企业微信一致。
- 校验函数 `validateOfficialAccountConfig(token, encryptType, aesKey)` 导出供测试使用。EncodingAESKey 的格式校验复用 `WechatCrypto.parseAesKey`。

### D4 v2 的 webhook 处理

- **分流**：`webhook()` 按 `typeVersion` 分流；`< 2` 调用 `webhookV1`，即现有函数体，原样移出。
- **读取 query**：只取字符串值，用法同企业微信的 `readQuery`。
- **拒绝**：统一用 `reject(ctx, reason)`，返回 403 空响应体，并用 `ctx.logger.warn` 记录原因。
- **GET**：要求 `signature`、`timestamp`、`nonce`、`echostr` 齐全，并以三参数签名校验，通过后以 `text/plain` 返回 echostr。
- **POST** 依次检查：
  1. **读取原始请求体**：取 `rawBody`，转为 UTF-8 文本。`rawBody` 为空时拒绝，原因为"无法读取原始请求体"。
  2. **JSON 判定**：content-type 含 `json`，或去掉前导空白后以 `{` 开头时，拒绝并提示把数据格式改为 XML。随后要求 n8n 已把请求体预解析为以 `xml` 为根的对象，否则拒绝。n8n 的 xml2js 遇错即停、是线性的；通过它的请求体一定是格式正确的 XML，后续自行解析不会落入 sax 出错恢复时的平方级路径（明文模式的签名不覆盖请求体，可被重放附上任意请求体）。
  3. **模式一致性**：以 `encrypt_type === 'aes'` 判断请求是否加密，与 `encryptType` 比对；不一致时拒绝，原因中写明后台的实际模式。
  4. **明文模式**：校验 `signature`，然后用 `parseCallbackXml(raw)` 解析。
  5. **兼容模式与安全模式**：
     - 从 n8n 预解析的请求体 `body.xml.encrypt` 取根节点下的 Encrypt，不是非空字符串时拒绝；验签前不再自行解析请求体，见 D10。
     - 校验 `msg_signature`，不读取 `signature`。
     - 用 `WechatCrypto.decryptMessage` 解密；失败时抛 `NodeOperationError`，description 提示核对 EncodingAESKey，与企业微信一致。
     - 读取凭证中的 `appid`，与 `receiveId` 比对，不一致时拒绝。
     - 用 `parseCallbackXml(message)` 解析解密后的明文。兼容模式下忽略请求体中的明文字段。
  6. **应答**：
     - 被动回复：返回 `{ workflowData }`；
     - 立即返回：先 `status(200).send('')`，再返回 `{ noWebhookResponse: true, workflowData }`。

### D5 v2 被动回复

**替换**：替换 ① 中 response 的过渡实现。`execute(ctx, i)` 的流程如下。

**读取 Trigger 设置**
1. 用 `findUniqueUpstreamTrigger` 按类型 `wechatOfficialAccountTrigger` 查找上游 Trigger。这一步对所有 item 都执行，配置错误会在每个 item 上暴露。
2. 读取并求值 Trigger 的 `token`、`encryptType`（缺省为 `plaintext`）、`aesKey`、`responseMode`。
   - `responseMode` 的缺省值按 `NodeTypeAndVersion.typeVersion` 决定：v1 为 `passive`，v2 为 `immediate`。
   - 得到 `immediate` 时报错，提示把 Trigger 的响应方式改为被动回复。

**生成应答**（`i > 0` 时不应答，返回 `{ success: false, responded: false, reason }`，与企业微信一致）
1. 各回复操作导出 `build(ctx, i)`，读取原有参数名（`Content`、`MediaId`、`Title`、`Description`、`MusicUrl`、`HQMusicUrl`、`ThumbMediaId`、`Articles.item`），返回 MsgType 与消息体：
   - 音乐放在 `Music` 中；
   - 图文的 ArticleCount 取 `Articles.item` 中剔除空字段后仍有内容的文章数，所有字段都为空的文章不发送，使 ArticleCount 与实际发送的篇数一致；
   - 空的可选字段用 `pruneEmpty` 剔除。
   - 隐藏参数 `CreateTime`、`MsgType`、`ArticleCount` 只给 v1 使用，v2 不读取，CreateTime 取当前时间。
2. 接收方取 `ToUserName`，发送方取 `FromUserName`，两者为空时报错。
3. 用 `buildReplyXml` 生成明文 XML。不含 `]]>` 的文本放在单段 CDATA 中，`<`、`>`、`&` 原样写入，不沿用 v1 的 `&amp;` 还原；含 `]]>` 的文本改用实体转义，见 D10。
4. 兼容模式与安全模式下：
   - 先用 `parseAesKey` 校验 Trigger 的 EncodingAESKey，失败时报错说明是上游 Trigger 的问题；
   - 再读取主节点凭证的 `appid`，调用 `WechatCrypto.encryptResponse` 加密。
5. `sendResponse` 发出应答，节点输出 `{ ...reply, success: true, responded: true }`。

**报错**：以上所有报错都带 itemIndex（变更 ① 的过渡实现沿用 v1 代码，报错缺少 itemIndex）。

**AppID 来源**：只能用主节点的凭证，见 Context 中的 n8n 限制。Trigger 侧已经核对过 AppID，两个节点使用同一公众号的凭证时，结果一致。

**否决的备选**：让 Trigger 在输出中附带 AppID。否决原因：会在回调数据里混入非微信字段，而且它和主节点必填的凭证是重复的信息。

### D6 v1 的共享层修复

`legacyExecute` 中 music 分支的键从 `Video` 改为 `Music`，其余逻辑不动（包括 `&amp;` 还原的写法）。

① 的 v1 表征测试没有覆盖音乐回复，不需要修改任何 v1 断言：
- 新增一条 v1 音乐回复用例，断言应答中有 `<Music>`、没有 `<Video>`；
- `v1.test.ts` 与 `v1.supplement.test.ts` 保持不变，两者在本变更后原样通过。
- 提交信息中写明这是对 v1 的共享层修复。

### D7 测试

**测试辅助**：`test/helpers/fakeWebhookFunctions.ts` 新增以下可选项，默认值保持企业微信测试的现有行为：
- `rawBody`：字符串或 Buffer；
- `typeVersion`：默认 1；
- `headers`；
- `logger.warn` 的 mock。

同时把伪造的 `returnJsonArray` 改为与 n8n-core 一致（元素已有 `json` 键时不再包一层），与 ① 对 `fakeExecuteFunctions` 的处理相同，使 v1 Trigger 表征用例反映真实输出。企业微信测试不受影响。

另新增三参数签名辅助函数 `officialSign(token, timestamp, nonce)`。密文样本用 `wecomEncrypt(message, appid)` 构造，算法与企业微信相同，receiveId 填 AppID。

**测试文件**：
- `test/nodes/WechatOfficialAccount/trigger.test.ts`：
  - 先写 v1 表征用例：明文、兼容、安全三种模式各自的现有输出，以及签名失败时抛错；
  - 再覆盖 spec 中 v2 的全部场景；
  - `validateOfficialAccountConfig` 的激活校验。
- `test/nodes/WechatOfficialAccount/response.test.ts`：替换 ① 的两条过渡实现用例，覆盖 v2 的全部前置条件、六种回复、明文与安全模式应答（解密后核对 AppID）、`]]>` 转义、`<` `>` `&` 原样送达、多 item、报错带 itemIndex，以及 v1 音乐回复的 `<Music>`。

**回归**：企业微信测试不修改，全部通过。

### D8 README

改写公众号的「Trigger」与「被动回复」章节，说明以下几点：
- v2 的配置项与两种响应方式的适用场景：工作流慢（例如接入 AI）时，用「立即返回」配合客服消息；未认证订阅号没有客服接口，只能用被动回复，并且要在 5 秒内完成。
- 后台数据格式须选 XML。
- 主节点与 Trigger 须选同一公众号的凭证。
- 换用 v2 Trigger 会生成新的 webhook URL，需要到后台更新服务器地址并重新验证。
- v1 的已知问题：Trigger 明文模式会压缩空白；被动回复会把内容中的 `<`、`>` 转义后显示。
- v1 被动回复配合 v2「立即返回」Trigger 时，回复不会生效。
- 「节点版本」中列出 v1 的例外：音乐回复改为 `<Music>`。

### D9 项目约定同步

CLAUDE.md 的改动：
- 「兼容与依赖」中「公众号节点 v1 执行路径冻结（包括只处理第 0 个 item），v2 与企业微信共用 `utils/WechatExecutor.ts`」补充例外：只允许经立项的共享层缺陷修复（例如本变更的音乐回复、变更 ③ 的共享层修复），并在 README「节点版本」中列出。
- 结构说明登记 `utils/CallbackParser.ts`、`utils/PassiveReply.ts`。

### D10 `]]>` 的处理（真机验证后补充）

**真机证据**（测试号，明文模式）
- 推送方向：粉丝发送含 `]]>` 的文本时，微信直接把原文放进 CDATA，不拆分。原 `parseCallbackXml` 只取第一段 CDATA，`]]>` 之后的内容被截掉；如果后面还有 `<` 或 `&`，解析直接失败，Trigger 返回 500，微信重试。
- 回复方向：对比 6 种写法后确认，微信只读取元素的第一段内容。
  - 单段 CDATA 中的 `<`、`>`、`&`、换行、字面量 `&amp;` 都能原样显示；
  - 按 XML 标准把 `]]>` 拆成 `]]]]><![CDATA[>` 时，粉丝只看到第一段；CDATA 中夹转义文本也一样；
  - 不用 CDATA、改用实体转义时，内容（包括 `]]>`）完整显示。
- xml-js 输出普通文本时，会先把 `&amp;` 还原成 `&` 再统一转义，字面量 `&amp;` 会丢失，所以实体转义不能交给 xml-js 完成。

**n8n 的限制**：n8n 2.49.8 在调用节点之前，会用 xml2js 解析 `text/xml` 请求体；typeVersion 大于 1 的节点无法跳过这一步，解析失败时直接返回 422。所以明文模式与兼容模式下，粉丝文本含未拆分的 `]]>`、后面还有 `<` 或 `&` 时，节点收不到这条消息，只能在 README 中说明，并建议改用安全模式。安全模式的外层请求体只有 Encrypt，企业微信始终加密，都不受影响。

**验签前取 Encrypt**：加密模式下，必须先取出 Encrypt 才能校验 msg_signature，这一步面对的是未经验签的请求。改为读取 n8n 预解析结果中根节点下的 `body.xml.encrypt`（xml2js，线性），与企业微信一致。粉丝文本中出现 `<Encrypt>` 字样也不会被误取；根节点下有多个 Encrypt 时取到的是数组，按缺少 Encrypt 拒绝。

**接收**：`parseCallbackXml` 先按标准解析。只有以下情况才做容错预处理后重新解析：标准解析失败；解析结果中有元素同时含 CDATA 与非空白文本；或者有元素的文本中出现 `]]>`（粉丝文本以 `]]>` 开头时第一段 CDATA 为空，只剩文本）。容错后重新解析失败、而标准解析成功时，回退到标准解析的结果。
- 容错预处理：对每个叶子元素 `<Tag><![CDATA[…]]></Tag>`，以其后第一个紧跟 `</Tag>` 的 `]]>` 作为 CDATA 的结束；中间内容先把标准拆分序列 `]]]]><![CDATA[>` 还原为 `]]>`，再按标准重新拆分。中间内容的每个 `]]>` 都紧跟 `<![CDATA[`（合法的多段 CDATA）时原样保留。
- 线性实现：明文模式的签名不覆盖请求体，可被重放附上任意请求体，因此容错预处理不能用惰性正则（恶意输入下是平方级，实测 800KB 约 3 秒）。先一次扫描出所有 `]]></Tag>` 的位置并按标签分组，再按顺序处理每个 `<Tag><![CDATA[` 开头，用每个标签各自只前进的指针取其后第一个结束位置，整体为线性。同理，把解析树转换为对象时改为循环赋值，不再用 reduce 加对象展开逐个累加：原写法在不同名子元素很多时是平方级，16000 个约 54 秒，企业微信原有解析器同样存在这个问题。
- 无法区分的情况：粉丝文本本身含 `]]></标签名>` 或 `]]><![CDATA[` 这类与 XML 结构相同的片段时，可能解析失败或被合并；CDATA 段之间夹非空白文本的合法 XML 在触发容错时可能被改写，微信回调不使用这种写法。
- 两组 Trigger 共用，企业微信同样生效。

**回复**：`buildReplyXml` 改为自行序列化，不再经过 xml-js。
- 字符串：不含 `]]>` 时写成单段 CDATA；含 `]]>` 时按 `&`、`<`、`>` 的顺序转义，不使用 CDATA；
- 数值原样写入，数组展开为重复的同名元素，对象递归处理。
- 两组被动回复共用，企业微信同样生效（未做企业微信真机验证，按公众号的真机结论推断）。企业微信原有的 `cdata` 导出保留；锁定拆分写法的企业微信用例 `文本中包含 ]]> 时解密后内容不变` 改为断言 Content 不使用 CDATA、解析后文本不变。
- 加密信封（Encrypt、MsgSignature、TimeStamp、Nonce）仍用 `obj2xml`，其中不会出现 `]]>`。

**范围**：v1 Trigger 与 v1 被动回复执行路径冻结，不做此修复，在 README 中说明。

## Risks / Trade-offs

- [`responseMode` 表达式在 v1 上求值异常，导致 v1 被改成立即返回] → 本地 n8n 实测：v1 Trigger 加 v1 被动回复的工作流仍能正常应答。
- [同名的两份 `aesKey` 参数在编辑器或 lint 中出问题] → ① 已验证同名 `resource` 加 `@version` 可行；`aesKey` 还叠加了 `encryptType` 条件，仍需在任务 3.1 中实测，不可行时回到 spec 讨论。
- [本地实测需要修改公众号后台的服务器配置] → 用于实测的公众号是正式号，改服务器地址与加密模式会影响它现有的回调，实测前先与用户确认。
- [某些部署中拿不到 `rawBody`，例如有前置中间件改写了请求体] → 拒绝并在日志中写明原因；本地实测确认默认部署下可用。
- [主节点与 Trigger 选了不同公众号的凭证，加密应答被微信拒绝] → 无法检测，在 README 中说明。
- [企业微信对 `]]>` 的处理只是推断] → 两组共用同一规则；实体转义是标准 XML，即使企业微信能正确处理多段 CDATA，改用实体转义也不会出错。
- [被动回复模式下，工作流慢时仍会触发重试] → 默认用立即返回，README 中引导。
- [换用 v2 Trigger 后 webhook URL 改变] → README 与 activationMessage 中提示。已有的 v1 Trigger 不受影响。

## Migration Plan

- 在 `feat/official-account-v2` 分支上，于 ① 之后实现，与 ①、③ 一起只合并一次 main。
- 已有工作流：v1 Trigger 与 v1 被动回复保持原样，只有音乐回复改为正确的 `<Music>`。
- 用户改用 v2：重新添加 Trigger 与主节点，到公众号后台更新服务器地址并重新验证。
- 回滚：回退 npm 版本。回退后 v2 Trigger 无法加载，需要换回 v1 Trigger 并更新服务器地址。
