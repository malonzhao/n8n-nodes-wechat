# Proposal

## Why

企业微信的官方英文名是 WeCom，仓库里却并存四种写法：显示名 `Wechat Work`、标识符与文件名 `WechatWork` / `wechatWork`、文档与 webhook path `wechat-work`、测试辅助 `wecom`，`package.json` 与 README 的英文介绍又写作 `WeCom (WeChat Work)`。企业微信节点目前没有存量用户，趁节点类型名与凭证类型名还没有被工作流引用，一次统一为 WeCom，不做兼容。

## What Changes

- **BREAKING** 节点显示名与默认节点名：`Wechat Work` → `WeCom`，`Wechat Work Trigger` → `WeCom Trigger`。
- **BREAKING** 节点类型名：`wechatWork` → `weCom`，`wechatWorkTrigger` → `weComTrigger`；不保留旧类型名，使用旧类型名的工作流需要重新添加节点。
- **BREAKING** 凭证显示名与类型名：`Wechat Work API`（`wechatWorkApi`）→ `WeCom API`（`weComApi`），`Wechat Work Message Push API`（`wechatWorkMessagePushApi`）→ `WeCom Message Push API`（`weComMessagePushApi`）；已保存的旧凭证需要重新创建。
- **BREAKING** Trigger 的 webhook path：`wechat-work` → `wecom`，回调 URL 末段随之变化，企业微信管理后台已填写的回调地址需要重填。
- 源码、测试的目录名、文件名与标识符统一：`WechatWork` → `WeCom`，`wechatWork` → `weCom`，测试辅助中的 `wecom*` → `weCom*`；短横线与全大写形式写作 `wecom`、`WECOM`，不拆词。
- 文档：`docs/wechat-work.md` → `docs/wecom.md`，README、`docs/`、项目 `CLAUDE.md` 中的名称、链接与锚点同步；节点元数据的文档链接指向新文件。
- `package.json`：`n8n.nodes`、`n8n.credentials` 登记新路径，`keywords` 与 `description` 的调整见下一条。
- 旧名不再保留，也不留作搜索入口：`package.json` 的 `keywords` 去掉 `wechat-work`，`description` 与 README 开头的英文介绍去掉 `(WeChat Work)` 括注；两个节点的搜索别名不加入旧名。
- 两个节点的搜索别名加入 `wechat`，变为 `微信`、`企业微信`、`wecom`、`weixin`、`wechat`：显示名改为 WeCom 后不再含 `wechat`，加上别名才能让输入 `wechat` 时仍列出本包全部六个节点。
- 错误信息、操作说明、hint 中引用节点与凭证名的文字随显示名更新。
- 中文名「企业微信」、参数名、选项值、请求与输出结构、公众号与 ClawBot 节点都不变。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `wechat-work/credentials`：凭证改称 `WeCom API`、`WeCom Message Push API`；新增企业微信节点与凭证的英文名称、类型名约定。
- `wechat-work/callback`：Trigger 改称 `WeCom Trigger`；新增回调地址路径以 `wecom` 结尾的约定。
- `wechat-work/generic-api`：需求与报错文字中的节点名、凭证名改为 WeCom。
- `wechat-work/app-message`：「应用 AgentId」中的凭证名改为 `WeCom API`。
- `wechat-work/message-push`：「名称与参数说明」中的节点名改为 WeCom。
- `node-discovery`：别名表与场景中的节点名改为 WeCom，别名加入 `wechat`，补充输入 `wechat` 的搜索场景。
- `ui-copy`：「全项目术语统一」加入 WeCom；「界面文案使用中文」「画布副标题」中的节点名改为 WeCom。

`wechat-work/external-contact` 的需求不涉及英文名称，没有 delta。能力目录 `openspec/specs/wechat-work/` 在本变更归档后改名为 `openspec/specs/wecom/`，`openspec/changes/archive/` 保持原样。

## Impact

- 对外标识：2 个节点类型名、2 个凭证类型名、1 个 webhook path、4 个显示名。项目 `CLAUDE.md`「兼容与依赖」禁止更改这些名称，本变更是经确认的一次性例外，前提是企业微信节点没有存量用户。
- 源码：`nodes/WechatWork/`（34 个文件）、`credentials/WechatWorkApi.credentials.ts`、`credentials/WechatWorkMessagePushApi.credentials.ts`、两处 `WechatWork.svg`；`utils/` 与公众号、ClawBot 节点的源码不含企业微信标识符，不改。
- 测试：`test/nodes/WechatWork/`、`test/credentials/WechatWorkCredentials.test.ts`、`test/helpers/wecomCrypto.ts`，以及引用企业微信节点或辅助函数的 `test/utils/*`、`test/nodes/WechatOfficialAccount/*`、`test/nodes/nodeCodex.test.ts`、`test/scripts/verify-install.test.ts`、`test/smoke.test.ts`、`test/helpers/fake*.ts`。
- 文档与配置：`README.md`、`docs/wechat-work.md`、`docs/official-account.md`、`CLAUDE.md`、`package.json`。
- 本地环境：本地 n8n 中引用旧节点类型与旧凭证的回归工作流，以及 `.tmp/regression/` 下的回归脚本需要迁移；测试用企业微信应用的回调地址需要在管理后台重填。
- 可发现性：在节点面板输入完整的 `Wechat Work`、在 npm 上搜索 `wechat-work`，不再能找到企业微信节点与本包；节点面板仍可用 `WeCom`、`wechat`、`企业微信`、`微信`、`weixin` 搜到。
- 依赖：无新增、无变更。
- 版本号：不在本变更内调整，发布时另行处理。
