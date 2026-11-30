# Tasks

前置条件：变更 ① `official-account-v2-executor` 与 ② `official-account-trigger-v2` 已在 `feat/official-account-v2` 分支上完成并提交。

## 1. 文档核对（design D1、D3、D6）

- [x] 1.1 对照公众号官方文档，逐项核对以下内容，结论写进任务记录：
  - getMessageList 中 `msgid` 的翻页语义与结束条件；
  - queryBlockTmplMsg 中 `largest_id` 的取值方式；
  - getTagFans 最后一页的返回值（getFans、getBlacklist 已由实测确认，见 design Context）；
  - deleteAccount 的请求方式；
  - sendMessage 各消息类型的必填字段；
  - 可选：获取高清语音素材的响应是否带附件头；不带时另行立项，不在本变更中处理；
  - 可选：`utils/Helpers.ts` 的 `buildUploadOptions` 在二进制没有 `fileExtension`、且按 MIME 推断的扩展名与文件名后缀不同时（如 `a.jpg` 配 `image/jpeg`），上传文件名是否变成 `a.jpg.jpeg`；确认是缺陷且会导致上传失败时，先修改 spec 与 design 再处理。
  - 验证：任务记录中每项都有文档链接或实测记录与结论。凡与 spec 或 design 不一致的，先修改 spec 与 design，再用 `openspec validate official-account-operations-v2 --strict` 校验通过。
  - 任务记录（新版文档为 `https://developers.weixin.qq.com/doc/service/api/...`；旧版 `doc/offiaccount/...` 已下线，引自 Wayback Machine 2025-05 至 06 月的快照；实测用测试公众号经「通用接口」调用）：
    - getMessageList：旧版文档写明 msgid「从1开始」，number「最多10000条」，时段「不能超过24小时」；翻页时「将msgid填进下次请求中」，返回的 number 与请求的不一样即「获取完毕」。新版请求体写作「无」，只有示例。实测无记录时返回 `{"recordlist":[],"number":0,"msgid":0}`。结论：与 design 一致，第一页需要 msgid 为 1，已补进 spec 与 design（`firstCursor`）。文档：`customer/message/api_getmsglist.html`；旧版 `web.archive.org/web/20250623040235/.../Customer_Service/Obtain_chat_transcript.html`。
    - queryBlockTmplMsg：两版都写 largest_id「上一页查询结果最大的id，用于翻页，第一次传0」，没提到加 1，结束条件未写；msginfo 在文档中是单个对象，实测无记录时返回 `[]`。结论：取最大 id 本身，第一页传 0，取到对象时按单条记录处理，已补进 spec 与 design。文档：`notify/template/api_queryblocktmplmsg.html`。
    - getTagFans：文档对最后一页未说明。实测拉完后再请求、标签下没有粉丝时都返回 `{"count":0}`。结论：与 design 一致。文档：`usermanage/tag/api_gettagfans.html`。
    - deleteAccount：新版为「POST …/customservice/kfaccount/del」，kf_account 在请求体；旧版为 GET 加 qs。实测新建临时客服账号后以 POST 加 body 删除成功，现有账号未受影响。结论：保持 POST 加 body，已同步 proposal 与 design D6。文档：`customer/servicermanage/api_delkfaccount.html`。
    - sendMessage：新版分类型表中 video 的 thumb_media_id 必填；music 的 title、description、musicurl、thumb_media_id 必填，hqmusicurl 可选；news 四项都必填。旧版扁平表中 musicurl、hqmusicurl、thumb_media_id 必填，title、description、url、picurl 可选。结论（用户确认）：只校验两版都标为必填的字段，spec 表格改为视频「媒体ID、缩略图媒体ID」、音乐「音乐链接、缩略图媒体ID」，其余不变。文档：`customer/message/api_sendcustommessage.html`。
    - 可选，高清语音：旧版文档给出成功响应头「Content-disposition: attachment; filename="MEDIA_ID.speex"」，新版未说明。结论：带附件头，不另行立项。
    - 可选，`buildUploadOptions`：`a.jpg` 配 `image/jpeg` 且没有 fileExtension 时，文件名会变成 `a.jpg.jpeg`；后缀 `.jpeg` 仍是接口接受的图片格式，n8n 生成的二进制通常带 fileExtension。结论：不会导致上传失败，不处理。
    - 顺带核对：getSession 两版都是 GET 加 qs，实测 POST 加 body 返回 40003；deleteDraft 为 POST；删除发布的 index「第一篇编号为1，该字段不填或填0会删除全部文章」；临时素材 type 为 image、voice、video、thumb；updateDraft 的 articles 为 object；publish_id 为 string；listComment 的 count 参数表写「>=50会被拒绝」，错误码 88010 写「count > 50」，49 在两种说法下都合法，保持；getFans 的 qs 带空 `next_openid=` 时实测从头拉取，user spec「从头开始拉取」场景已按 v1、v2 分别改写。
    - 用户确认：没有 `kind` 的旧写法保持原有翻页逻辑，不套用新的结束规则，design D1 已改写。

## 2. 执行器扩展（spec: official-account/list-pagination，design D1）

- [x] 2.1 把 `Pagination` 扩展为 `cursor`、`offset`、`maxId` 三种翻页方式的联合类型：
  - 没有 `kind` 的旧写法保持原有翻页逻辑不变，`itemsField` 视为 `itemsPath` 的别名；
  - `requestAllPages` 按类型翻页，支持点号路径、`wrapKey`、`pageSizeParam` 与 `firstCursor`，游标按原始类型回传，记录字段为对象时按单条处理；
  - 响应中取不到记录字段时视为空页；
  - 先检查本页是否为空，再检测游标是否重复。
  - 验证：
    - `test/utils/WechatExecutor.test.ts` 覆盖三种方式的各个结束条件、缺少记录字段视为空页、空页先于游标重复检测、`wrapKey`、中途 errcode 报错；
    - `git diff --stat test/nodes/WechatWork` 为空，`npm test` 通过。

## 3. 返回全部（spec: official-account/list-pagination，design D2）

- [x] 3.1 新增 `nodes/WechatOfficialAccount/actions/pagination.ts`，提供 `returnAllProperty(hint)` 与 `hideWhenReturnAll(property)`。为 9 个列表操作加上 v2 专用的 `returnAll`、开启时隐藏的翻页参数，以及 design D1 表中的 `pagination` 声明。getFans 的 hint 中要提示大账号会输出大量 item。
  - 验证：
    - 新增 `test/nodes/WechatOfficialAccount/pagination.test.ts`，覆盖：
      - 每个列表操作开启返回全部后的多页请求与输出条数；
      - openid 被包装为 `{ openid }`；
      - 空列表输出 0 个 item，包括 getFans 最后一页 `{"total":2,"count":0,"next_openid":""}` 与空黑名单 `{"total":0,"count":0}` 两种实测形态；
      - 两个输入 item 分别翻页，且 pairedItem 正确；
      - 关闭时只请求一页并输出原始响应；
    - 节点测试断言 v1 的列表操作没有 `returnAll`；
    - `npm run lint` 通过。

## 4. 共享层修复（spec: draft、customer-service、user、material、comment，design D6）

- [x] 4.1 修正 routing 声明：getFans 的参数改放 qs；deleteDraft 改为 POST；getSession 改为 GET，参数放 qs；deleteAccount 按 1.1 的结论处理。① 的 `v1.test.ts`、`v1.supplement.test.ts` 没有覆盖这些操作，不修改，改为新增 v1 用例锁定修复后的请求。
  - 验证：
    - v1 与 v2 各自用单元测试断言这 4 个操作的 method、qs 与 body；
    - `v1.test.ts` 与 `v1.supplement.test.ts` 不修改即通过；
    - 提交信息中列出受影响的 v1 操作。
- [x] 4.2 修改默认值、取值范围与选项：
  - listComment 的 `count` 默认 49，范围 1–49；
  - getMessageList 的开始时间默认为 1 小时前，`msgid` 默认 1，`number` 上限 10000；
  - uploadTempMedia 新增 `thumb` 选项，news 选项的 hint 注明接口不支持。
  - 验证：单元测试断言各默认值，以及请求中 `endtime - starttime === 3600`；节点测试断言选项中包含 `thumb`，且 `news` 仍然存在。
- [x] 4.3 按 spec 补齐 required，删除 collection 上无效的 required，删除 `draft/getProductionDom.operation.ts` 及 `WechatOfficialAccount.type.ts` NodeMap 中的 `'getProductionDom'`。
  - 验证：
    - 节点测试断言 spec 中列出的字段都是 required；
    - `grep -r getProductionDom nodes` 没有结果；
    - `npm run lint` 与 `npx tsc --noEmit` 通过。

## 5. 仅 v2 的请求修正（spec: draft、publish、customer-service、menu、user、comment，design D3、D4）

- [x] 5.1 新增共用的 `toInteger`。在留言管理各操作、标签相关的 5 个操作、getMessageList 中用 `buildRequest` 转为数值；getPublish 的 publish_id 转为字符串。
  - 验证：
    - `comment.test.ts`、`user.test.ts`、`publish.test.ts` 覆盖字符串数字转为数值、非整数时报错并指出字段名且未发请求、v1 仍按原值发送；
    - 每个文件都覆盖多 item 与 pairedItem，以及 errcode 不为 0 时抛 `NodeApiError`；
    - ① 的 `executor.test.ts`「数值为 0 的字段照常发送」以 v2 listComment 为例，`msg_data_id` 传的是字符串 `'2247483817'`，随本任务改为断言数值，其他断言不变。
- [x] 5.2 为 updateDraft 与 createDraft 实现 `buildRequest`：更新草稿时 articles 必须正好一篇，并以对象发送；新增草稿与更新草稿都剔除坐标不完整的裁剪项，列表为空时删除 `cover_info`（updateDraft 的裁剪清理经用户确认并入）。
  - 验证：`draft.test.ts` 覆盖 spec 中的全部场景，并断言 v1 的请求不变。
- [x] 5.3 为 sendMessage 实现 `buildRequest`：只发送当前消息类型对应的内容，有客服账号时才附带 `customservice`，并按表格做本地必填校验。
  - 验证：`customerService.test.ts` 覆盖：
    - 10 种消息类型的请求体都只包含对应字段；
    - 每种类型缺少必填项时报错，指出字段且未发请求；
    - 请求中不出现 `mpnews`。
- [x] 5.4 为两个创建菜单操作实现 `buildRequest`：带二级菜单的一级菜单只保留 `name` 与 `sub_button`。
  - 验证：`menu.test.ts` 覆盖有二级菜单与没有二级菜单两种一级菜单，以及 v1 的请求不变。
- [x] 5.5 为 deletePublish 实现「删除范围」：
  - 新增 v2 的 `deleteScope` 与 v2 专用、必填的 `index`（默认 1，最小 1）；
  - v1 原有的 `index` 限定为 `@version: [1]`；
  - 选择「全部文章」时显示 notice；
  - `buildRequest` 按删除范围发送 index。
  - 验证：
    - `publish.test.ts` 覆盖指定文章、全部文章、v1 仍默认发送 0；
    - 节点测试断言 v2 的 `index` 的 minValue 为 1，且在「全部文章」时隐藏；
    - 在本地 n8n 中确认，同名的 `index` 在 v1 与 v2 下分别正确显示。
- [x] 5.6 README 公众号各资源章节补充以下说明：
  - 「返回全部」及大账号的风险；
  - 删除发布的「删除范围」；
  - 发送客服消息的必填项；
  - 获取聊天记录的默认时间范围；
  - 共享层修复对 v1 的影响清单；
  - 「节点版本」的 v2 差异清单补上返回全部、删除范围、发送客服消息的本地校验、数值字段的类型转换；本变更对 v1 的例外追加到「节点版本」中已有的 v1 例外清单（由变更 ② 建立，目前列有音乐回复），不另起一段。
  - 验证：README 中出现上述内容，字段名与表单一致。

## 6. 文案修正（design D7）

- [x] 6.1 按 design D7 的清单修正文案，作为单独提交（括号字段名一项已按用户确认取消，见 D7）。
  - 验证：
    - `git diff` 中只有 displayName、选项的显示名、action、hint、description、placeholder、typeOptions、operation default 与 routing 表达式的改动；
    - `git diff | grep -E "^[-+]\s+(name|value):"` 中出现的都是选项的显示名或 routing 键名，没有参数 `name` 或选项 `value` 被修改；
    - `npm run lint` 与 `npm test` 通过。

## 7. 集成验收

- [x] 7.1 全量检查，以下命令全部通过：
  - `npm run lint`：0 个错误，只有 `icon-prefer-themed-variants` 警告；
  - `npx tsc --noEmit`；
  - `npm test`；
  - `npm run build`；
  - `openspec validate official-account-operations-v2 --strict`。
  - 验证：记录各命令的退出码。
  - 7.3 修复后复跑：lint 0（0 个错误，7 个 icon-prefer-themed-variants 警告）、tsc 0、`npm test -- --runInBand` 0（36 个套件 837 条）、build 0、validate --strict 0。
  - 记录（提交 376d324 之后）：`npm run lint` 退出码 0（0 个错误，7 个 icon-prefer-themed-variants 警告）；`npx tsc --noEmit` 0；`npm test -- --runInBand` 0（36 个套件 834 条；并发运行时 CallbackParser 的耗时断言偶发超时，属已知基线问题）；`npm run build` 0；`openspec validate official-account-operations-v2 --strict` 0。
- [x] 7.2 在本地 n8n 中，用公众号或测试号实测。
  - 实测方式：沿用变更 ① 的命令行方式（`/tmp/n8n-cli`：curl 登录 REST 接口、建临时工作流并激活、Webhook 触发、读执行记录）。
  - 数据保护：用于实测的公众号上已有已发布文章与客服账号。删除发布、删除草稿、删除客服账号必须先新建测试数据再删除，不得删除现有数据。
  - 实测项：
    - 至少 3 个列表接口（含关注用户列表与草稿列表）的返回全部，以及关闭时的单页结果；
    - getFans 的 `next_openid` 生效；
    - 删除草稿；
    - 获取客户会话状态；
    - 删除客服账号；
    - 用一篇测试文章验证「删除范围」两种选择的效果；
    - 发送文本与图片客服消息；
    - 创建带二级菜单的菜单；
    - 回归：获取图片类永久素材仍输出为二进制；
    - 上传缩略图临时素材；
    - 留言列表使用默认数量；
    - 打开 v1 工作流，确认表单与执行结果符合 D6。
  - 验证：逐项记录结果，无法构造的项写明原因。
  - 实测记录（本地 n8n dev，测试公众号；数据类实测都先新建测试数据，结束后已清理，原有菜单按备份恢复且读回一致）：
    - 返回全部：获取关注用户列表输出 2 个 `{ openid }`；获取永久素材列表每页 1 条翻 2 页输出 2 个；获取草稿列表每页 1 条翻 3 页输出 3 个；获取已发布的消息列表、获取标签下粉丝列表各输出 1 个；获取聊天记录、查询拦截的模板消息、获取黑名单（空）各输出 0 个。关闭时获取永久素材列表按 offset 1、count 1 只请求一页并原样输出。
    - **发现并修复的缺陷**：v2「获取公众号的黑名单列表」起始OpenID 留空时，`pruneEmpty` 使请求体为 `{}`，接口返回 44002「empty post data」，单页与返回全部都失败（v1 不剔除空值，不受影响）。已为其新增 `buildRequest`（留空时以空串发送）并把翻页声明的 `firstCursor` 设为 `''`，补充单元测试，复测单页原样输出、返回全部输出 0 个 item。design D1 与 Context 已同步。
    - getFans 的 `next_openid`：v1、v2 填写第一个 OpenID 后都只返回其后的 1 个；v1 留空时带空的 `next_openid=`，照常从头拉取。
    - 删除草稿：新建 3 篇测试草稿，v2 删除 2 篇、v1 删除 1 篇都返回 errcode 0，草稿数归零。
    - 获取客户会话状态：v1、v2 都以 GET 请求并正常返回。
    - 删除客服账号：新建 2 个临时客服账号，v2、v1 各删除 1 个，客服列表恢复原状。
    - 删除范围：发布一篇含 2 篇文章的测试稿，v2「指定文章」填 2 后读取文章详情，仅第 2 篇 `is_deleted` 为 true；再选「全部文章」删除后该 article_id 失效（53600）。原有已发布文章未受影响。v2「查询发布状态」以字符串 publish_id 轮询正常。
    - 发送客服消息：经用户确认发给其本人的关注账号，v2 文本与图片消息都返回 errcode 0；内容留空时本地报错「文本消息的内容(content)不能为空」，没有发出请求。
    - 创建菜单：v2 创建「一个带两个二级菜单的一级菜单 + 一个查看网页的一级菜单」成功，读回的带二级菜单项只有 name 与 sub_button；之后按备份恢复原菜单，读回与备份完全一致。
    - 新增与更新草稿：图片消息草稿保留默认 1:1 且坐标留空时创建成功；更新草稿以单个对象发送，读回标题已更新。
    - 回归：v2 获取图片类永久素材输出二进制 `0.jpg`（image/jpeg）。
    - 上传缩略图临时素材：以上一节点的图片二进制上传，返回 thumb_media_id。
    - 留言列表默认数量：v1、v2 不改获取数目（49）请求，均返回 errcode 0。
    - v1 表单与执行：v1 删除发布仍是「文章位置」默认 0、没有删除范围；v2 显示删除范围，「指定文章」时只有一份默认 1 的文章位置，填 0 被重置为 1，「全部文章」时显示警告并隐藏文章位置；v1 留言列表获取数目为 49、聊天记录消息ID 为 1，均没有「返回全部」；v1 临时素材选项含缩略图(Thumb) 与图文(News)；v1 获取永久素材的媒体ID 留空时显示必填警告。v1 执行结果见上文各项。
- [x] 7.3 派一个新上下文的 reviewer，对照 proposal、specs、design 审查完整 diff。重点检查：
  - 是否误改了参数 `name` 或选项 `value`；
  - v1 受影响面是否超出 D6；
  - 企业微信的行为是否不变。
  - 验证：reviewer 提出的问题全部修复，或逐条说明不修的理由，然后复跑 7.1。
  - 审查记录（新上下文 reviewer，范围 63e544c..376d324）：重点三项未发现问题——没有误改参数 name、选项 value 与 routing 键名；v1 受影响面未超出 D6（executeV1 未改动）；企业微信旧写法翻页逻辑逐行未变、WechatWork 测试未改。提出 6 条问题，处理如下：
    - 中：草稿管理默认操作按 D7 成为「设置草稿箱开关」，无必填参数、checkonly 默认 0，官方文档写明「此开关开启后不可逆」，有误触风险。经用户确认改为「获取草稿列表」，design D7 补充例外，本地 n8n 重启后确认默认操作已生效。
    - 低：黑名单首页与留空时发送空串只写进了 design。已在 list-pagination spec 的首页规则中写明，并在 user spec 新增「黑名单列表的起始 OpenID」需求与两个场景。
    - 低：三种新翻页方式缺少「中途 token 失效」用例。已在 pagination.test.ts 为 cursor、offset、maxId 各补一条：第 2 页返回 42001 时刷新并重放当前页后继续翻完。
    - 低：「更新草稿」没有填写文章时的报错缺少参数显示名。已改为「更新草稿时没有填写图文素材集合(articles)」并同步断言。
    - 低：菜单消息「菜单内容」fixedCollection 上残留不生效的 `minValue: 1`。已删除。
    - 低：全空菜单项被静默剔除未写进 spec。已在 customer-service spec 必填表中写明不发送也不报错。
    - 维护性：pagination.test.ts 自行定义了公共测试辅助。已改为复用 `test/helpers/officialAccount.ts`，用例与断言不变。
    - README「节点版本」中「空的可选字段不发送」补充黑名单的例外。

## Workflow follow-up

- 在 `feat/official-account-v2` 分支提交。功能修复与文案修正分开提交，主题分别以 `feat`、`fix` 开头，都不含 `BREAKING CHANGE`。`git push` 与开 PR 前需要用户确认。
- 三个变更都完成后，依次归档 ①、②、③，把 `official-account/*` 同步为主 spec，再开 PR 合并 main。合并后只发布一次版本。
