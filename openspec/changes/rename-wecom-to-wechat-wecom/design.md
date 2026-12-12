# Design

## Context

动机与范围见 proposal.md。以下现状与约束会影响方案：

- 2026-12-02 的 `rename-wechat-work-to-wecom` 做过同类改名，见 `openspec/changes/archive/2026-12-02-rename-wechat-work-to-wecom/`。它的替换顺序、结构不变性比对、回归工作流就地迁移（`.tmp/regression/wecom-rename/migrate.js`）都可以复用。
- 那一次的前提是企业微信节点还没有存量用户。这次企业微信节点已随 2.x 发布，用户仍决定直接移除旧类型，不提供兼容节点。
- 旧名统计（不含 `openspec/`、`package-lock.json`）：
  - 内容含旧名的受版本控制文件：`nodes/WeCom/` 16 个、`credentials/` 2 个、`test/` 27 个，文档与配置 5 个（README、`docs/wecom.md`、`docs/official-account.md`、`CLAUDE.md`、`package.json`）；
  - 只需移动的文件：`nodes/WeCom/` 其余 18 个，以及 `credentials/WeCom.svg`；
  - `utils/`、`scripts/`，以及公众号与 ClawBot 节点的源码中，都没有企业微信标识符。
- 小写的 `wecom` 有两种含义：
  - 平台名：文档文件名 `docs/wecom.md`、搜索别名、`package.json` 的 keyword、测试中的代理地址样例 `https://relay.example.com/wecom`；
  - 节点：webhook path `wecom`、文档锚点 `#wecom-trigger`。
  
  替换时不能对 `wecom` 做全局替换。
- 全大写的 `WECOM_TOKEN`、`WECOM_AES_KEY` 是测试里的环境变量名样例，指平台，不改。
- lint 约束有四条：节点文件名必须等于 `name` 首字母大写，凭证文件名必须等于类名，节点 `name` 必须是 camelCase，显示名按 title case 检查。新名的预期结果如下，由实施时的 `npm run lint` 确认，不新增豁免：
  - `wechatWeCom` 对应 `WechatWeCom.node.ts`，`wechatWeComTrigger` 对应 `WechatWeComTrigger.node.ts`；
  - `Wechat WeCom` 只是现有两种写法 `Wechat OfficialAccount` 与 `WeCom` 的组合，这两种写法都已通过 lint。

## Goals / Non-Goals

**Goals:**

- 在 `openspec/` 之外，节点与凭证层面的旧名全部消失，平台名 WeCom 保留（见决策 1、3）。
- 除名称与 webhook path 外，节点与凭证的结构完全不变，包括参数 `name`、类型、默认值、选项 `value`、`displayOptions`、routing、请求与输出。
- 本地回归工作流与回归脚本迁移到新名后可以继续使用。
- 给外部用户一份可以照着操作的迁移说明。

**Non-Goals:**

- 不提供隐藏的兼容节点，不保留旧凭证类型，也不写给外部用户用的迁移脚本。
- 不改平台名：`docs/wecom.md`、`openspec/specs/wecom/`、搜索别名与 keyword 中的 `wecom`，以及中文名「企业微信」。
- 不改公众号、ClawBot 节点，不改 `openspec/changes/archive/`。

## Decisions

### 1. 命名映射

规则：节点与凭证的名称加上 `Wechat` 前缀；平台名 WeCom 保持不变。

| 形式 | 旧 | 新 | 出现位置 |
| --- | --- | --- | --- |
| 显示名 | `WeCom`、`WeCom Trigger`、`WeCom API`、`WeCom Message Push API` | 前面加 `Wechat ` | 节点与凭证的 `displayName`、`defaults.name`；说明、hint 与错误信息中对节点和凭证的引用；文档；spec |
| PascalCase | `WeCom*` | `WechatWeCom*` | 目录名、文件名、类名、类型名（`IWeCom` → `IWechatWeCom`）、图标文件 |
| camelCase | `weCom*` | `wechatWeCom*` | 节点 `name`、凭证 `name`、`.node.json` 的 `node`、函数名（`executeWechatWeCom`、`wechatWeComRequest`、`getWechatWeComHint`）、测试辅助（`wechatWeComCrypto`、`wechatWeComEncrypt`、`wechatWeComSign`、`wechatWeComDecrypt`、`wechatWeComAesKey`） |
| 短横线 | webhook path `wecom`、锚点 `#wecom-trigger` | `wechat-wecom`、`#wechat-wecom-trigger` | Trigger 的两个 webhook、`docs/wecom.md` 的目录 |
| 平台名 | `WeCom`（如 `package.json` 的 `description`、README 首段英文介绍）、`wecom`（文档文件名、别名、keyword、代理地址样例）、`WECOM_*` | 不变 | — |

测试辅助也按 camelCase 规则改名。它们虽然实现的是平台的加解密算法，但按统一规则改名后，残留检查可以不设例外。

备选方案：测试辅助保留 `weCom*`，理由是它们代表平台而非节点。未采用，因为这样残留检查需要逐个列出例外，而保留下来的 `weComCrypto` 与节点名 `wechatWeCom` 混在一起，容易引起误读。

### 2. 不保留旧类型

旧节点类型与旧凭证类型直接移除，`package.json` 只登记新路径。这是用户的决定。

备选方案是保留 `hidden: true` 的旧节点类与旧凭证类，让旧工作流照常运行。用户考虑过后未选，代价是升级后的工作流需要手动迁移，迁移方式见决策 5。

### 3. 平台名与文档路径不变

- `docs/wecom.md` 不改名。另外两组的文档 `official-account.md`、`clawbot.md` 也按平台命名；2.1.0 已发布的 `.node.json` 链接指向这个文件，不改名就不会失效，正需要迁移的旧版本用户能直接打开迁移说明。
- 实施中曾按 `docs/wechat-wecom.md` 改名并保留跳转页，后经用户决定恢复原文件名，不保留跳转页。
- 能力目录 `openspec/specs/wecom/` 不改名。delta 写在现有路径下，归档时直接合入，不需要上一次那样的归档后 `git mv`。
- 别名保持 `微信`、`企业微信`、`wecom`、`weixin`、`wechat`。新显示名本身就包含 `wechat` 与 `wecom`，保留别名不影响搜索结果，也省去改动元数据与测试。
- `package.json` 的 `description` 与 README 首段英文介绍描述的是平台（`WeChat Official Account, WeCom and WeChat ClawBot`），不改。

### 4. 替换方式

先移动文件，再按固定顺序替换内容，最后人工核对规则覆盖不到的位置。

1. 用 `git mv` 移动目录和文件，以保留历史：
   - `nodes/WeCom/` → `nodes/WechatWeCom/`，其中 6 个以 `WeCom` 开头的文件改名为 `WechatWeCom*`；
   - `credentials/` 下的 3 个 `WeCom*` 文件；
   - `test/nodes/WeCom/` 及其中的 `WeCom.node.test.ts`；
   - `test/credentials/WeComCredentials.test.ts`；
   - `test/helpers/weComCrypto.ts`。
2. 内容替换只作用于 `nodes/`、`credentials/`、`test/`、`docs/`、`README.md`、`CLAUDE.md`、`package.json`，按以下顺序执行，后一步不会改动前一步的结果：
   1. 标识符开头：`\bWeCom(?=[A-Z_])` → `WechatWeCom`（如 `WeComApi`、`WeComTrigger`），`\bweCom` → `wechatWeCom`（如 `weComApi`、`weComEncrypt`）；
   2. 函数名里的片段：`(?<=[a-z])(?<![Ww]echat)WeCom` → `WechatWeCom`（如 `executeWeCom` → `executeWechatWeCom`、`getWeComHint` → `getWechatWeComHint`）。负向后顾排除上一步已生成的 `wechatWeCom`、`WechatWeCom`；独立类名 `class WeCom` 与 `IWeCom` 规则覆盖不到，手改；
   3. 路径：`/WeCom/`、`/WeCom.`、`'./WeCom'`、`file:WeCom.svg` 等中的 `WeCom` → `WechatWeCom`；
   4. 显示名：剩余的独立单词 `WeCom`（前面不是 `Wechat `）→ `Wechat WeCom`；
   5. 短横线：以下位置改为新写法，逐处手改，不做全局替换：
      - Trigger 的 `path: 'wecom'` 与测试中对应的断言改为 `wechat-wecom`；
      - 文档中的 `#wecom-trigger` 与「路径以 `wecom` 结尾」。
3. 人工核对第 4 步（显示名）的结果。规则会把平台名也改成 `Wechat WeCom`，需要恢复：
   - `package.json` 的 `description`；
   - README 首段的英文介绍；
   - 其他用 WeCom 指平台而非节点或凭证的句子。
   
   判断标准：句子指的是节点或凭证，就用新名；指的是企业微信这个产品，就保留 `WeCom`。

### 5. 外部用户的迁移说明

`docs/wecom.md` 新增一节「从 WeCom 节点迁移」，先写适用版本（2.2.0 起），再分三步：

1. 新建凭证：新建 `Wechat WeCom API`、`Wechat WeCom Message Push API` 凭证，按原值填写。
2. 替换节点：把显示为无法识别的 WeCom、WeCom Trigger 节点换成新节点，参数名与取值不变。无法识别的节点在设置面板中不显示参数（n8n 3.4.2 实测），原值用工作流菜单「Export JSON」导出后在 `parameters` 中查看。
3. 更新回调 URL：新 Trigger 的 `webhookId` 不同，整条地址都会变化，末段也由 `wecom` 变为 `wechat-wecom`；把企业微信管理后台「接收消息」的 URL 改为新 Trigger 的生产地址并重新保存验证。

README 开头、章节导航之前加一个 GitHub `> [!WARNING]` 提示块：

- 标题为「从 2.1 及更早版本升级到 2.2.0 前请先阅读」；
- 分三条列出影响：旧节点无法识别、旧凭证不可选、回调地址整体变化（末段由 `wecom` 变为 `wechat-wecom`）；
- 末尾链接到 `docs/wecom.md#从-wecom-节点迁移`。

选用提示块的原因：它在 GitHub 上显示为醒目的警示块，在 npm 上显示为引用块，文字都完整可读，而且不算新增一级章节，符合 README「一级章节固定」的约定。「安装」一章不再另加提示，避免重复。

### 6. 验证手段

- 残留检查。以下检查都排除 `openspec`、`package-lock.json`，且都应无输出：
  - 标识符：`git grep -nP '\bWeCom[A-Z_]|\bweCom|(?<=[A-Za-z])(?<![Ww]echat)WeCom' -- . ':!openspec' ':!package-lock.json'`，覆盖 `IWeCom` 这类大写前缀，并排除 `WechatWeCom`、`wechatWeCom`；
  - 显示名：`git grep -nP '(?<!Wechat )(?<![A-Za-z])WeCom(?![A-Za-z])'` 的命中只剩决策 4 第 3 步列出的平台名句子，逐条记入实施记录；
  - webhook path：`git grep -n "'wecom'" -- nodes test`。
- 结构不变性。用 `.tmp/regression/structure.js` 分别对 `main` 与本分支的构建产物输出结构，再做 `diff`。差异只能出现在以下位置：节点与凭证的 `name`、显示名、`defaults.name`、`icon`、节点 `credentials[].name`、webhook `path`，以及文案中的名称。
- 常规验收。依次运行 `npm run lint`、`npx tsc --noEmit`、`npm test`。由于 `package.json` 的 `n8n` 登记变了，还要在 `npm run build` 后运行 `node scripts/verify-install.js`；构建前删除 `dist/`。
- 本地 n8n 实测。显示名、凭证、webhook 都在项目约定的必测范围内，按 specs 中修改过的场景逐项核对。

### 7. 本地实例与回归资产

规划时打算沿用上一次的做法：在 2.50.6 外部模式实例上就地迁移回归工作流、保留 `webhookId`，并用 n8n CLI 复制旧凭证的密文。实施时用户已把原数据目录改名为 `~/.n8n-node-cli.bak`（只剩 `.env` 与 `.cache`），并要求改用 `n8n-node dev` 的 Docker 实例（n8n 3.4.2），所以改为：

- 不迁移回归工作流（4.3 不适用）。Docker 实例中按名称新建本次的回归工作流：「Wechat WeCom 改名回归 新节点」「Wechat WeCom 改名回归 旧类型」，以及由 `wecom-reply-mode/run.js` 新建的被动回复回归。
- 凭证新建，不复制：`Wechat WeCom Test` 填 `CLAUDE.local.md` 中的 corpid 与 corpsecret，经环境变量传给脚本；`Wechat WeCom Webhook Test` 填用户后补的消息推送 key；另有两个填假值的凭证只用于核对类型。
- `.tmp/regression/` 下的脚本按决策 1 的映射替换，凭证实例名与历史记录不动；本次新增的脚本放在 `.tmp/regression/wechat-wecom-rename/`。`evidence-*` 目录与上一次的 `wecom-rename/` 是历史取证，不动。

## Risks / Trade-offs

- [已安装 2.1.0 的用户升级后，工作流中的企业微信节点显示为无法识别，凭证不可选，回调失效] → 这是用户确认接受的代价。缓解措施是决策 5 的迁移说明和 README 中的入口；提交主题用 `feat!:` 标明不兼容。
- [版本号 2.2.0 不符合 semver] → 移除节点类型与凭证类型属于不兼容变更，按 semver 应发布 3.0.0，用户选择了 2.2.0。版本由 CI 的 `scripts/update-version.js` 按提交主题决定：`feat` 开头升 minor，主题含 `BREAKING CHANGE` 升 major，`refactor!:` 不发版。因此 `package.json` 的 `version` 保持 `2.1.0`，提交主题用 `feat!:`，合并后 CI 发布 2.2.0；分支随之由 `refactor/` 改名为 `feat/`。实施中曾手改为 2.2.0，经审查发现会与 CI 错位（合并后不发版，之后再合入 `feat` 会跳到 2.3.0），已恢复。
- [npm 包页面不渲染 GitHub 的 `[!WARNING]` 提示块语法] → npm 上它会显示为普通引用块，文字仍然完整可读，可以接受；实施时在本地用 prettier 确认这一语法原样保留。
- [机械替换误改平台名，或漏改某种写法] → 用决策 6 的残留检查兜底，并人工核对决策 4 第 3 步列出的位置。
- [规则误改测试中的代理地址样例 `relay.example.com/wecom`] → 第 5 步只逐处手改 webhook path 与锚点，不对 `wecom` 做全局替换。
- [改名时连带改了参数或 routing] → 用结构不变性比对检查；既有的请求构造、errcode、分页、token 重放用例全部保留，只改其中的名称。
- [`dist/` 或 n8n 节点缓存中残留旧类型，实测时看到新旧节点并存] → 构建前删除 `dist/`，实测前重启 n8n。
- [测试用企业微信应用的回调地址仍指向旧路径] → 在任务中列为需要用户在管理后台操作的事项。本地实测改用脚本构造加密回调，不依赖后台配置。
- [工作区中未提交的 `package.json` `dev` 脚本改动（去掉了 `--external-n8n`）与本变更混在一起] → 这处改动不属于本变更，提交时不纳入。实测按用户要求使用该脚本启动的 Docker 实例。

## Migration Plan

1. 本变更在分支 `feat/rename-wecom-to-wechat-wecom` 上进行，该分支已从最新的 `main` 切出，本变更目录随分支提交。
2. 按 tasks.md 完成改名、验证与本地迁移，一次合并；不存在新旧并存的中间状态。
3. 回滚：合并前丢弃分支即可。合并后执行 `git revert`，本地回归工作流按同样的映射反向改回。已发布到 npm 的 2.2.0 无法撤回，只能再发一个新版本。
