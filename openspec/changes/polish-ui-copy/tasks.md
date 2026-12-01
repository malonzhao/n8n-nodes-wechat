# Tasks

每组完成后都要通过 `npm run lint`（0 个错误）、`npx tsc --noEmit`、`npm test`，再单独提交一次。改写文案时以 `specs/ui-copy` 为准，取值与写法按 design.md 的 D2 到 D6 执行。

## 1. 基础设施

- [x] 1.1 在 `eslint.config.mjs` 中新增只匹配 `nodes/**/*.ts` 的配置块，关闭 `n8n-nodes-base/node-param-display-name-miscased`（D1）。验证：`npx eslint --print-config nodes/WechatWork/WechatWork.node.ts` 中该规则为 off，`npm run lint` 仍为 0 个错误
- [x] 1.2 按 D7 为两个主节点从选项定义生成中文 subtitle 表达式，公众号合并 v1 与 v2 的资源选项。新增测试：遍历每个资源与操作选项，断言表达式求值结果为「资源名: 操作名」；未知取值回退为原始值。验证：`npm test` 通过
- [x] 1.3 更新 CLAUDE.md：
  - 「lint 豁免」加入 D1 的规则及原因；
  - 「UI 文案」中的主节点 subtitle 规则改为 D7；
  - 显示名规则改为 D2、D3 的写法，示例改为 `消息ID(msgid)`，并指向 `ui-copy` spec 的术语表。

  验证：自查 diff，确认与其余规则没有冲突

## 2. 公众号：留言管理、客服消息

- [x] 2.1 按 D4 与 D5 改写留言管理 8 个操作的名称、action、description，以及全部参数的显示名、hint 与选项名，并更新本资源错误信息中的参数标签。验证：`test/nodes/WechatOfficialAccount/comment.test.ts` 中断言获取数目 1 到 49 的用例通过，并更新到新文案
- [x] 2.2 改写客服消息 14 个操作的文案：
  - 统一卡券消息、小程序 AppID、媒体文件ID 等用词；
  - 说明从 description 移到 hint；
  - 起止时间说明为 Unix 时间戳（秒），时间跨度对照官方文档核实；
  - `REQUIRED_FIELDS`、`MENU_ITEM_FIELDS` 与 `toIntegerFields` 的标签改为新显示名。

  验证：客服消息相关测试通过

- [x] 2.3 新建显示名一致性测试（D8）：读取操作的 description，断言错误信息标签都能在该操作的参数显示名中找到，先覆盖本组操作。验证：把某个标签改错时测试失败，改回后通过
- [x] 2.4 同步 `docs/official-account.md` 中留言管理、客服消息、「返回全部」表格里的操作名与参数名。验证：`npx prettier --write docs/official-account.md` 后，文中不再出现旧操作名与「评论」

## 3. 公众号：素材管理、草稿管理、发布管理

- [x] 3.1 改写素材管理文案：
  - 去掉 8 个操作名中的英文后缀，「新增临时素材」改为「上传临时素材」；
  - 类型选项改为纯中文，保留 news 选项，hint 注明不支持图文；
  - 媒体文件ID 的说明移到 hint，写清获取来源；
  - 填写二进制字段名的参数只写中文。

  验证：`material.test.ts` 通过，其中断言 news 不支持的用例改为匹配新文案

- [x] 3.2 改写草稿管理文案：
  - 图文素材集合各字段的显示名、hint、选项名；
  - `updateDraft` 错误信息中的「图文素材集合(articles)」「文章位置(index)」改为与新显示名一致；
  - 去掉 hint 中的前缀，截断规则等数值限制对照文档核实。

  验证：草稿相关测试通过

- [x] 3.3 改写发布管理文案：按 D4 改名 3 个操作，`deletePublish` 错误信息中的参数标签与新显示名一致，保留不可恢复提醒。验证：`publish.test.ts` 通过，断言「删除范围」与提醒的用例按新文案更新
- [x] 3.4 把本组操作加入 2.3 的一致性测试；同步 `docs/official-account.md` 的素材、草稿、发布章节，README「节点版本」中 `「获取永久素材(getMaterial)」` 等引用改为新名称。验证：测试通过；`npx prettier --write` 后文档锚点有效

## 4. 公众号：菜单、模板消息、用户、被动回复、通用接口与节点说明

- [x] 4.1 改写菜单管理文案：一级、二级菜单的数量限制从显示名移到 hint，字节限制对照文档核实。验证：菜单相关测试通过
- [x] 4.2 资源「消息模板管理」改为「模板消息」，改写模板消息各操作文案；「模板内容」hint 给出 JSON 格式示例，不再提“注意事项”。验证：`template.test.ts` 通过
- [x] 4.3 改写用户管理文案：
  - 「获取标签下粉丝列表」改为「获取标签下用户列表」；
  - OpenID 列表的 hint 说明逐个添加与数量上限，`batchUntagging` 补上上限；
  - `toIntegerFields` 中的「标签ID(tagid)」与新显示名一致。

  验证：用户相关与 `pagination.test.ts` 的用例通过

- [x] 4.4 改写被动回复与通用接口文案：
  - `文本信息(Text)` 改为 `文本内容(Content)`；
  - 接收方、发送方的说明移到 hint；`WIFI` 改为 `Wi-Fi`；
  - 本地参数只写中文。

  验证：被动回复与 `generic.test.ts` 通过

- [x] 4.5 公众号主节点 description 改为中文用途说明；每个公众号操作按 D6 补上 description，并检查不与名称重复。验证：`npm run lint` 中没有 `node-param-option-description-identical-to-name` 报错
- [x] 4.6 把本组操作加入一致性测试；同步 `docs/official-account.md` 其余章节，以及 README 中引用的公众号操作名与资源名。验证：测试通过；`grep -nE "评论|粉丝|消息模板管理|媒体ID|素材ID" docs/official-account.md README.md` 没有残留

## 5. 企业微信全部资源与节点说明

- [x] 5.1 改写消息推送与应用消息的显示名与 hint，例如 `提醒成员列表(mentioned_list)`、`视频标题(title)`；本地参数只写中文；继续满足 message-push spec 对 markdown_v2 与 media_id 说明的要求。验证：`test/nodes/WechatWork` 中消息相关测试通过
- [x] 5.2 改写素材管理、客户联系、通用接口文案：显示名改为原样字段名，说明保持在 hint，数值范围对照文档核实。验证：`customer.test.ts` 等通过
- [x] 5.3 被动回复 5 个操作的名称与 action 统一为「回复文本消息」等，参数显示名改为 XML 字段名，例如 `文本内容(Content)`、`文章列表(Articles)`；企业微信主节点 description 改为中文。验证：被动回复测试通过
- [x] 5.4 把企业微信带错误信息标签的操作加入一致性测试；同步 `docs/wechat-work.md` 的参数表与操作名，以及 README 中的引用。验证：测试通过；`npx prettier --write` 后锚点有效

## 6. 凭证与 Trigger

- [ ] 6.1 改写三个凭证可见字段的显示名与说明：`开发者ID(appid)`、`开发者密码(secret)`、`企业ID(corpid)`、`应用Secret(corpsecret)`、`应用ID(agentid)`、`消息推送Key(key)`，说明改为 hint 或保留在字段说明中，以凭证表单的常驻显示为准；隐藏字段不动。验证：`test/credentials` 通过
- [ ] 6.2 两个 Trigger 的参数文案按 D2 第 3 条书写，公众号 v1 的加解密密钥补上 hint；`utils/PassiveReply.ts` 与 Trigger 错误信息中引用的参数名、操作名与新文案一致。验证：`trigger.test.ts` 通过
- [ ] 6.3 同步 `docs/` 与 README「凭证」中的字段名。验证：`npx prettier --write` 后锚点有效

## 7. 集成验收

- [ ] 7.1 全量运行 `npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`，记录输出
- [ ] 7.2 全仓检查残留：重新导出全部 UI 文案，确认以下问题都已清理：
  - 英文说明，lint 锁定的描述与专有名词除外；
  - 不带括号却有对应接口字段的显示名；
  - 带括号的本地参数；
  - 术语表中“不再使用”的词。

  验证：导出结果逐条无残留

- [ ] 7.3 `npm run dev` 后在本地 n8n（`http://localhost:5678`）实测：
  - 公众号 v1、v2 与企业微信节点在各资源、操作之间切换时，画布副标题正确；
  - 参数显示名、hint 与操作说明正常显示；
  - 三个凭证表单和两个 Trigger 表单正常；
  - 打开一个改动前保存的工作流，参数值保留，执行请求不变。

  验证：截图或操作记录附在 PR 描述中

- [ ] 7.4 由新上下文的 `reviewer` 对照 `specs/ui-copy` 与 design.md 审查全部 diff，修正发现的问题。验证：reviewer 结论中没有未处理的问题
- [ ] 7.5 编写 PR 描述，写明 D4 改名对照、按 D9 核实后改正的文案与依据的文档页、本地实测结果。验证：PR 描述包含这三项

## Workflow follow-up

- PR 合并后归档本 change，并确认 `ui-copy` 与 11 个修改过的 spec 已同步到 `openspec/specs/`。
