# Proposal

## Why

本包另外两组节点都以 `Wechat` 开头（`Wechat OfficialAccount`、`Wechat ClawBot`），只有企业微信写作 `WeCom`。节点面板、凭证列表与源码目录因此不能按同一前缀归在一起。本变更把企业微信节点与凭证统一为 `Wechat WeCom` / `WechatWeCom`，与另外两组的命名方式保持一致。

## What Changes

- **BREAKING** 节点显示名与默认节点名：`WeCom` → `Wechat WeCom`，`WeCom Trigger` → `Wechat WeCom Trigger`。
- **BREAKING** 节点类型名：`weCom` → `wechatWeCom`，`weComTrigger` → `wechatWeComTrigger`。旧类型直接移除，不保留隐藏的兼容节点；使用旧类型的工作流需要换成新节点并重新配置。
- **BREAKING** 凭证显示名与类型名：`WeCom API`（`weComApi`）→ `Wechat WeCom API`（`wechatWeComApi`），`WeCom Message Push API`（`weComMessagePushApi`）→ `Wechat WeCom Message Push API`（`wechatWeComMessagePushApi`）。旧凭证类型直接移除，已保存的凭证需要重新创建。
- **BREAKING** Trigger 的 webhook path：`wecom` → `wechat-wecom`。换成新的 Trigger 节点后回调 URL 整体变化（`webhookId` 不同，末段也由 `wecom` 变为 `wechat-wecom`），企业微信管理后台已填写的回调地址需要重填。
- 源码与测试中的目录名、文件名和标识符统一改名：`WeCom` → `WechatWeCom`，`weCom` → `wechatWeCom`。例如 `nodes/WeCom/` → `nodes/WechatWeCom/`、`executeWeCom` → `executeWechatWeCom`、`IWeCom` → `IWechatWeCom`、`test/helpers/weComCrypto.ts` → `wechatWeComCrypto.ts`。
- 错误信息、操作说明、hint、README、`docs/` 中对节点与凭证的引用随显示名更新。企业微信文档 `docs/wecom.md` 补充「从 WeCom 节点迁移」一节。README 开头、章节导航之前加一个 GitHub `> [!WARNING]` 提示块，列出升级后的三项影响（旧节点无法识别、旧凭证不可选、回调地址整体变化），并链接到迁移一节。
- 以下平台名称不变：企业微信的英文名 WeCom、`docs/wecom.md` 文件名、`openspec/specs/wecom/` 能力目录、`package.json` 的 keyword `wecom`、搜索别名 `wecom`。
- `package.json`：`n8n.nodes`、`n8n.credentials` 登记新路径；`version` 保持 `2.1.0`，合并后由 CI 按提交主题 `feat!:` 自动升级并发布 `2.2.0`。
- 项目 `CLAUDE.md` 中引用企业微信节点、凭证、执行器与测试辅助的名称同步更新。
- 不变的部分：参数 `name`、选项 `value`、请求与输出结构、中文名「企业微信」，以及公众号与 ClawBot 节点。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `wecom/credentials`：凭证改称 `Wechat WeCom API`、`Wechat WeCom Message Push API`；「节点与凭证的英文名称」改为新的显示名与类型名，并约定旧类型名停用。其余引用节点名、凭证名的需求同步更新。
- `wecom/callback`：Trigger 改称 `Wechat WeCom Trigger`；「回调地址路径」改为以 `wechat-wecom` 结尾，以 `wecom` 结尾的旧地址不再接收回调。
- `wecom/generic-api`：需求与报错文字中的节点名、凭证名更新。
- `wecom/app-message`：「应用 AgentId」中的凭证名更新。
- `wecom/message-push`：「名称与参数说明」中的节点名更新。
- `node-discovery`：别名表与场景中的节点名更新，别名本身不变；文档链接的场景更新节点名。
- `ui-copy`：「全项目术语统一」区分平台英文名 WeCom 与节点名 Wechat WeCom；「界面文案使用中文」「画布副标题」中的节点名更新。

`wecom/external-contact` 与 `runtime-compatibility` 不涉及节点名或凭证名，没有 delta。

## Impact

- 对外标识：2 个节点类型名、2 个凭证类型名、1 个 webhook path、4 个显示名。项目 `CLAUDE.md`「兼容与依赖」禁止更改这些名称，本变更是经用户确认的例外。与上一次改名不同，企业微信节点已经随 2.x 版本发布，可能已有用户在使用。
- 版本号：经用户决定发布为 `2.2.0`。发版由 `.github/workflows/publish.yml` 读取上一个 tag 之后的提交主题自动完成（`feat` 开头升 minor），所以本变更不手改 `version`，提交主题用 `feat!:`。按 semver，移除节点与凭证类型本应升主版本，见 design.md「Risks / Trade-offs」。
- 源码：`nodes/WeCom/`（34 个文件，其中 16 个内容含旧名）、`credentials/WeComApi.credentials.ts`、`credentials/WeComMessagePushApi.credentials.ts`、`credentials/WeCom.svg`。`utils/`、`scripts/`，以及公众号与 ClawBot 节点的源码中没有企业微信标识符。
- 测试：内容含旧名的有 27 个文件，包括 `test/nodes/WeCom/`、`test/credentials/WeComCredentials.test.ts`、`test/helpers/weComCrypto.ts`，以及引用这些文件的 `test/utils/*`、`test/nodes/WechatOfficialAccount/*`、`test/nodes/nodeCodex.test.ts`、`test/scripts/verify-install.test.ts`、`test/smoke.test.ts`。
- 文档与配置：`README.md`、`docs/wecom.md`、`docs/official-account.md`、`CLAUDE.md`、`package.json`。
- 本地环境：`.tmp/regression/` 下的回归脚本按新名称更新；本地实测按用户要求使用 `n8n-node dev` 的 Docker 实例（n8n 3.4.2），原 2.50.6 实例的数据已不在，没有需要迁移的回归工作流；测试用企业微信应用的回调地址需要在管理后台重填。
- 依赖：无新增、无变更。
