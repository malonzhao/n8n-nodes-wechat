# Tasks

名称映射见 design.md 决策 1，平台名不变的范围见决策 3，替换顺序见决策 4。

## 1. 准备与基线

- [x] 1.1 确认分支 `feat/rename-wecom-to-wechat-wecom`（创建时为 `refactor/…`，因发版规则改名，见 design.md「Risks / Trade-offs」） 基于最新的 `origin/main`。工作区中未提交的 `package.json` `dev` 脚本改动不属于本变更，全程不暂存、不提交。
  - 验证：`git merge-base HEAD origin/main` 等于 `git rev-parse origin/main`；`git status --short` 中除了本变更目录，只有 ` M package.json`。
- [x] 1.2 改名前记录基线：
  - 记下 `npm test` 的用例总数；
  - 删除 `dist/`，运行 `npm run build`，再用 `.tmp/regression/structure.js` 把结构输出到 `.tmp/regression/struct-base.json`，覆盖上一次的同名文件。
  - 验证：`struct-base.json` 包含企业微信两个节点与两个凭证的键，且内容非空；`Tests: N passed` 记入实施记录。

## 2. 源码、测试与文档改名（spec：wecom/credentials「节点与凭证的英文名称」、wecom/callback「回调地址路径」，以及各能力的 MODIFIED 需求）

- [x] 2.1 先改 spec：delta 无法修改 Purpose，所以直接编辑主 spec。把 `openspec/specs/wecom/callback/spec.md` 与 `openspec/specs/wecom/generic-api/spec.md` Purpose 段落中的 `WeCom Trigger`、`WeCom API`、`WeCom 节点` 改为带 `Wechat ` 前缀的写法。
  - 验证：两个文件中 `## Purpose` 与 `## Requirements` 之间不再出现不带前缀的节点名或凭证名；`git diff --stat` 显示每个文件只改了 1 行。
- [x] 2.2 用 `git mv` 移动目录和文件：
  - `nodes/WeCom/` → `nodes/WechatWeCom/`，其中 `WeCom.node.ts`、`WeCom.node.json`、`WeCom.type.ts`、`WeCom.svg`、`WeComTrigger.node.ts`、`WeComTrigger.node.json` 改为 `WechatWeCom*`；
  - `credentials/WeCom.svg`、`WeComApi.credentials.ts`、`WeComMessagePushApi.credentials.ts` 改为 `WechatWeCom*`；
  - `test/nodes/WeCom/` → `test/nodes/WechatWeCom/`，其中 `WeCom.node.test.ts` 改为 `WechatWeCom.node.test.ts`；
  - `test/credentials/WeComCredentials.test.ts` → `WechatWeComCredentials.test.ts`；
  - `test/helpers/weComCrypto.ts` → `wechatWeComCrypto.ts`；
  - `docs/wecom.md` 不移动。
  - 验证：`git ls-files | grep -v '^openspec/' | grep -E '(^|/)(WeCom|weCom)'` 无输出；`git status --short` 中这些文件都显示为重命名（`R`）。
- [x] 2.3 按决策 4 替换 `nodes/WechatWeCom/` 与 `credentials/` 中的内容，涉及：
  - 类名、`displayName`、`defaults.name`；
  - 节点 `name`（`wechatWeCom`、`wechatWeComTrigger`）、凭证 `name`（`wechatWeComApi`、`wechatWeComMessagePushApi`）；
  - 节点的 `credentials[].name` 与 `RESOURCE_CREDENTIALS`；
  - `icon`（`file:WechatWeCom.svg`）；
  - Trigger 的两处 webhook `path`（`wechat-wecom`）；
  - 函数名与类型名（`executeWechatWeCom`、`wechatWeComRequest`、`getWechatWeComHint`、`IWechatWeCom`）、import 路径；
  - 错误信息、操作说明、hint 与注释中引用的节点名和凭证名；
  - 两个 `.node.json`：`node` 改为 `n8n-nodes-wechat.wechatWeCom`、`n8n-nodes-wechat.wechatWeComTrigger`，文档链接与 `alias` 不变。
  
  不新增 lint 豁免。
  - 验证：
    - 对 `nodes` 与 `credentials` 运行决策 6 的标识符残留检查，无输出；
    - `git grep -nP '(?<!Wechat )(?<![A-Za-z])WeCom(?![A-Za-z])' -- nodes credentials` 的每条命中都是指企业微信平台，逐条列出；
    - `npm run lint` 无错误，警告只有既有的 `icon-prefer-themed-variants`。
- [x] 2.4 更新 `package.json`，只改以下内容：
  - `n8n.nodes` 改为 `dist/nodes/WechatWeCom/WechatWeCom.node.js`、`dist/nodes/WechatWeCom/WechatWeComTrigger.node.js`；
  - `n8n.credentials` 改为 `dist/credentials/WechatWeComApi.credentials.js`、`dist/credentials/WechatWeComMessagePushApi.credentials.js`；
  - `version` 保持 `2.1.0`，由 CI 发版时升级。
  
  `description`、`keywords`、依赖都不动，不跑 prettier，保持 npm 写出的 2 空格缩进。工作区中的 `dev` 脚本改动不暂存，用 `git add -p` 只暂存上述行。
  - 验证：
    - `n8n.nodes`、`n8n.credentials` 中的每一项去掉 `dist/`、把 `.js` 换成 `.ts` 后，源文件都存在；
    - `git diff --cached package.json` 只有 `n8n` 下的 4 行。
- [x] 2.5 替换 `test/` 中的内容并补用例。
  - 除已移动的文件外，还要修改 `test/helpers/fakeExecuteFunctions.ts`、`fakeWebhookFunctions.ts`、`test/utils/*`、`test/nodes/WechatOfficialAccount/*`、`test/nodes/nodeCodex.test.ts`、`test/scripts/verify-install.test.ts`、`test/smoke.test.ts` 中的引用；
  - `describe`、`it` 中文标题里的名称同步更新；
  - `WECOM_TOKEN`、`WECOM_AES_KEY`、`relay.example.com/wecom` 不动。
  
  断言要覆盖以下内容：
  - 两个节点的 `displayName`、`defaults.name` 为 `Wechat WeCom`、`Wechat WeCom Trigger`，`name` 为 `wechatWeCom`、`wechatWeComTrigger`，`credentials[].name` 为 `wechatWeComApi`、`wechatWeComMessagePushApi`；
  - 两个凭证的 `displayName` 为 `Wechat WeCom API`、`Wechat WeCom Message Push API`，`name` 与之对应；
  - Trigger 的 GET、POST 两个 webhook 的 `path` 都是 `wechat-wecom`；
  - `nodeCodex` 的键改为新类型名，`docFile` 仍为 `wecom.md`，别名不变；
  - `package.json` 的 `n8n.nodes`、`n8n.credentials` 与预期清单完全一致。
  - 验证：
    - `npx tsc --noEmit` 通过；
    - `npm test` 全部通过，用例数不少于 1.2 的基线；
    - 对 `test` 运行决策 6 的标识符残留检查，无输出；
    - `git grep -n "'wecom'" -- test` 只剩 `nodeCodex.test.ts` 别名表中的平台别名 `'wecom'`。
- [x] 2.6 更新文档：
  - `docs/wecom.md`：
    - 标题改为 `### Wechat WeCom API`、`### Wechat WeCom Message Push API`、`## Wechat WeCom Trigger`；
    - 目录锚点改为 `#wechat-wecom-trigger`；
    - 「路径以 `wecom` 结尾」改为 `wechat-wecom`；
    - 正文中的节点名与凭证名更新；
    - 按决策 5 新增「从 WeCom 节点迁移」一节，并在目录中登记。
  - `README.md`：
    - 节点表与凭证说明中的名称更新；
    - 使用要点中的名称更新；
    - 按决策 5，在开头、章节导航之前加 `> [!WARNING]` 升级提示块，分三条列出影响，并链接到 `docs/wecom.md#从-wecom-节点迁移`；
    - 首段英文介绍不变，一级章节不增减。
  - `docs/official-account.md` 中对 Trigger 的一处引用更新。
  - 验证：
    - `npx prettier --check README.md docs` 通过；
    - prettier 格式化后，README 中的 `> [!WARNING]` 原样保留；
    - README 与 `docs/` 中每个指向 `wecom.md` 的链接和锚点（包括 `#从-wecom-节点迁移`、`#wechat-wecom-trigger`），都能在目标文件中找到对应标题；`docs/` 下不存在 `wechat-wecom.md`；
    - `git grep -nP '(?<!Wechat )(?<![A-Za-z])WeCom(?![A-Za-z])' -- README.md docs` 只剩指平台的句子，逐条列出。
- [x] 2.7 更新项目 `CLAUDE.md`：
  - lint 豁免清单中的 `WechatWeComMessagePushApi`；
  - 结构清单中的 `WechatWeCom`；
  - 执行器 `executeWechatWeCom`；
  - 凭证范例 `WechatWeComApi`；
  - 测试范例 `test/helpers/wechatWeComCrypto.ts`。
  
  「兼容与依赖」的规则文字不改。
  - 验证：对 `CLAUDE.md` 运行决策 6 的标识符残留检查，无输出；`git diff CLAUDE.md` 只涉及上述名称。

## 3. 残留与结构核对

- [x] 3.1 在全仓库运行决策 6 的三项残留检查。
  - 验证：标识符检查与 webhook path 检查都无输出；显示名检查的命中全部是指平台的句子，命令与结果记入实施记录。
- [x] 3.2 检查结构不变性：
  - 删除 `dist/` 后运行 `npm run build`；
  - 把 `.tmp/regression/structure.js` 中的加载路径与类名改为新名，输出键名不变；
  - 输出 `.tmp/regression/struct-head.json`，与 1.2 的 `struct-base.json` 做 `diff`。
  - 验证：差异只出现在节点与凭证的 `name`、显示名、`defaults.name`、`icon`、节点 `credentials[].name`、webhook `path`，以及凭证测试 `message` 等文案中的名称；参数 `name`、类型、默认值、选项 `value`、`displayOptions`、routing 都没有差异。
- [x] 3.3 安装校验：运行 `node scripts/verify-install.js`。
  - 验证：校验通过；`ls dist/nodes dist/credentials` 中有 `WechatWeCom*`，没有 `WeCom*`。

## 4. 本地 n8n 迁移与实测

- [x] 4.1 把 `.tmp/regression/` 下回归脚本与 README 中的名称按决策 1 的映射替换：
  - `structure.js` 已在 3.2 中处理；
  - `ui-copy.json` 是导出产物，重新导出，不手改；
  - `evidence-*` 与 `wecom-rename/` 是历史取证，不动。
  - 验证：按 `.tmp/regression/README.md` 运行文案检查与副标题求值，两项都通过；重新导出的 `ui-copy.json` 中，节点与凭证名称都带 `Wechat` 前缀。
- [x] 4.2 启动本地 n8n 并加载本分支的节点，新建 `Wechat WeCom API` 与 `Wechat WeCom Message Push API` 凭证。实施中按用户要求改用 `n8n-node dev` 的 Docker 实例（n8n 3.4.2），该实例没有旧凭证可复制，改为新建：`Wechat WeCom Test` 填 `CLAUDE.local.md` 中的 corpid 与 corpsecret；`Wechat WeCom Webhook Test` 填 `CLAUDE.local.md` 中的消息推送 key（用户后补）。
  - 验证：
    - `Wechat WeCom Test` 与 `Wechat WeCom Webhook Test` 凭证测试都提示可用；
    - 在新建凭证列表中输入「WeCom」，只出现 `Wechat WeCom API` 与 `Wechat WeCom Message Push API`。
- [x] 4.3 不适用：原 2.50.6 实例的数据目录已由用户改名为 `~/.n8n-node-cli.bak`，其中只剩 `.env` 与 `.cache`，没有可迁移的回归工作流；Docker 实例中也没有引用旧类型的回归工作流。经用户确认标为不适用。本次在 Docker 实例上新建的回归工作流与 `.tmp/regression/wechat-wecom-rename/` 下的脚本保留作回归资产。
  - 验证：`GET /rest/workflows` 中除本次新建的回归工作流外，没有含 `CUSTOM.weCom`、`CUSTOM.weComTrigger` 的工作流。
- [x] 4.4 按 specs 中的场景逐项实测，并记录结果：
  - 节点面板（node-discovery「搜索别名」）：
    - 分别输入「WeCom」「Wechat WeCom」「企业微信」「wecom」，都出现 Wechat WeCom 与 Wechat WeCom Trigger；
    - 输入「微信」或「wechat」，出现全部六个节点。
  - 节点与凭证类型（wecom/credentials「节点与凭证的英文名称」）：
    - 新建 Wechat WeCom 与 Wechat WeCom Trigger 节点并选好凭证，导出的节点类型为 `wechatWeCom`、`wechatWeComTrigger`，凭证类型为 `wechatWeComApi`、`wechatWeComMessagePushApi`；
    - 打开含旧类型 `weCom` 的工作流，节点显示为无法识别；
    - 为新节点选凭证时，不出现旧的 `WeCom API` 凭证（Docker 实例中没有旧类型凭证，此项无法实测，由「新建凭证列表只出现两个新凭证」与已加载凭证类型中没有 `weCom*` 间接确认）。
  - 回调（wecom/callback「回调地址路径」）：
    - 用 `.tmp/regression/wecom-reply-mode/run.js` 向新地址发送加密回调，返回 HTTP 200，响应体解密后是被动回复内容；
    - 向末段为 `wecom` 的旧地址发送同一请求，返回 404。
  - 真实请求：用 `Wechat WeCom API` 凭证通过「通用接口 - 调用接口」发起一次请求，成功返回。
  - 报错文字（wecom/generic-api、wecom/callback）：
    - 选中「Custom API Call」执行，报错中的节点名与凭证名带 `Wechat` 前缀；
    - 被动回复在没有上游 Trigger 时，报错提到 Wechat WeCom Trigger。
  - 文档链接：节点设置面板中的文档链接为 `…/blob/main/docs/wecom.md`。
  - 验证：每项记录实际结果，附执行 ID 或截图；任何一项不符，就回到第 2 组修正。

## 5. 整体验收

- [x] 5.1 运行 `openspec validate rename-wecom-to-wechat-wecom --strict`。
  - 验证：校验通过。
- [x] 5.2 运行 `npm run lint`、`npx tsc --noEmit`、`npm test`。
  - 验证：lint 为 0 个错误，警告只有既有的 `icon-prefer-themed-variants`；`tsc` 通过；`npm test` 通过。
- [x] 5.3 核对改动范围：运行 `git diff --cached --stat -M main`。
  - 验证：输出中没有 `utils/`、`nodes/WechatOfficialAccount/`、`nodes/WechatClawBot/`、`openspec/changes/archive/`、`package-lock.json`；`openspec/specs/` 只有 2.1 改的两个文件；`package.json` 只有 2.4 中的那几行；汇总行记入实施记录。
- [x] 5.4 提交。
  - 主题用 `feat!: 企业微信节点与凭证改名为 Wechat WeCom`；
  - 正文写明背景、范围、验证步骤；
  - 正文说明更改节点 `name`、凭证 `name`、webhook path 是经用户确认的例外，旧类型不保留，迁移说明见 `docs/wecom.md`，README 开头有升级提示；
  - 正文说明 `version` 不手改、由 CI 按 `feat!:` 发布 2.2.0，这是用户的选择。
  - 验证：`git log -1` 的提交信息包含上述说明；`git status --short` 中只剩未暂存的 `package.json` `dev` 脚本改动。

## Workflow follow-up

- 评审通过后归档本变更，delta 合入 `openspec/specs/wecom/*`、`openspec/specs/node-discovery/`、`openspec/specs/ui-copy/`。能力目录不改名。
- 以下事项需要用户操作：
  - 在企业微信管理后台，把测试应用「接收消息」的 URL 改为本地实例中新 Trigger 的生产地址（整条地址都会变化），然后重新保存验证；
  - 决定是否删除本地 n8n 中的旧类型凭证。
- 回归脚本与回归工作流保留，不删除、不归档、不停用。
- 以下两项的移除时机（比如下一个大版本）由用户决定：README 开头的升级提示块、`docs/wecom.md` 中的「从 WeCom 节点迁移」一节。
- `git push`、创建 PR 与发布 npm 都需要先获得确认。

## 实施记录

- 1.1 `git merge-base HEAD origin/main` 与 `origin/main` 同为 `dc5fca4`；工作区只有 ` M package.json`（`dev` 脚本，不提交）与本变更目录。
- 1.2 基线：`npm test` 为 58 个 suite、`Tests: 1838 passed`；`struct-base.json` 已用 `tsc --outDir .tmp/regression/build` 的产物重新生成，`WW`、`WWTrigger`、`credWW`、`credPush` 均非空。
- 2.1 `git diff --stat openspec/specs`：`callback/spec.md`、`generic-api/spec.md` 各 `1 +-`；两个文件 `## Purpose` 段落对 `(?<!Wechat )(?<![A-Za-z])WeCom(?![A-Za-z])` 无命中。
- 2.2 `git ls-files | grep -v '^openspec/' | grep -E '(^|/)(WeCom|weCom)'` 无输出；`git status --short` 中 `nodes/WeCom/*`、3 个 `credentials/WeCom*`、`test/nodes/WeCom/*`、`WeComCredentials.test.ts`、`weComCrypto.ts` 均为 `R`。按改名后的决策，`docs/wecom.md` 不改名，`docs/` 下只有 `clawbot.md`、`official-account.md`、`wecom.md`。
- 2.3 替换规则第 2 步 `(?<=[a-z])WeCom` 会命中第 1 步生成的 `wechatWeCom`、`WechatWeCom`（`t` 为小写），实施时加了 `(?<![Ww]echat)`；`class WeCom`、`IWeCom` 规则覆盖不到，手改为 `WechatWeCom`、`IWechatWeCom`。`nodes`、`credentials` 的标识符检查（`git grep -nP '\bWeCom[A-Z_]|\bweCom|(?<=[A-Za-z])(?<![Ww]echat)WeCom'`）与显示名检查均无输出，没有指平台的命中；`.node.json` 文档链接保持 `docs/wecom.md`；`npm run lint` 退出码 0，无错误、无警告。
- 2.4 `git add -p package.json` 当时暂存 `version` 与 `n8n` 下 4 行；`version` 已在审查修正中恢复为 `2.1.0`，最终暂存区只有 `n8n` 下 4 行，`dev` 脚本改动仍未暂存；`n8n.nodes`、`n8n.credentials` 共 10 项对应的 `.ts` 源文件都存在。
- 2.5 `npx tsc --noEmit` 通过；`npm test`：`Test Suites: 58 passed, 58 total`、`Tests: 1838 passed, 1838 total`，与基线持平。名称、凭证 `name`、webhook `path`、`package.json` 登记清单的断言都已存在，改名后即覆盖 2.5 列出的各项，未新增用例。`test` 的标识符检查无输出；`git grep -n "'wecom'" -- test` 只剩 `nodeCodex.test.ts` 别名表中的平台别名 `'wecom'`。
- 2.6 `npx prettier --check README.md docs`：`All matched files use Prettier code style!`，格式化后 README 第 15 行 `> [!WARNING]` 原样保留。README、`docs/` 中指向 `wecom.md` 的 5 个链接与 `wecom.md` 内 13 个锚点（含 `#从-wecom-节点迁移`、`#wechat-wecom-trigger`）均能找到对应标题；`git grep -n 'wechat-wecom\.md' -- . ':!openspec'` 无输出。显示名检查剩余命中见 3.1。
- 2.7 `CLAUDE.md` 只改 5 处名称（`WechatWeComMessagePushApi`、结构清单 `WechatWeCom`、`executeWechatWeCom`、`WechatWeComApi`、`test/helpers/wechatWeComCrypto.ts`），标识符与显示名检查均无输出。
- 3.1 全仓库（排除 `openspec`、`package-lock.json`）：标识符检查与补充的大写前缀检查 `(?<=[A-Z])WeCom` 均无输出。webhook path 检查 `git grep -n "'wecom'" -- nodes test` 只剩 `test/nodes/nodeCodex.test.ts:15` 的搜索别名 `'wecom'`，属平台名。显示名检查剩余 9 条：`README.md:9` 首段英文介绍、`package.json:4` `description` 指平台；`README.md:18`、`19`、`22` 升级提示块，`docs/wecom.md:13`、`296`、`298`、`301` 迁移一节的目录、标题与正文，均为有意保留的旧名。
- 3.2 `structure.js` 的加载路径与类名已改为 `WechatWeCom*`（键名不变）。`struct-base.json` 与 `struct-head.json` 的 diff 只有：两个节点的 `name`、`icon`、`defaults.name`、`credentials[].name`，Trigger 两处 webhook `path`（`wecom` → `wechat-wecom`），两个凭证的 `name`；参数、选项、`displayOptions`、routing 无差异。
- 3.3 删除 `dist/` 后 `npm run build` 成功；`node scripts/verify-install.js` 退出码 0，10 个入口加载通过，元数据校验 6 个节点；`dist/nodes`、`dist/credentials` 中只有 `WechatWeCom*`，没有 `WeCom*`。
- 审查修正（独立审查后）：`version` 恢复 `2.1.0`，分支改名为 `feat/rename-wecom-to-wechat-wecom`；README 升级提示与迁移说明改为「回调地址整体变化」，迁移说明补充用「Export JSON」查看原参数；delta spec「代理配置字段」限定为保存时还没有代理字段的 `Wechat WeCom API` 凭证；格式化 8 个文件；补断言 `Wechat WeCom 节点`、`Wechat WeCom Message Push API`、`Wechat WeCom API` 与 `isNodeOfType` 的 `CUSTOM.` 正例和旧类型反例。`npm run lint` 0 错误 0 警告，`tsc` 通过，`npm test` 为 `Tests: 1840 passed`，`prettier --check nodes credentials test README.md docs` 通过。
- 本地实例：按用户要求改用 `n8n-node dev` 的 Docker 实例（n8n 3.4.2），不再用 2.50.6 外部模式。该实例只有账号与一个空白工作流，没有回归工作流与凭证。已加载类型只有 `CUSTOM.wechatWeCom`、`CUSTOM.wechatWeComTrigger`（GET/POST `wechat-wecom`）、`CUSTOM.wechatWeComTool` 与凭证 `wechatWeComApi`、`wechatWeComMessagePushApi`，没有 `weCom*`（`.tmp/regression/wechat-wecom-rename/check-types.js`）。
- 4.1 回归脚本按映射替换（显示名规则误改的两处类名、凭证实例名 `WeCom Test` 已还原，两个 README 中的历史记录保持原样）。文案检查报告与 main 构建产物逐行一致，`ui-copy.json` 中节点与凭证名称都带 `Wechat` 前缀；副标题求值 WeCom 两项为「消息推送（原群机器人）: 推送群消息」「客户联系: unknownOp」。
- 4.4（部分）：
  - 节点面板：「WeCom」「Wechat WeCom」「企业微信」「wecom」都出现 Wechat WeCom 条目，其 Triggers 分组为「On new Wechat WeCom event」；「微信」「wechat」出现本包三组节点。
  - 新建凭证列表输入「WeCom」只有 `Wechat WeCom API`、`Wechat WeCom Message Push API`。
  - 工作流「Wechat WeCom 改名回归 新节点」（`syKnHGhj5lfjJybS`）保存的节点类型为 `CUSTOM.wechatWeCom`、`CUSTOM.wechatWeComTrigger`，凭证类型为 `wechatWeComApi`、`wechatWeComMessagePushApi`（凭证为假值，`setup.js`）。
  - 旧类型：「Wechat WeCom 改名回归 旧类型」（`LUCEoreqPQwDFq4l`）中两个节点显示为「?」，设置面板只有「Install this node to use it」，不显示参数；「Export JSON」导出的文件保留了两个节点的 `parameters`。
  - 回调：`wecom-reply-mode/run.js` 执行 1（立即返回）、2（被动回复）10 项通过；同一 webhookId 下 `/wechat-wecom` 未签名 POST 返回 403（已注册），`/wecom` 返回 404。
  - 报错：Custom API Call 执行 3 报「Wechat WeCom 节点不能执行 Custom API Call，请改用资源「通用接口」的操作「调用接口」」；Trigger 响应方式为立即返回时，被动回复报「请把 Wechat WeCom Trigger 的「响应方式」设为「被动回复」」（执行 1）；没有上游 Trigger 时的报错由单元测试覆盖，未在实例上单独执行。
  - 文档链接：两个节点的 `primaryDocumentation` 为 `…/blob/main/docs/wecom.md`。
- 4.2 凭证「Wechat WeCom Test」（corpid、corpsecret 取自 `CLAUDE.local.md`，经环境变量传给 `real-request.js`，脚本不含明文）凭证测试返回 `OK Connection successful!`。用户随后在 `CLAUDE.local.md` 补充了消息推送 key，凭证「Wechat WeCom Webhook Test」（`push-credential.js`，key 经环境变量传入）测试返回 `OK Connection successful!`；该测试以空内容调用发送接口，不向群聊发消息。
- 4.3 不适用，原因见任务正文；Docker 实例的工作流只有「My workflow」（空白）、「企业微信被动回复响应方式表达式回归」、「Wechat WeCom 改名回归 新节点」、「Wechat WeCom 改名回归 旧类型」，后者是有意构造的旧类型样本。
- 4.4 补充：用 `Wechat WeCom Test` 经「通用接口 - 调用接口」GET `/cgi-bin/get_api_domain_ip`，执行 4 成功，返回含 `ip_list`、errmsg 为 ok。
- 5.1 `openspec validate rename-wecom-to-wechat-wecom --strict` 通过。
- 5.2 `npm run lint` 0 错误 0 警告；`npx tsc --noEmit` 通过；`npm test` 为 58 个 suite、`Tests: 1840 passed`；`prettier --check nodes credentials test README.md docs` 通过。标识符残留检查只剩 `test/utils/PassiveReply.test.ts:52` 的 `'n8n-nodes-wechat.weComTrigger'`，是有意加入的旧类型反例。
- 5.3 `git diff --cached --stat -M main`（暂存本变更目录之前）为 82 个文件；`utils/`、`nodes/WechatOfficialAccount/`、`nodes/WechatClawBot/`、`openspec/changes/archive/`、`package-lock.json` 无改动；`openspec/specs/` 只有 2.1 的两个文件；`package.json` 暂存区只有 `n8n` 下 4 行，`dev` 脚本改动未暂存。
- 5.4 提交主题 `feat!: 企业微信节点与凭证改名为 Wechat WeCom`；提交前经第二轮独立审查，结论为可以提交，所提规划文档不一致之处已修正。
