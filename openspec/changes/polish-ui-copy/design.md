# Design

## Context

动机见 proposal.md 的「Why」。与实现方式相关的现状和约束如下：

- **规模**：4 个节点与 3 个凭证的 description 中，可见参数去重后约 212 个显示名，按出现位置约 385 处。公众号 v1 与 v2 共用绝大多数参数定义，v1 只多出少量带 `@version: [1]` 的参数。
- **lint 约束**：`n8n-nodes-base/node-param-display-name-miscased` 用 title-case 规则检查参数显示名与选项名，要求每个以空白分隔的词中，第一个拉丁字母大写。
  - 照抄字段名后，212 个显示名里有 121 个过不了，按出现位置约 200 处；例如 `客服账号(kf_account)` 会被 autofix 成 `(Kf_account)`。
  - `媒体文件ID(media_id)` 能通过，只因为前面的 `ID` 已经大写。
  - `cred-class-field-display-name-miscased` 只检查凭证类本身的 `displayName`，不检查字段，凭证字段不受影响。
  - 已用 `eslint --stdin` 验证：关闭前一条规则后，原样字段名能通过 `miscased-url` 等其余规则。例外是括号中字段名恰为 `id` 的显示名，如 `菜单值(id)`、`标签ID(id)`，会触发 `miscased-id`，共 3 处，按 D1 末条处理。
- **lint 锁定的英文**：`returnAll` 与每页数量参数的 description 由 lint 锁定为固定英文；boolean 参数一旦写 description 必须以 Whether 开头。n8n 编辑器中 description 只在悬停标签时以 tooltip 显示，hint 常驻显示在参数下方。
- **显示名的引用方**：
  - 错误信息中引用参数显示名的地方：`toIntegerFields` 的标签、`sendMessage` 的 `REQUIRED_FIELDS` 与 `MENU_ITEM_FIELDS`、各 `buildRequest` 中的硬编码文案，以及部分 hint 中的「」引用。这些标签已按 `中文(接口字段名)` 书写，但与界面显示名不一致，例如界面是 `媒体ID`，错误信息是 `媒体ID(media_id)`。
  - 测试中有断言 hint、displayName、错误信息片段的用例。
  - `docs/` 的参数表与 README「节点版本」一节按显示名和操作名引用。

## Goals / Non-Goals

**Goals:**

- 按 `specs/ui-copy` 的规则一次性改完两组节点与凭证的可见文案，lint、tsc 与测试全部通过。
- 显示名在界面、错误信息、`docs/` 与 README 中逐字一致。
- 规则写进 CLAUDE.md 与 `ui-copy` spec，后续新增操作照此书写。

**Non-Goals:**

- **不改参数类型与结构**。即使现有结构不理想也不改，例如标签信息是把必填的 id 放进可选的 collection，0/1 取值用 options 而不是 boolean。改了就是不兼容变更，需要另行立项。
- **不新增或删除参数、操作与选项**，不调整默认值与校验逻辑。
- **不改隐藏字段**：凭证的 `baseURL`、`sessionToken`、`expiresAt` 不在界面显示，保持原样。
- **不改 Trigger 副标题**：它已经是中文，由 callback spec 约定。
- **不改与显示名无关的文案**：`ERRCODE_HINTS` 与其他错误信息只在引用了改名的操作名或显示名时同步修改。
- **`IOS` 不改写成 `iOS`**：仍受 title-case 规则约束的选项名无法这样写，作为专有名词保留现状。

## Decisions

### D1 lint：在配置中关闭一条规则

在 `eslint.config.mjs` 中新增一个只匹配 `nodes/**/*.ts` 的配置块，关闭 `n8n-nodes-base/node-param-display-name-miscased`；凭证不需要调整。CLAUDE.md「lint 豁免」同步列出这一项及原因。

- 备选一：逐行 `eslint-disable-next-line`。会多出约 150 到 200 行豁免注释，后续每新增一个参数都要再加，不采用。
- 备选二：按 lint 把首字母改成大写。与“字段名照抄、不改大小写”的要求冲突，也正是现有 `数量(Count)` 这类写法的来源，不采用。
- 代价：节点参数不再自动检查英文 Title Case。本包参数显示名都是中文，剩下的英文只有专有名词与接口字段名，由 reviewer 人工检查。
- `miscased-id` 不在配置中关闭：它还检查中文部分的 `ID` 写法，例如防止写成 `用户Id`。字段名恰为 `id` 的 3 处显示名改用逐行 `eslint-disable-next-line`，并加入 CLAUDE.md 的逐行豁免清单。

### D2 括号中字段名的取值

按以下顺序取第一个适用的：

1. **请求体或查询参数中的字段**，即 routing 或 `buildRequest` 写入的键：
   - 嵌套对象写最内层字段名，例如应用消息的 `video_title` 写成 `视频标题(title)`；
   - 对应接口对象或数组的 collection、fixedCollection 写该字段名，例如 `一级菜单(button)`、`菜单匹配规则(matchrule)`、`客服信息(customservice)`；
   - fixedCollection 内部分组的显示名只写中文。
2. **被动回复 XML 中的字段**，保留 PascalCase，例如 `接收方(ToUserName)`、`文本内容(Content)`、`文章列表(Articles)`。
3. **Trigger 对应的管理后台配置项英文名**：`令牌(Token)`、`消息加解密密钥(EncodingAESKey)`。后台没有英文名的配置项只写中文，例如 `消息加解密方式`。
4. **凭证字段**：
   - 写换取 token 或发送请求时使用的字段名：`开发者ID(appid)`、`开发者密码(secret)`、`企业ID(corpid)`、`应用Secret(corpsecret)`、`消息推送Key(key)`；
   - `应用ID(agentid)` 对应发送应用消息请求体中的 agentid。
5. **以上都不适用**：属于 n8n 本地参数，只写中文，范围见 spec。

显示名的中文部分沿用现有措辞，只在三种情况下改写：与术语表冲突、与实际功能不符、含有限制条件。

### D3 书写细节

- **显示名**：
  - 中文与英文之间不加空格，括号前也不加，例如 `标签ID(tagid)`、`成员UserID列表(touser)`；
  - 这与 CLAUDE.md 的示例和现有错误信息标签一致，参数标签区域窄，紧凑写法更易扫读。
- **hint、操作说明、错误信息等说明文字**：
  - 中文与英文、数字之间加一个半角空格，句末不加句号；
  - 写清三件事：填什么、从哪里获得、有什么限制，一般一到两句；
  - 引用其他操作或参数时用「」，并使用新名称。
- **参数 description**：只保留 lint 锁定的英文。选项的 description 可以保留，它显示在下拉项下方。
- **notice**：只保留「删除范围：全部文章」这一处不可恢复提醒。

### D4 操作改名表

只改与术语表冲突、带英文后缀或对象不明确的操作名，其余不动，以减少对 spec、`docs/` 与用户习惯的影响。所有操作的 `name` 与 `action` 相同。

| 平台     | 资源     | value               | 原名称                             | 新名称             |
| -------- | -------- | ------------------- | ---------------------------------- | ------------------ |
| 公众号   | 留言管理 | openArticleComment  | 打开已群发文章评论                 | 打开文章留言       |
| 公众号   | 留言管理 | listComment         | 查看指定文章的评论数据             | 获取文章留言列表   |
| 公众号   | 留言管理 | closeComment        | 关闭已群发文章评论                 | 关闭文章留言       |
| 公众号   | 留言管理 | electComment        | 标记评论精选                       | 标记留言精选       |
| 公众号   | 留言管理 | unelectComment      | 取消评论精选                       | 取消留言精选       |
| 公众号   | 留言管理 | deleteComment       | 删除评论                           | 删除留言           |
| 公众号   | 留言管理 | replyComment        | 回复评论                           | 回复留言           |
| 公众号   | 留言管理 | deleteReplyComment  | 删除回复                           | 删除留言回复       |
| 公众号   | 素材管理 | getMaterial 等 7 个 | 获取永久素材(getMaterial) 等       | 去掉英文后缀       |
| 公众号   | 素材管理 | uploadTempMedia     | 新增临时素材(uploadTempMedia)      | 上传临时素材       |
| 公众号   | 发布管理 | batchGetPublish     | 获取已发布的消息列表               | 获取已发布文章列表 |
| 公众号   | 发布管理 | getPublishArticle   | 获取已发布图文信息                 | 获取已发布文章     |
| 公众号   | 发布管理 | deletePublish       | 删除发布文章                       | 删除已发布文章     |
| 公众号   | 用户管理 | getTagFans          | 获取标签下粉丝列表                 | 获取标签下用户列表 |
| 企业微信 | 被动回复 | respondText 等 5 个 | 回复文本 / action 被动回复文本消息 | 回复文本消息 等    |

资源名只改一处：公众号「消息模板管理」改为「模板消息」。「已群发」这一适用范围移入操作说明。

### D5 术语的落地

统一用词见 `specs/ui-copy` 的「全项目术语统一」。几处不容易一眼看出的落地方式：

- **留言**：
  - `user_comment_id` 写成 `留言ID(user_comment_id)`，评论类型改为 `留言类型(type)`；
  - 留言类型选项为「全部留言」「普通留言」「精选留言」；
  - `need_open_comment`、`only_fans_can_comment` 分别写成 `打开留言(need_open_comment)`、`仅关注用户可留言(only_fans_can_comment)`。
- **媒体文件ID**：按用途加前缀，例如 `缩略图媒体文件ID(thumb_media_id)`、`封面媒体文件ID(thumb_media_id)`、`图片媒体文件ID(image_media_id)`、`备注图片媒体文件ID(remark_pic_mediaid)`。
- **用户**：`粉丝OpenID列表` 改为 `OpenID列表(openid_list)`。
- **链接**：`封面Url`、`跳转Url` 改为 `封面链接(picurl)`、`跳转链接(url)`。

### D6 公众号操作说明

公众号每个操作补一句 description，内容从以下几类中选：

- 适用范围，例如仅已群发文章、需认证；
- 数量或频率限制；
- 前置条件；
- 输出去向，例如输出到二进制字段。

不复述操作名（lint `node-param-option-description-identical-to-name`）。内容与 hint 一样需要对照官方文档核实。

### D7 画布副标题从选项生成

在两个主节点文件中，从已汇总的资源选项与各资源 `operation` 参数的选项生成两张表：

- 资源取值到资源显示名；
- `资源:操作` 到操作显示名。

两张表序列化进 subtitle 表达式，例如 `={{ (<资源表>[$parameter["resource"]] || $parameter["resource"]) + ": " + (<操作表>[$parameter["resource"] + ":" + $parameter["operation"]] || $parameter["operation"]) }}`。公众号的资源表合并 v1 与 v2 两份资源选项。

- 表以 `资源:操作` 为键，避免不同资源下同名操作值互相覆盖。
- 回退使用 `||`，不依赖表达式引擎对 `??` 的支持。
- 备选：手写三元链或映射表。会与选项定义重复，改名时容易漏改，不采用。
- 以本地 n8n 实测为准：画布上能正确显示，并且切换资源和操作后副标题随之更新。

### D8 错误信息与显示名保持一致

- 逐处更新错误信息中的参数标签，使其与新显示名逐字相同：
  - `toIntegerFields` 调用处的标签；
  - `REQUIRED_FIELDS`、`MENU_ITEM_FIELDS`；
  - `buildRequest` 中硬编码的「文章位置(index)」「图文素材集合(articles)」等；
  - returnAll hint 中引用的「数量(Count)」等。
- 新增一组测试：读取相关操作的 description，断言上述标签都能在该操作的参数显示名中找到，防止日后改名漏改。

### D9 准确性核实

- **核实方式**：凡 hint 或操作说明中出现数值限制、格式、默认行为、取值来源的，逐条对照官方文档与节点代码，代码行为优先于旧文案。
  - 公众号文档：`https://developers.weixin.qq.com/doc/service/`；
  - 企业微信文档：`https://developer.work.weixin.qq.com/document/`。
- **记录方式**：发现文案与行为不符时按实际行为改写，并在 PR 描述中列出改正项与依据的文档页。
- **勘察中已发现的问题**：
  - 公众号「回复文本消息」的 `文本信息(Text)` 实际字段是 `Content`；
  - 「模板内容」hint 要求“参考注意事项”，界面并没有这项内容；
  - 一级、二级菜单的数量限制写在显示名里；客服图文消息的条数限制写在 description 里；
  - 素材类 media_id 的说明“素材管理接口获得”过于笼统，且放在 tooltip 中；
  - 被动回复的接收方、发送方说明放在 description 中；`WIFI` 应写作 `Wi-Fi`；
  - 同一概念有多种写法：客服消息中「卡券信息」与「卡券消息」，`小程序APPID` / `AppID` / `Appid`，`用户OpenId`，留言中的「用户评论ID」与「评论ID」；
  - OpenID 列表参数是逐个添加的多值输入，hint 应说明逐个添加与数量上限，而不是分隔符；`batchUntagging` 缺少上限说明；
  - 「获取聊天记录」起止时间的“10位纯数字”应说明为 Unix 时间戳（秒），并核实时间跨度限制；
  - 公众号 Trigger v1 的加解密密钥参数没有 hint。

### D10 v1 与文档同步

- **v1 参数**：只更新文案，不改执行路径，符合 credentials spec 对 v1 的约定。
- **`docs/` 两个文件**：参数表、操作名与引用全部换成新名称。README 只更新引用到的操作名与参数名，例如「节点版本」中的 `「获取永久素材(getMaterial)」`。改完用 `npx prettier --write` 格式化并检查锚点。
- **CLAUDE.md**：
  - 「lint 豁免」加入 D1；
  - 「UI 文案」中的 subtitle 规则改为 D7；
  - 显示名规则改为 D2 和 D3 的写法，并指向 `ui-copy` spec 的术语表；
  - 示例 `消息ID(MsgId)` 改为 `消息ID(msgid)`。

### D11 实施分批

按“基础设施、公众号各资源、企业微信、凭证与 Trigger、交叉引用与测试、文档、验收”分批提交，每批都能单独通过 lint、tsc 与测试，便于审阅。

这次改动跨两组节点、共用层与凭证，按全局约定由 `implementer` 分批实施，完成后再由新上下文的 `reviewer` 对照 `ui-copy` spec 与本设计审查全部 diff。

## Risks / Trade-offs

- [关闭 title-case 规则后，参数中的英文大小写不再自动检查] → 剩余英文只有接口字段名与专有名词，字段名以官方文档为准；reviewer 逐项核对，并检查是否误把本地参数写成带括号。
- [操作改名后，用户按旧名称在节点面板中搜不到操作] → 改名只限 D4 表中的操作；docs 与 README 同步更新；发布说明列出改名对照。
- [断言文案片段的测试大量失效] → 断言改为匹配新文案中的关键事实，如数值限制，而不是整句；同时补充 D8 的一致性测试。
- [subtitle 表达式过长，或在编辑器中求值失败] → 表达式只包含字面量对象与属性访问；本地 n8n 实测公众号 v1、v2 与企业微信节点在各资源间切换的效果。失败时回退为原始取值，不影响执行。
- [核实官方文档时发现文案背后的行为本身有缺陷] → 本次只改文案以反映实际行为；需要改行为的另行立项，不在本 change 中顺带修复。
- [显示名中文部分因术语统一而变长，例如 `缩略图媒体文件ID(thumb_media_id)`] → 可以接受；参数标签会自动换行，以本地 n8n 实测的观感为准。

## Migration Plan

不需要迁移：节点名、参数名、选项值与参数结构都不变，已保存的工作流打开后直接显示新文案，请求不变。回滚只需 revert 本次提交。发布时在发布说明中列出 D4 的操作改名对照。
