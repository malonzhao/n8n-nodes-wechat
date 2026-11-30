# Proposal

## Why

对公众号节点 79 个操作文件的审计发现了一批操作层缺陷，主要分为五类：
- **请求方法或参数位置写错，参数实际不生效**：例如「获取关注用户列表」用 GET 请求，却把 `next_openid` 放在请求体里，微信会忽略它。
- **请求结构与接口不符**：例如「更新草稿」把 `articles` 发成了数组，接口要求的是单个对象。
- **默认值会导致失败或空结果**：「留言列表」的 `count` 默认为 50，接口必然拒绝；「删除发布」的文章位置默认为 0，而 0 对接口来说就是删除全部文章。
- **列表接口不能自动翻页**：9 个列表接口都没有「返回全部」。
- **文案有错**：复制粘贴错误、括号中的字段名与接口字段不一致、个别操作名与同组不一致。

变更 ① 已经为公众号节点引入 v2 与可配置的执行器。本变更在此基础上修正操作层。依赖 ① 和 ②。

## What Changes

### 1. 共享层修复（v1、v2 都生效）

只修复在现有配置下必然失败、参数不生效或结果必然为空的问题：
- **请求方法与参数位置**：
  - 「获取关注用户列表」的 `next_openid` 改为放在查询参数中；
  - 「删除草稿」改为 POST；
  - 「获取客户会话状态」改为 GET，参数放在查询参数中；
  - 「删除客服账号」按接口文档核对：新版文档与现状一致（POST，kf_account 放在请求体），保持不变。
- **默认值与取值范围**：
  - 「留言列表」的 `count` 默认值改为 49，上限为 49；
  - 「获取聊天记录」默认查询最近 1 小时，`msgid` 默认从 1 开始，`number` 的上限放宽到 10000。
- **选项**：「上传临时素材」的类型新增「缩略图(Thumb)」（value 为 `thumb`）。已有的 `news` 选项接口并不支持，但为遵守"不得更改选项 value"的约定予以保留，只在 hint 中注明。
- **必填标记**：为接口必填的字段补上 required，涉及素材的 media_id、草稿的 media_id、标签的 tagid、图文的 thumb_media_id 等。
- **删除孤立文件**：删除从未注册的 `draft/getProductionDom.operation.ts`，并删除 NodeMap 中残留的 `getProductionDom` 类型项。需要调用该接口时，可以改用「通用接口」。

### 2. 仅 v2

- **「返回全部」**：9 个列表接口新增这个开关，开启后自动翻页，每条记录输出为一个 item。
- **请求结构修正**：
  - 「更新草稿」以单个对象发送 articles；
  - 「新增草稿」「更新草稿」不再发送残缺的封面裁剪信息；
  - 「发送客服消息」只发送所选消息类型的内容，并在本地校验必填项；
  - 「创建菜单」「创建个性化菜单」中，带二级菜单的一级菜单不再发送 type 等字段；
  - 数值型的 ID 与时间戳按接口要求的类型发送。
- **「删除发布」新增「删除范围」**：默认为「指定文章」，位置从 1 开始填写；删除全部文章必须显式选择「全部文章」，并附带警告。

### 3. 文案修正（只影响显示，两个版本都生效）

- **硬错误**：
  - 复制粘贴错误与错别字；
  - 空的 displayName，以及同一表单里重名的参数；
  - 抄错的 hint；
  - 不生效的 typeOptions；
  - 9 个资源的 operation 默认值为空串。
- **括号里的字段名**：原计划把括号中的英文改为接口字段原名（如 `Type` 改为 `type`），实现时发现这些都只是大小写不同，改为小写会违反 lint 的 Title Case 规则，已取消。
- **操作名**：与同组不一致的 4 个操作名改为动宾短语，例如「音乐(Music)」改为「回复音乐消息」。素材操作名中的英文后缀保留。

### 不在本次范围

- 把可选字段收进「选项」，以及其他参数结构调整；
- 为没有括号的 displayName 补上字段名；
- 合并菜单、草稿两组文件中重复的参数定义；
- 新增操作；
- 按 content-type 识别文件下载。变更 ① 实测：获取永久素材（图片）返回 `content-disposition: attachment`（不带 content-type），获取临时素材同样带附件头，v2 已能输出二进制；高清语音素材未验证，确有需要时另行立项。

## Capabilities

### New Capabilities

- `official-account/list-pagination`：v2 节点 9 个列表接口的「返回全部」：翻页方式、结束判定与输出结构。
- `official-account/draft`：草稿的删除、新增与更新请求。
- `official-account/publish`：删除发布的范围与安全约束，以及发布状态查询。
- `official-account/customer-service`：客服消息的发送内容与校验、会话状态查询、聊天记录查询的默认范围、客服账号删除。
- `official-account/menu`：自定义菜单与个性化菜单的请求结构。
- `official-account/user`：关注用户列表的起始 OpenID，以及用户与标签接口中数值字段的类型。
- `official-account/material`：临时素材的上传类型，以及按媒体ID 操作素材时的必填字段。
- `official-account/comment`：留言列表的数量限制，以及留言接口中数值字段的类型。

### Modified Capabilities

- `official-account/credentials`：「节点版本划分」加入共享层缺陷修复的例外，覆盖本变更 D6 对 v1 请求的修改，以及变更 ② 已做的 v1 音乐回复修复（`<Music>` 元素与输出键 `Music`）。

## Impact

- **代码**：
  - 修改 `nodes/WechatOfficialAccount/actions/**`：routing 声明、默认值、v2 的 `buildRequest` 与 `pagination` 声明、文案；
  - 删除 `draft/getProductionDom.operation.ts` 及 NodeMap 中的对应项；
  - `utils/WechatExecutor.ts` 的 `Pagination` 扩展出 offset、openid 游标、最大 ID 三种翻页方式；Wechat Work 的行为不变。
- **测试**：
  - `test/nodes/WechatOfficialAccount/` 下按资源新增用例，`test/utils/WechatExecutor.test.ts` 覆盖新的翻页方式；
  - 变更 ① 的 `v1.test.ts`、`v1.supplement.test.ts` 不修改；
  - 变更 ① 的 `executor.test.ts` 中以 listComment 为例的 v2 用例，随数值字段转换一起更新。
- **文档**：README 公众号各资源章节的「返回全部」、删除发布、客服消息说明，以及「节点版本」差异清单。
- **发布**：与 ①、② 在 `feat/official-account-v2` 分支一起，只合并一次 main。
