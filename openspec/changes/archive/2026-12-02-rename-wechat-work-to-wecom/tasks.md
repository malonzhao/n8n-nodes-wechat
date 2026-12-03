# Tasks

名称映射见 design.md 决策 1；旧名不保留，见决策 3。

## 1. 准备与基线

- [x] 1.1 从最新的 `main` 切出分支 `refactor/rename-wechat-work-to-wecom`，带上本变更目录。
  - 验证：`git status --short` 只有 `openspec/changes/rename-wechat-work-to-wecom/`；`git merge-base HEAD origin/main` 等于 `origin/main` 的最新提交。
- [x] 1.2 改名前记录基线：`npm test` 的用例总数；`npm run build` 后用 `.tmp/regression/structure.js` 输出结构到 `.tmp/regression/struct-base.json`。
  - 验证：`struct-base.json` 含 `WW`、`WWTrigger`、`credWW`、`credPush` 四个键且非空；记下 `npm test` 输出的 `Tests: N passed`。

## 2. 源码、测试与文档改名（spec: wechat-work/credentials「节点与凭证的英文名称」、wechat-work/callback「回调地址路径」及各能力的 MODIFIED 需求）

- [x] 2.1 先改 spec：把 `openspec/specs/wechat-work/callback/spec.md` 与 `openspec/specs/wechat-work/generic-api/spec.md` 的 Purpose 段落中的 `Wechat Work` 改为 `WeCom`（delta 无法修改 Purpose）。
  - 验证：两个文件 `## Purpose` 到 `## Requirements` 之间不再出现 `Wechat Work`；`## Requirements` 之后的内容不动（`git diff --stat` 每个文件只有 1 行变更）。
- [x] 2.2 用 `git mv` 移动目录与文件：`nodes/WechatWork/` → `nodes/WeCom/`，其中 `WechatWork.node.ts`、`WechatWork.node.json`、`WechatWork.type.ts`、`WechatWork.svg`、`WechatWorkTrigger.node.ts`、`WechatWorkTrigger.node.json` 改为 `WeCom*`；`credentials/WechatWork.svg`、`WechatWorkApi.credentials.ts`、`WechatWorkMessagePushApi.credentials.ts` 改为 `WeCom*`；`test/nodes/WechatWork/` → `test/nodes/WeCom/`（其中 `WechatWork.node.test.ts` → `WeCom.node.test.ts`）；`test/credentials/WechatWorkCredentials.test.ts` → `WeComCredentials.test.ts`；`test/helpers/wecomCrypto.ts` → `weComCrypto.ts`；`docs/wechat-work.md` → `docs/wecom.md`。
  - 验证：`git ls-files | grep -v '^openspec/' | grep -iE 'wechat-?work'` 与 `git ls-files | grep 'wecomCrypto'` 都无输出（后者区分大小写，新名 `weComCrypto` 不算残留）；`git status --short` 中这些文件显示为重命名（`R`）。
- [x] 2.3 替换 `nodes/WeCom/` 与 `credentials/` 的内容：类名、`displayName`、`defaults.name`、节点 `name`（`weCom`、`weComTrigger`）、凭证 `name`（`weComApi`、`weComMessagePushApi`）、节点的 `credentials[].name` 与 `RESOURCE_CREDENTIALS`、`icon`（`file:WeCom.svg`）、Trigger 的两处 webhook `path`（`wecom`）、函数与类型名（`executeWeCom`、`weComRequest`、`IWeCom`）、import 路径，以及错误信息、操作说明、hint 与一句话注释中引用的节点名、凭证名。两个 `.node.json`：`node` 改为 `n8n-nodes-wechat.weCom`、`n8n-nodes-wechat.weComTrigger`，文档链接改为 `docs/wecom.md`，`alias` 末尾加入 `wechat`。不新增 lint 豁免。
  - 验证：`git grep -nIiE 'wechat[ -]?work' -- nodes credentials` 无输出；两个 `.node.json` 的 `alias` 为 `微信`、`企业微信`、`wecom`、`weixin`、`wechat`；`npm run lint` 为 0 个错误，只有 `icon-prefer-themed-variants` 警告。
- [x] 2.4 更新 `package.json`：`n8n.nodes` 改为 `dist/nodes/WeCom/WeCom.node.js`、`dist/nodes/WeCom/WeComTrigger.node.js`，`n8n.credentials` 改为 `dist/credentials/WeComApi.credentials.js`、`dist/credentials/WeComMessagePushApi.credentials.js`；`keywords` 删除 `wechat-work`，`description` 中的 `WeCom (WeChat Work)` 改为 `WeCom`；依赖与版本号不动。
  - 验证：`n8n.nodes`、`n8n.credentials` 中每一项把 `dist/` 去掉、`.js` 换成 `.ts` 后的源文件都存在；`git diff package.json` 只有 `n8n` 下的 4 行、`description` 1 行与删除的 1 行 keyword；`keywords` 中 `wecom` 只出现一次。`package.json` 保持 npm 写出的 2 空格缩进，不跑 prettier：项目 prettier 配置用 tab，main 上的该文件本就不符合，重排会使 diff 变成全文件。
- [x] 2.5 替换 `test/` 的内容并补用例。除已移动的文件外，还要改 `test/helpers/fakeExecuteFunctions.ts`、`fakeWebhookFunctions.ts`、`test/utils/` 下 4 个文件（`CallbackWebhook`、`HttpRequest`、`PassiveReply`、`WechatCrypto`）、`test/nodes/WechatOfficialAccount/` 下 4 个文件（`isolation`、`response`、`trigger`、`v1`）、`test/nodes/nodeCodex.test.ts`、`test/scripts/verify-install.test.ts`、`test/smoke.test.ts`；`describe`、`it` 的中文标题里的旧名同步更新，`WECOM_TOKEN`、`WECOM_AES_KEY` 不动。补充断言：
  - 两个节点的 `displayName`、`defaults.name`、`name`，以及 `credentials[].name` 为 `weComApi`、`weComMessagePushApi`；
  - 两个凭证的 `displayName`（`WeCom API`、`WeCom Message Push API`）与 `name`；
  - Trigger 的 GET、POST 两个 webhook 的 `path` 都是 `wecom`；
  - `nodeCodex` 的别名为 `微信`、`企业微信`、`wecom`、`weixin`、`wechat`，文档文件为 `wecom.md`；
  - `package.json` 的 `n8n.nodes`、`n8n.credentials` 与预期清单完全一致，清单只写新路径；测试中不写含旧名字符串的反向断言。
  - 验证：`npx tsc --noEmit` 通过；`npm test` 全部通过，用例数不少于 1.2 记录的基线加上新增用例数；`git grep -nE 'wecom(Crypto|Encrypt|Sign|Decrypt|AesKey)' -- test` 与 `git grep -nIiE 'wechat[ -]?work' -- test` 都无输出。
- [x] 2.6 更新文档：`docs/wecom.md` 中的节点名、凭证名、标题（`### WeCom API`、`### WeCom Message Push API`、`## WeCom Trigger`）、目录锚点（`#wecom-trigger`）与「路径以 `wecom` 结尾」；`README.md` 的节点表、`### WeCom` 小节、凭证说明、使用要点与三处 `docs/wecom.md` 链接，第一段英文介绍的 `WeCom (WeChat Work)` 改为 `WeCom`；`docs/official-account.md` 中对 `WeCom Trigger` 的一处引用。一级章节不增减。
  - 验证：`npx prettier --check README.md docs` 通过；`git grep -nIiE 'wechat[ -]?work' -- README.md docs` 无输出；README 与 `docs/` 中指向 `wecom.md` 的每个相对链接与锚点（`#凭证`、`#wecom-trigger` 等）都能在目标文件中找到对应标题。
- [x] 2.7 更新项目 `CLAUDE.md` 中的 5 处名称：lint 豁免清单的 `WeComMessagePushApi`、结构清单的 `WeCom`、执行器 `executeWeCom`、凭证范例 `WeComApi`、测试范例 `test/helpers/weComCrypto.ts`。「兼容与依赖」的规则文字不改。
  - 验证：`git grep -nIiE 'wechat[ -]?work' -- CLAUDE.md` 与 `git grep -n 'wecomCrypto' -- CLAUDE.md` 都无输出；`git diff CLAUDE.md` 只有这 5 行。

## 3. 残留与结构核对

- [x] 3.1 残留检查：运行 `git grep -nIiE 'wechat[ -]?work' -- . ':!openspec' ':!package-lock.json'`。
  - 验证：无输出；把命令与结果记入实施记录。
- [x] 3.2 结构不变性：删除 `dist/` 后 `npm run build`，把 `.tmp/regression/structure.js` 中的加载路径与类名改为新名（输出键名 `WW`、`WWTrigger`、`credWW`、`credPush` 不变），输出 `.tmp/regression/struct-head.json` 并与 1.2 的 `struct-base.json` 做 `diff`。
  - 验证：差异只有节点 `name`、凭证 `name`、节点 `credentials[].name`、`defaults.name`、`icon`、webhook `path` 与凭证测试 `message` 这类未剥离文本中的名称；参数 `name`、类型、默认值、选项 `value`、`displayOptions`、routing 没有差异。
- [x] 3.3 安装校验：`node scripts/verify-install.js`。
  - 验证：通过；`ls dist/nodes dist/credentials` 中有 `WeCom*`，没有 `WechatWork*`。

## 4. 本地 n8n 迁移与实测

- [x] 4.1 把 `.tmp/regression/` 下回归脚本与 README 中的旧名按映射替换（`structure.js` 已在 3.2 处理；`ui-copy.json` 是导出产物，重新导出而不是手改；`evidence-*` 目录是历史取证，不动）。
  - 验证：按 `.tmp/regression/README.md` 运行文案检查与副标题求值，两者通过；重新导出的 `ui-copy.json` 中不出现 `Wechat Work`。
- [x] 4.2 按 `CLAUDE.md`「验收」的方式启动本地 n8n 并运行 `npm run dev`；节点与凭证的类型名变了，热重载后仍能看到旧节点或旧凭证类型时重启 n8n。新建 `WeCom API` 与 `WeCom Message Push API` 凭证，字段值与旧凭证相同。corpsecret 与消息推送 key 无法从旧凭证读回，需要用户填写或提供。
  - 验证：两个凭证点击测试都提示可用；新建凭证列表中输入「WeCom」只出现这两个凭证，没有以 Wechat Work 开头的凭证。
- [x] 4.3 就地迁移引用企业微信节点或凭证的 8 个回归工作流「企业微信被动回复回归」「企业微信被动回复响应方式表达式回归」「界面文案回归」「节点搜索与文档链接回归」「企业微信临时素材扩展名补全回归」「企业微信素材上传报错回归」「参数值为 null 回归」「换取 access_token 报错回归」：节点 `type` 与凭证引用换成新类型，节点标签与引用它的表达式中的 `Wechat Work` 改为 `WeCom`；保留工作流 ID 与 Trigger 的 `webhookId`，不删除重建，不改变激活状态。
  - 验证：8 个工作流在编辑器中打开时没有无法识别的节点；两个已发布工作流的生产 Webhook URL 与迁移前相比只有末段由 `wechat-work` 变为 `wecom`；列出各工作流的名称与 Webhook URL。
- [x] 4.4 按 specs 的场景实测并记录结果：
  - 节点面板分别输入「WeCom」「企业微信」「wecom」，都出现 WeCom 与 WeCom Trigger；输入「微信」或「wechat」出现全部六个节点（node-discovery「搜索别名」）；
  - 新建 WeCom 与 WeCom Trigger 节点，选好凭证后导出工作流，节点类型为 `n8n-nodes-wechat.weCom`、`n8n-nodes-wechat.weComTrigger`，凭证类型为 `weComApi`、`weComMessagePushApi`（wechat-work/credentials「节点与凭证的英文名称」）；
  - 导入一个节点类型为 `n8n-nodes-wechat.wechatWork` 的工作流，节点显示为无法识别（同上「旧类型名不再可用」）；
  - 用 `.tmp/regression/wecom-reply-mode/run.js` 向新地址发送加密回调，HTTP 200 且响应体解密后是被动回复内容；向末段为 `wechat-work` 的旧地址发送同一请求，返回 404（wechat-work/callback「回调地址路径」）；
  - 用 `WeCom API` 凭证通过「通用接口 - 调用接口」发起一次真实请求并成功返回，确认改名后的凭证仍能注入 access_token；
  - 在 WeCom 节点选中「Custom API Call」执行，报错文字为「WeCom 节点不能执行 Custom API Call…」；被动回复在没有上游 Trigger 时的报错提到 WeCom Trigger（wechat-work/generic-api、wechat-work/callback）；
  - 节点设置面板的文档链接地址为 `…/blob/main/docs/wecom.md`（合并到 `main` 之前该地址尚不可访问，只核对地址）。
  - 验证：以上每项记录实际结果与执行 ID 或截图；任何一项不符即回到第 2 组修正。

## 5. 整体验收

- [x] 5.1 `openspec validate rename-wechat-work-to-wecom --strict` 通过。
- [x] 5.2 `npm run lint` 为 0 个错误且只有 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 通过，`CallbackParser` 的耗时用例偶发超时时用 `npx jest --runInBand` 复核。
- [x] 5.3 核对改动范围：`git diff --stat -M main` 中没有 `utils/`、`nodes/WechatOfficialAccount/`、`nodes/WechatClawBot/`、`openspec/changes/archive/`、`package-lock.json` 的改动；`openspec/specs/` 只有 2.1 的两个文件。
  - 验证：把 `git diff --stat -M main | tail -1` 的汇总与重命名文件数记入实施记录。
- [x] 5.4 提交：主题用 `refactor!: 企业微信英文名称统一为 WeCom`，正文写明背景、范围、验证步骤，并说明更改节点 `name`、凭证 `name`、webhook path 是在企业微信没有存量用户的前提下经确认的一次性例外。
  - 验证：`git log -1` 的提交信息包含上述说明；`git status --short` 干净。

## Workflow follow-up

- 评审通过后归档本变更，delta 合入 `openspec/specs/wechat-work/*`、`openspec/specs/node-discovery/`、`openspec/specs/ui-copy/`。
- 归档后在同一分支执行 `git mv openspec/specs/wechat-work openspec/specs/wecom`，并把 6 个文件首行标题 `# wechat-work/<能力> Specification` 改为 `# wecom/<能力> Specification`。核对：`openspec list --specs` 列出 `wecom/*` 共 6 个能力、没有 `wechat-work/*`；`git grep -nIiE 'wechat[ -]?work' -- openspec/specs` 只剩 `ui-copy`「全项目术语统一」的禁用写法条目与场景、`wecom/credentials`「节点与凭证的英文名称」、`wecom/callback`「回调地址路径」。
- `openspec/changes/archive/` 下的历史变更保持原样。
- 需要用户操作：在企业微信管理后台把测试应用「接收消息」的 URL 末段由 `wechat-work` 改为 `wecom` 并重新保存验证；本地 n8n 中旧类型的四个凭证是否删除由用户决定。
- 回归脚本与回归工作流保留，不删除、不归档、不停用。
- `git push` 与创建 PR 需先获得确认；版本号在发布时另行调整。

## 实施记录

- 1.2 基线：`npm test` 为 57 个 suite、`Tests: 1702 passed`。
- 2.2–2.7 完成后 `npm test` 为 `Tests: 1707 passed`（新增 5 个用例）；独立审查未发现问题。验证命令的两处修正已写入对应任务：`grep -i` 会把新名 `weComCrypto` 当成残留，改为对 `wecomCrypto` 区分大小写匹配；`package.json` 在 main 上本就不符合项目 prettier 配置，不重排。
- 3.1 `git grep -nIiE 'wechat[ -]?work' -- . ':!openspec' ':!package-lock.json'` 无输出。
- 3.2 结构比对的差异只有节点 `name`、`icon`、`defaults.name`、节点 `credentials[].name`、webhook `path` 与凭证 `name`，参数、选项、`displayOptions`、routing 无差异。
- 3.3 `node scripts/verify-install.js` 退出码 0，10 个文件加载通过，元数据校验 6 个节点；`dist/` 中只有 `WeCom*`。
- 4.1 文案检查报告与 main 的构建产物逐行一致，`ui-copy.json` 不含 `Wechat Work`；副标题求值中 WeCom 两项为「消息推送（原群机器人）: 推送群消息」与回退的「客户联系: unknownOp」。
- 4.2 新凭证用 n8n CLI 的 `export:credentials` 导出旧凭证（`data` 为密文），改 `type` 与名称后以 `import:credentials` 导入，不经过明文、不需要用户重填；共复制 4 个（含「换取 access_token 报错回归」的两个错误凭证），旧凭证保留。两个新凭证的测试都返回 `Connection successful!`；新建凭证列表输入「WeCom」只有 `WeCom API`、`WeCom Message Push API`。
- 4.3 实际引用旧类型的回归工作流为 8 个（任务原写 3 个，已更正），另有一个无名的空白工作流引用旧 Trigger 类型，不属于回归资产，未迁移。迁移后 8 个工作流的节点类型都已被 n8n 加载，发布状态不变；两个已发布工作流的回调路径由 `/webhook/<webhookId>/wechat-work` 变为 `/webhook/<webhookId>/wecom`，webhookId 不变，新路径对未签名请求返回 403（已注册），旧路径返回 404。
- 4.4 本地开发模式下节点类型前缀为 `CUSTOM.`，以 npm 包安装时为 `n8n-nodes-wechat.`，类型名部分一致：
  - 节点面板：「WeCom」「企业微信」「wecom」都出现 WeCom 条目，其 Triggers 分组为 WeCom Trigger；「微信」「wechat」出现本包三组共六个节点；「Wechat Work」无结果。
  - 导出的节点类型为 `CUSTOM.weCom`，凭证类型为 `weComApi`、`weComMessagePushApi`；已加载的类型中没有 `wechatWork*`，只多出 n8n 为 `usableAsTool` 自动生成的 `weComTool`。
  - 旧类型：打开含旧 Trigger 类型的已有工作流，节点显示为无法识别的「?」；未另行导入新工作流。
  - 回调：`wecom-reply-mode/run.js` 执行 435（立即返回）、436（被动回复），10 项通过，应答签名有效、解密后为被动回复内容；旧路径对同一 webhookId 返回 404（路由不存在，与请求是否签名无关）。
  - 真实请求：`WeCom API` 凭证经「通用接口 - 调用接口」请求成功，errcode 为 0（执行 434）；`token-errors/run.js` 执行 437，16 项通过。
  - 报错：三种 Custom API Call 报错与无上游 Trigger 的被动回复报错文字符合 spec（执行 434，接口实测共 23 项通过）。
  - 文档链接为 `…/blob/main/docs/wecom.md`；Trigger 的测试与生产 Webhook URL 都以 `/wecom` 结尾。
- 5.1 `openspec validate rename-wechat-work-to-wecom --strict` 通过。
- 5.2 `npm run lint` 0 个错误、10 个 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 为 `Tests: 1707 passed`。回归目录生成的 `.tmp/regression/build/*.d.ts` 会被 lint 扫到，用完即删。
- 5.3 `git diff --stat -M main | tail -1`（不含本变更目录）：`70 files changed, 428 insertions(+), 398 deletions(-)`，其中重命名 51 个；`utils/`、`nodes/WechatOfficialAccount/`、`nodes/WechatClawBot/`、`openspec/changes/archive/`、`package-lock.json` 无改动，`openspec/specs/` 只有 2.1 的两个文件。
