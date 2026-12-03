# Design

## Context

动机与范围见 proposal.md。影响方案的现状与约束：

- 旧名共四种写法。不含 `openspec/changes/` 时，内容含旧名的受版本控制文件有 57 个：`nodes/WechatWork/` 16 个、`credentials/` 2 个、`test/` 26 个、文档与配置 5 个、主 spec 8 个；另有只需移动的文件，即 `nodes/WechatWork/` 其余 18 个与 `credentials/WechatWork.svg`。`utils/` 与公众号、ClawBot 节点的源码没有企业微信标识符。
- 节点 `name`、凭证 `name`、webhook path 属于项目 `CLAUDE.md`「兼容与依赖」中不得更改的对外标识。本变更在「企业微信没有存量用户」的前提下经确认破例一次，规则本身不改。
- lint 约束：节点文件名必须等于 `name` 首字母大写后的结果，凭证文件名必须等于类名，节点 `name` 必须是 camelCase，显示名按 title case 检查。已用 `eslint-plugin-n8n-nodes-base` 自带的工具函数验证：`weCom` → `WeCom.node.ts`、`weComTrigger` → `WeComTrigger.node.ts`，`weCom*` 均为合法 camelCase，`WeCom`、`WeCom Trigger`、`WeCom API`、`WeCom Message Push API` 经 title case 处理后不变。不需要新增 lint 豁免。
- n8n 节点面板只在显示名与 `.node.json` 的 `alias` 两个字段里做不区分大小写的模糊匹配，输入的字符要按顺序都出现在同一个字段中（已对照本机 n8n 2.50.5 的前端实现）。改名后显示名 `WeCom` 与现有别名（`微信`、`企业微信`、`wecom`、`weixin`）都匹配不了 `wechat`，不加别名时输入 `wechat` 只会列出公众号与 ClawBot 的四个节点。
- 本地 n8n 中有 8 个回归工作流引用企业微信节点或凭证（含两个已发布、带 Trigger 的「企业微信被动回复回归」「企业微信被动回复响应方式表达式回归」），`.tmp/regression/` 下的回归脚本有 39 处旧名引用；两者都不受版本控制，但要保留作回归使用。

## Goals / Non-Goals

**Goals:**

- `openspec/` 之外受版本控制的文件中不再出现旧名（见决策 3）。
- 除名称外，节点与凭证的结构完全不变：参数 `name`、类型、默认值、选项 `value`、`displayOptions`、routing、请求与输出。
- 本地回归工作流与回归脚本迁移到新名后继续可用。

**Non-Goals:**

- 不保留旧节点类型、旧凭证类型的兼容别名，不写迁移脚本给外部用户。
- 不改公众号、ClawBot 的命名（`Wechat OfficialAccount`、`Wechat ClawBot` 等写法保持现状）。
- 不改中文名「企业微信」，不改任何接口行为、错误码提示内容（引用节点与凭证名的文字除外）。
- 不改 `openspec/changes/archive/`，不调整版本号。

## Decisions

### 1. 命名映射

按品牌写法把 WeCom 当作 We + Com 两个词，与仓库保留 `ClawBot` 内部大写的做法一致；短横线与全大写形式不拆词。

| 形式 | 旧 | 新 | 出现位置 |
| --- | --- | --- | --- |
| 显示名 | `Wechat Work` | `WeCom` | 节点与凭证 `displayName`、`defaults.name`、说明与错误信息、文档、spec |
| PascalCase | `WechatWork` | `WeCom` | 目录名、文件名、类名、类型名（`IWechatWork` → `IWeCom`）、图标文件 |
| camelCase | `wechatWork` | `weCom` | 节点 `name`、凭证 `name`、`.node.json` 的 `node`、函数名（`executeWechatWork` → `executeWeCom`、`wechatWorkRequest` → `weComRequest`） |
| 测试辅助 | `wecomCrypto`、`wecomEncrypt`、`wecomSign`、`wecomDecrypt`、`wecomAesKey` | `weComCrypto`、`weComEncrypt`、`weComSign`、`weComDecrypt`、`weComAesKey` | `test/helpers/` 及其调用处 |
| 短横线 | `wechat-work` | `wecom` | `docs/wecom.md`、webhook path、文档锚点、`.node.json` 的文档链接 |
| 全大写 | `WECOM_TOKEN`、`WECOM_AES_KEY` | 不变 | 测试中的环境变量名样例 |

备选：`Wecom` / `wecom`（当作一个单词，与 `Wechat` 的处理一致）。未采用，因为标识符会与显示名 `WeCom` 的大小写不一致，而且节点类型名发布后不宜再改，应一次对齐品牌写法。

### 2. 不保留旧类型名

旧节点类型与旧凭证类型直接移除，不提供隐藏的兼容节点。备选是保留一组 `hidden: true` 的旧节点类转发到新实现，但这会让旧名长期留在代码、`package.json` 与测试里，与统一的目标相反，而目前没有需要兼容的用户。

### 3. 旧名不保留

旧名不留作搜索入口，`openspec/` 之外受版本控制的文件中一处也不保留：

- 两个 `.node.json` 的 `alias` 不加入旧名，只加入 `wechat`，变为 `微信`、`企业微信`、`wecom`、`weixin`、`wechat`。`wechat` 是本包六个节点共同的检索词，不是企业微信的旧名；加入后输入 `wechat` 仍列出全部六个节点，输入完整的 `Wechat Work` 仍不命中企业微信节点。
- `package.json` 的 `keywords` 删除 `wechat-work`（`wecom` 已在其中，不是替换），`description` 与 README 第一段英文介绍中的 `WeCom (WeChat Work)` 改为 `WeCom`。
- 测试只对新名称做正向断言（节点与凭证的名称、登记清单与预期完全一致），不写含旧名字符串的反向断言。
- `package-lock.json` 不含旧名，不需要处理。

`openspec/` 中旧名只出现在两类位置：`ui-copy`「全项目术语统一」把旧写法列为禁用、`wechat-work/credentials` 与 `wechat-work/callback` 说明旧类型名与旧路径停用，这三处需要写出旧名才能表达约束；以及 `openspec/changes/` 下的本变更与归档。

备选是把 `wechat work` 加进搜索别名并保留 keyword 与括注，让习惯旧名的用户仍能搜到。未采用：旧名会继续出现在元数据、`package.json` 与测试里，与统一的目标相反。

### 4. 替换方式

先移动文件，再按固定顺序替换内容，最后人工处理规则覆盖不到的位置：

1. 用 `git mv` 移动目录与文件，保留历史：`nodes/WechatWork/` → `nodes/WeCom/` 及其中 6 个以 `WechatWork` 开头的文件、`credentials/` 下 3 个文件、`test/nodes/WechatWork/` → `test/nodes/WeCom/`、`test/credentials/WechatWorkCredentials.test.ts`、`test/helpers/wecomCrypto.ts`、`docs/wechat-work.md`。
2. 内容替换按「长的先换」排列，避免互相覆盖：`Wechat Work` → `WeCom`，`WechatWork` → `WeCom`，`wechatWork` → `weCom`，`wecom(Crypto|Encrypt|Sign|Decrypt|AesKey)` → `weCom$1`，`wechat-work` → `wecom`。替换范围是 `nodes/`、`credentials/`、`test/`、`docs/`、`README.md`、`CLAUDE.md`、`package.json`，不含 `openspec/`。
3. 人工处理替换规则覆盖不到的两处：`package.json` 的 `keywords` 中 `wechat-work` 经第 2 步会变成重复的 `wecom`，改为直接删除该项；`package.json` 的 `description` 与 README 英文介绍中的 `(WeChat Work)` 写法不在替换规则内，手工去掉括注。

替换是机械操作，正确性靠验证兜底而不是靠逐处审阅，见决策 6。

### 5. OpenSpec 能力目录的改名时机

delta spec 写在现有路径 `wechat-work/*` 下，归档时合入 `openspec/specs/wechat-work/*`；归档之后再把目录 `git mv` 为 `openspec/specs/wecom/`，并把各文件首行标题 `# wechat-work/<能力> Specification` 改为 `# wecom/<能力> Specification`。

原因：归档按能力路径把 MODIFIED 需求合入主 spec，delta 必须指向已存在的路径；若先改目录名再归档，delta 与主 spec 的路径对不上。`wechat-work/callback` 与 `wechat-work/generic-api` 的 Purpose 段落含旧名，delta 无法修改 Purpose，在实施阶段直接编辑主 spec。`wechat-work/external-contact` 只有标题含旧名，随目录改名一并处理。

### 6. 验证手段

- **残留检查**：`git grep -nIiE 'wechat[ -]?work' -- . ':!openspec' ':!package-lock.json'` 无结果；`git grep -nE 'wecom(Crypto|Encrypt|Sign|Decrypt|AesKey)' -- test nodes` 无结果。
- **结构不变性**：用 `.tmp/regression/structure.js` 分别对 `main` 与当前分支的构建产物输出节点与凭证结构并 `diff`，差异只应是节点 `name`、凭证 `name`、显示名、webhook path 与文案中的名称。这一步证明改名没有连带改动参数或 routing。
- **常规验收**：`npm run lint`、`npx tsc --noEmit`、`npm test`；因 `package.json` 的 `n8n.nodes`、`n8n.credentials` 变化，`npm run build` 后再跑 `node scripts/verify-install.js`。构建前先清掉 `dist/`，避免旧的 `dist/nodes/WechatWork/` 残留干扰安装校验与本地加载。
- **本地 n8n 实测**：显示名、凭证、webhook 都属于项目约定的必测范围，按 specs 中新增与修改的场景逐项核对。

### 7. 本地回归资产的迁移

- 回归工作流按名称就地更新，不删除重建：节点 `type` 换成新类型名，凭证引用换成新凭证类型，节点标签中的 `Wechat Work` 连同引用它的表达式一并改名；保留工作流 ID 与 Trigger 的 `webhookId`，因此回调 URL 只有末段由 `wechat-work` 变为 `wecom`。
- 旧类型的凭证在 n8n 中不能改类型，需要新建 `WeCom API` 与 `WeCom Message Push API` 凭证。corpsecret 与消息推送 key 无法通过接口读回，由用户填写；旧凭证在迁移核对完成后由用户决定是否删除。
- `.tmp/regression/` 下的脚本按决策 1 的映射替换，目录名 `wecom-reply-mode` 已是新写法，不动。

## Risks / Trade-offs

- [机械替换漏掉某种写法，或把 `package.json` 的 keyword 换成重复项] → 决策 6 的残留检查不区分大小写且要求零命中；`package.json` 的改动逐行核对，`keywords` 中 `wecom` 只出现一次。
- [按旧名搜索不再命中：节点面板输入完整的 `Wechat Work`、npm 上搜索 `wechat-work` 都找不到企业微信节点与本包] → 经确认接受。节点面板仍可用 `WeCom`、`wecom`、`wechat`、`企业微信`、`微信`、`weixin` 搜到，README 与文档统一使用 WeCom。
- [改名时连带改了参数或 routing] → 结构不变性比对；`test/` 中既有的请求构造、errcode、分页、token 重放用例全部保留，只改名称。
- [`dist/` 或 n8n 的节点缓存里残留旧类型，实测时看到新旧节点并存] → 构建前删除 `dist/`，实测前重启 n8n。
- [已发布版本的节点文档链接指向 `docs/wechat-work.md`，合并后在 GitHub 上失效] → 接受。没有存量用户，新版本发布后链接指向 `docs/wecom.md`。
- [测试用企业微信应用的回调地址仍指向旧路径，合并后真机回调收不到] → 任务中列为需要用户在管理后台操作的事项，本地实测改用脚本构造加密回调，不依赖后台配置。
- [归档后忘记改 spec 目录名，主 spec 路径长期留有旧名] → 写入 tasks.md 的 Workflow follow-up，并给出核对命令。
- [节点类型名对外不兼容，但版本号未在本变更内调整] → 发布时由版本号变更单独处理，提交信息用 `refactor!:` 标明不兼容。

## Migration Plan

1. 从最新的 `main` 切出 `refactor/rename-wechat-work-to-wecom`，本变更目录随分支提交。
2. 按 tasks.md 完成改名、验证与本地迁移，一次合并；不分阶段发布，也不存在新旧并存的中间状态。
3. 回滚：合并前丢弃分支即可；合并后 `git revert` 该提交，本地回归工作流按同样的映射反向改回。

## Open Questions

无。
