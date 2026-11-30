# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/official-account/*/spec.md`。本变更建立在 ① `official-account-v2-executor` 与 ② `official-account-trigger-v2` 之上，三者在同一分支完成后一起发布。

**① 提供的基础**：
- v2 由 `utils/WechatExecutor.ts` 分发，优先级为 `execute` > `buildRequest` > routing。
- v1 的执行器只按 routing 声明的键名取参，不认识 `buildRequest` 与 `pagination`。所以：
  - 只加在 `buildRequest`、`pagination` 上的修复，天然只对 v2 生效；
  - 改 routing 声明、默认值、选项和 required，会同时作用于 v1。

**执行器现状**：
- `Pagination` 只有 `{ itemsField, cursorParam, nextCursorField }` 一种游标形式。
- `parseFullResponse` 只按 `Content-Disposition: attachment` 识别文件。① 实测：获取永久素材（图片）返回 `attachment; filename="0.jpg"`，不带 content-type；获取临时素材也带附件头；v2 都能输出二进制。

**① 落地后的其他现状**：
- v1 由 `v1.test.ts`（9 条）与 `v1.supplement.test.ts`（4 条）锁定，二者都没有覆盖 getFans、deleteDraft、getSession、deleteAccount、listComment、getMessageList。
- `executor.test.ts` 的「数值为 0 的字段照常发送」以 v2 的 listComment 为例，`msg_data_id` 传的是字符串 `'2247483817'`。
- `draft/getProductionDom.operation.ts` 不在任何 index 中，但 NodeMap 里残留 `'getProductionDom'`（HEAD 上就有，① 未清理）。
- ① 新增了资源「通用接口」，它的操作默认值已经是 `request`。
- README 已有「节点版本」差异清单，列出 v2 与 v1 的行为差异。
- CLAUDE.md 中「公众号节点 v1 执行路径冻结」的共享层修复例外由变更 ② 加入，本变更的 D6 依赖它。

**② 落地后的现状**（提交 `1d6ee35`，已归档为 `archive/2026-11-29-official-account-trigger-v2`）：
- CLAUDE.md 已加入 v1 共享层缺陷修复的例外；README「节点版本」已有 v1 例外清单，目前列有音乐回复改为 `<Music>`。
- 被动回复的 6 个操作文件新增了 `build` 导出，资源级 `execute` 已替换为 v2 实现；D7 对这些文件只改文案，不受影响。
- ② 在本地 n8n 2.49.8 上实测了同名参数加 `@version`、再叠加其他 displayOptions 条件的模式（Trigger 的两份 `aesKey`，叠加 `encryptType`）：v1、v2 各自只显示一份，v2 的必填标记正确。

**接口实测数据**（测试公众号，经 ① 的通用接口调用）：
- getFans 拉到最后一页之后，再以上页的 next_openid 请求，返回 `{"total":2,"count":0,"next_openid":""}`，没有 `data`。
- getFans 的 qs 中带空的 `next_openid=` 时，接口从头开始拉取。
- 黑名单为空时，getBlacklist 返回 `{"total":0,"count":0}`，没有 `data` 与 `next_openid`。
- getTagFans 拉完最后一页后再请求，以及标签下没有粉丝时，都返回 `{"count":0}`，没有 `data` 与 `next_openid`。
- getSession 以 GET 加 qs 请求时正常返回；以 POST 把 openid 放在 body 中时返回 40003，参数不生效。
- deleteAccount 以 POST 加 body 删除新建的临时客服账号成功。
- getBlacklist 的请求体为 `{}` 时返回 44002「empty post data」，带 `{"begin_openid":""}` 时正常。v2 的 `pruneEmpty` 会把留空的起始OpenID 剔除成 `{}`，所以 v2 的 getBlacklist 另有 `buildRequest`，留空时以空串发送，返回全部的首页同样带空串（任务 7.2 实测发现）。
- getMessageList 无记录时返回 `{"recordlist":[],"number":0,"msgid":0}`；queryBlockTmplMsg 无记录时返回 `{"msginfo":[],"errcode":0,"errmsg":"ok"}`。

**审计结论**：见对话记录中的审计清单，本设计只引用需要决策的部分。

**两条已定原则**：
- **宽口径**：按现有配置必然失败、参数不生效或结果必空的，v1 一并修；在 v1 下能正常工作、改动会改变结果的，只在 v2 改。
- **不重排参数结构**：v2 只新增参数，不得更改已有参数的 name 与选项的 value。

## Goals / Non-Goals

**Goals:**
- 9 个列表接口共用同一套「返回全部」逻辑，翻页差异只体现在声明中。
- 修复集中在各操作自己的文件里，不在执行器中为单个操作写特判。
- 企业微信的分页与附件解析行为不变。

**Non-Goals:**
- 不合并菜单、草稿两组文件中重复的参数定义。
- 不为没有括号的 displayName 补字段名，不调整素材操作名的英文后缀。

## Decisions

### D1 `Pagination` 扩展为三种翻页方式

`utils/WechatExecutor.ts` 中的 `Pagination` 改为联合类型。没有 `kind` 字段的旧写法（企业微信的 `cursorPagination`）继续走原有的翻页逻辑，行为与测试都不变；下表的规则只用于显式声明了 `kind` 的写法。

| 类型 | 字段 | 翻页与结束规则 |
|---|---|---|
| `cursor` | `itemsPath`（支持点号路径，如 `data.openid`）、`cursorParam`、`nextCursorField`、`wrapKey?`、`pageSizeParam?`、`firstCursor?` | 第一页的游标为 `firstCursor`，没有设置时不携带游标。<br>下一页的游标取响应中的 `nextCursorField`。<br>满足任一条件即结束：本页为空、游标为空、设置了 `pageSizeParam` 且本页数量不足一页。<br>"本页为空"先于游标重复检测。 |
| `offset` | `itemsPath`、`offsetParam`、`countParam`、`totalField` | 第一页的偏移量为 0。<br>下一页的偏移量为当前偏移量加本页记录数。<br>满足任一条件即结束：本页为空、已取记录数不少于 `totalField`。 |
| `maxId` | `itemsPath`、`cursorParam`、`idField`、`pageSizeParam`、`firstCursor` | 第一页的游标为 `firstCursor`。<br>下一页的游标取本页记录中 `idField` 的最大值，不加 1。<br>满足任一条件即结束：本页为空、本页数量不足 `pageSizeParam`。 |

**适配旧字段**：`itemsField` 视为 `itemsPath` 的别名，保持兼容。

**缺少记录字段**：响应中按 `itemsPath` 取不到值（例如 getFans 最后一页、空黑名单都没有 `data`）时，视为本页为空，翻页正常结束，不报错。

**记录字段是对象**：按 `itemsPath` 取到的是单个对象而不是数组时（文档中 queryBlockTmplMsg 的 msginfo 写作对象，实测空结果返回 `[]`），视为只有一条记录。

**游标的类型**：游标按响应中的原始类型回传，数值游标（msgid、largest_id）不转为字符串；只在游标重复检测时按字符串比较。maxId 的 `idField` 按数值取最大值。

**否决的备选（旧写法）**：让没有 `kind` 的旧写法也按 `cursor` 处理。否决原因：企业微信遇到"本页为空但 next_cursor 不为空"时会从继续翻页变成结束，违反"企业微信分页行为不变"的目标；公众号的接口用不到这一情况。

**输出**：
- 记录是字符串且设置了 `wrapKey` 时，输出为 `{ [wrapKey]: value }`；
- 其他记录原样输出。

**各操作的声明**：

| 操作 | 类型 | 参数 |
|---|---|---|
| getFans | cursor | `data.openid`、`next_openid` / `next_openid`、`wrapKey: openid` |
| getTagFans | cursor | `data.openid`、`next_openid` / `next_openid`、`wrapKey: openid` |
| getBlacklist | cursor | `data.openid`、`begin_openid` / `next_openid`、`wrapKey: openid`、`firstCursor: ''` |
| getMessageList | cursor | `recordlist`、`msgid` / `msgid`、`pageSizeParam: number`、`firstCursor: 1` |
| batchGetDraft | offset | `item`、`offset` / `count`、`total_count` |
| batchGetPublish | offset | `item`、`offset` / `count`、`total_count` |
| batchGetMaterial | offset | `item`、`offset` / `count`、`total_count` |
| listComment | offset | `comment`、`begin` / `count`、`total` |
| queryBlockTmplMsg | maxId | `msginfo`、`largest_id`、`id`、`pageSizeParam: limit`、`firstCursor: 0` |

**结束语义的核对结果**（任务 1.1）：
- getMessageList：下一页直接用响应中的 `msgid`，不加 1；返回的 number 与请求的 number 不同即结束；msgid 从 1 开始。
- queryBlockTmplMsg：文档只写"上一页查询结果最大的id，第一次传0"，没有提到加 1，按字面取最大 id 本身；结束条件文档未写，按本页数量不足 `limit` 判定，重复游标由游标重复检测兜底。

getFans、getTagFans 与 getBlacklist 的最后一页已由实测确认，见 Context。

**否决的备选**：为每个操作写自定义 `execute` 实现翻页。否决原因：9 份重复的循环，errcode 与重放处理容易遗漏。

### D2 「返回全部」参数

- 每个列表操作新增 `returnAll` 参数，设置 `displayOptions.show['@version']: [2]`。它是 boolean，description 使用 lint 规定的英文，中文说明放在 hint。
- **翻页参数在开启时隐藏**：`next_openid`、`begin_openid`、`offset`、`begin`、`msgid`、`largest_id` 加上 `displayOptions.hide.returnAll: [true]`。v1 没有 `returnAll`，隐藏条件不会成立，界面不变。
- **每页数量参数照常显示**：`count`、`number`、`limit` 作为每页大小。
- **执行**：执行器在 `returnAll` 为 true 时调用 `requestAllPages`，不读取被隐藏的起始参数，从首页开始。
- **获取关注用户列表的提示**：hint 说明每页 1 万条，粉丝很多时会输出同等数量的 item。
- **复用方式**：企业微信的 `pageProperties` 用的是 `limit`、`cursor`，与公众号的接口字段名不同，不能直接复用。公众号在 `nodes/WechatOfficialAccount/actions/pagination.ts` 中只提供 `returnAllProperty(hint)` 与 `hideWhenReturnAll(property)` 两个辅助函数。

### D3 仅 v2 的请求修正：通过 `buildRequest` 实现

所有 `buildRequest` 都先调用共用的 `buildRoutingRequest` 取参，再做后处理，避免重复读取参数。

- **数值字段**：
  - 新增共用的 `toInteger(value, fieldLabel, itemIndex)`，非整数时抛出 `NodeOperationError`，并指出字段名。
  - 用于：留言的 `msg_data_id`、`index`、`user_comment_id`、`begin`、`count`；标签的 `tagid`、`tag.id`；聊天记录的 `starttime`、`endtime`。
  - 参数定义的 type 不改。
- **字符串字段**：「查询发布状态」的 `publish_id` 转为字符串。
- **updateDraft**：
  - `articles` 为空，或超过一篇时，报错；
  - 只有一篇时，取 `articles[0]` 作为对象发送。
- **createDraft、updateDraft**：在 `cover_info.crop_percent_list` 中，剔除 x1、y1、x2、y2 任一为空的项。列表为空时，删除 `cover_info`。两个操作共用同一个清理函数；updateDraft 一项由实现时发现，经用户确认并入。
- **sendMessage**：
  - 请求体只组装 `touser`、`msgtype`、`[msgtype]` 三项；`customservice.kf_account` 非空时才附带 `customservice`。
  - 按 spec 中的表格校验必填项。表格已按任务 1.1 的核对结果修订：新旧两版文档对 music、news 的必填项说法不一，只校验两版都标为必填的字段，其余交给接口判定。
- **createCustomMenu、createConditionalMenu**：遍历 `button`，`sub_button` 非空的项只保留 `name` 与 `sub_button`。
- **deletePublish**：见 D4。

### D4 删除发布的「删除范围」

- **新增参数** `deleteScope`（仅 v2），选项为 `article`（指定文章，默认）与 `all`（全部文章）。
  - 它不是接口字段，参照 `returnAll`、`responseMode` 的命名惯例。
- **`index` 参数**：
  - v1 原有的 `index`（默认 0）加上 `@version: [1]`；
  - v2 新增一个同名的 `index`：`required: true`，默认 1，`minValue: 1`，只在 `deleteScope = article` 时显示。
- **警告**：`deleteScope = all` 时，显示一条 `notice`：「将删除这次发布的全部文章，且不可恢复」。
- **buildRequest**：`all` 时发送 `index: 0`，`article` 时发送用户填写的位置。
- **否决的备选**：只把 v2 的默认值改为 1。否决原因：填 0 仍然会静默删除全部文章，风险没有消除。

### D5 文件下载的识别（已撤销）

原方案是给执行器加 `detectBinaryByContentType`、`fallbackFileName` 两个配置项，在没有附件头时按 content-type 识别文件。撤销原因：
- ① 实测获取永久素材（图片）与获取临时素材都带附件头，v2 已能正确输出二进制，原方案要解决的问题不存在；
- 「既不是文件也不是 JSON 时报错」已写进 ① 的主 spec `official-account/credentials`（文件响应输出），改动它需要额外的 MODIFIED delta。

高清语音素材的响应头未验证，列为任务 1.1 的可选核对项；确实不带附件头时另行立项。

### D6 共享层修复（v1 与 v2 共用）

- **routing 声明**：
  - getFans：`body` 改为 `qs`；
  - deleteDraft：改为 POST；
  - getSession：改为 GET，参数放 qs；
  - deleteAccount：保持 POST 加 body。依据：新版文档为 POST 加 body（旧版为 GET 加 qs），实测 POST 加 body 删除成功，见任务 1.1。
- **默认值与范围**：
  - listComment 的 `count`：默认 49，`minValue: 1`，`maxValue: 49`；
  - getMessageList：`starttime` 默认 `={{Math.round($now.minus({ hours: 1 }).toSeconds())}}`，`endtime` 保持当前时刻，`msgid` 默认 1，`number` 的 `maxValue` 改为 10000。
- **选项**：uploadTempMedia 新增 `{ name: '缩略图(Thumb)', value: 'thumb' }`，显示名按 lint 规则 `node-param-display-name-miscased` 用 Title Case，与同组选项一致。news 保留，并在 hint 中注明接口不支持。
- **required**：按 spec 补齐。collection 上无效的 required 删除，必填性改由 v2 的本地校验保证。
- **删除文件**：删除 `draft/getProductionDom.operation.ts`。它不在任何 index 中，对外不可见；NodeMap 中残留的 `'getProductionDom'` 一并删除。
- **NodeMap**：类型文件同步，① 已修正的部分（customerService、response、generic）不再重复处理。
- **前提**：v1 的这些修改属于 CLAUDE.md 允许的共享层缺陷修复例外（由变更 ② 加入），README「节点版本」中列出。主 spec `official-account/credentials` 的「节点版本划分」仍写着 v1「执行方式不变、输出结构与此前一致」；② 修改 v1 音乐回复的输出键时没有同步这一条，本变更以 MODIFIED delta 把该例外写进去，一并覆盖 ② 与本变更的修改。

### D7 文案修正（只影响显示）

- **范围**：只限审计清单中列出的问题：
  - 复制粘贴错误与错别字；
  - 空的内层 displayName，以及同一表单中重名的参数；
  - 抄错的 hint；
  - 不生效的 `minItems`、`maxItems`、fixedCollection 上的 `minValue`、`maxValue`：删除这些设置；
  - 9 个资源的 operation `default`：改为各自的第一个操作（① 新增的「通用接口」已有默认值 `request`，不在其列）。例外：草稿管理的第一个操作「设置草稿箱开关」没有必填参数、checkonly 默认 0，官方文档写明开关「开启后不可逆」，作为默认操作有误触风险，经审查发现、用户确认，默认操作改为「获取草稿列表」(`batchGetDraft`)；
  - ~~括号里不是接口字段原名的约 15 处，例如 `Type` 改为 `type`~~：已取消。这些都只是首字母大小写不同，改为小写会触发 lint 规则 `node-param-display-name-miscased`（参数显示名与选项名都要求 Title Case），该规则不在允许豁免的清单中，经用户确认保留现状；
  - 4 个操作名：
    - 「草稿箱开关设置」改为「设置草稿箱开关」；
    - 「发布状态查询」改为「查询发布状态」；
    - 「客服输入状态」改为「设置客服输入状态」；
    - 「音乐(Music)」改为「回复音乐消息」。
  - 同步修改它们的 `action`。
  - 被动回复「回复图文消息」的两处，由变更 ② 实现时发现：
    - `multipleValueButtonText` 的值是占位的 `'aaa'`，改为与该字段 placeholder 一致的「添加图文消息」；
    - 文章链接(Url) 的 description 是从图片链接(PicUrl) 抄来的图片尺寸说明，改为说明点击后跳转的文章链接。
- **routing 表达式笔误**：例如 `$parameters.`、缺少 `$`，一并改正。执行器只使用其中的键名，所以不影响行为。
- **执行方式**：作为纯机械改动单独提交，可以交给 sonnet 实现。提交前用 `git diff` 确认只改了 displayName、name（选项显示名）、action、hint、description、placeholder、typeOptions 与 operation default，没有改动任何参数的 `name` 与选项的 `value`。

### D8 测试

- **`test/utils/WechatExecutor.test.ts`**，新增以下用例：
  - 三种翻页方式各自的结束条件；
  - 本页为空时先于游标重复检测；
  - `wrapKey` 包装；
  - 中途 errcode 报错；
  - 响应缺少记录字段时视为空页。
- **按资源的测试文件**：在 `test/nodes/WechatOfficialAccount/` 下新增 `user.test.ts`、`draft.test.ts`、`publish.test.ts`、`customerService.test.ts`、`menu.test.ts`、`material.test.ts`、`comment.test.ts`，覆盖各 spec 的场景，每个文件都包含：
  - v1 与 v2 在共享层修复上的一致性；
  - v2 专有行为；
  - 多 item 与 pairedItem。
- **约束**：
  - ① 的 `v1.test.ts`、`v1.supplement.test.ts` 没有覆盖 D6 涉及的操作，保持不修改；
  - D6 修复后的 v1 请求由各资源测试文件中新增的 v1 用例锁定，并在提交信息中列出受影响的操作；
  - ① 的 `executor.test.ts` 中以 listComment 为例的 v2 用例，随 D3 的 `toInteger` 更新为数值断言。

## Risks / Trade-offs

- [共享层修复改变了 v1 的请求，例如 getFans 的参数从 body 移到 qs] → 只修宽口径范围内的问题；README 的变更说明中列出受影响的操作。
- [翻页的结束语义与文档不符，导致漏页或多请求一次] → 实现前核对文档，单元测试按文档样例构造多页响应，本地对至少 3 个列表接口做实测。
- [「返回全部」在大账号上输出过多 item] → hint 提示风险；不设硬上限，保持与企业微信一致。
- [文案修正的 diff 很大，掩盖了功能改动] → 单独提交，并用 diff 核对只改了显示字段。
- [同名的两份 `index` 参数] → ① 已在本地 n8n 2.49.8 验证同名参数加 `@version` 可行；② 进一步实测了同名 `aesKey` 加 `@version`、再叠加 `encryptType` 条件的模式，显示与必填标记都正确。`index` 叠加 `deleteScope` 属于同一模式，风险较低，任务 5.5 的实测保留。
- [删除类实测误删测试公众号上的现有数据] → 用于实测的公众号上已有已发布文章与客服账号。删除发布、删除草稿、删除客服账号的实测，必须先新建测试数据再删除，不得删除现有数据。

## Migration Plan

- 在 `feat/official-account-v2` 分支上，于 ②之后实现。三个变更依次归档后，只合并一次 main。
- v1 工作流的受影响面只限于 D6：getFans、deleteDraft、getSession 的请求方式（deleteAccount 经核对保持不变），listComment 与 getMessageList 的默认值，新增的 thumb 选项，以及 required 标记。这些追加到 README「节点版本」中已有的 v1 例外清单（由变更 ② 建立），变更说明中同样列出。
- README「节点版本」的 v2 差异清单补上本变更的 v2 新行为：返回全部、删除范围、发送客服消息的本地校验、数值字段的类型转换。
- 回滚：回退 npm 版本。
