# Tasks

## 1. 实测现状与 errcode（design D4）

- [x] 1.1 用 `npm run dev` 启动本地 n8n，分别用错误的 `开发者密码(secret)`、错误的 `开发者ID(appid)` 新建公众号凭证并点击测试，再用错误的 `企业ID(corpid)`、错误的 `应用Secret(corpsecret)` 新建企业微信凭证并点击测试；各选一个节点操作用这些凭证执行一次。
  - 验证：记录四种情况下接口返回的 errcode 与 errmsg，以及凭证测试界面和节点执行各自展示的文字。errcode 与 delta spec 表格一致时继续；不一致时先改 delta spec 的表格与场景，再继续后面的任务。
- [x] 1.2 把 1.1 的操作整理成 `.tmp/regression/` 下的回归脚本，与既有脚本并列并复用其中的登录辅助；脚本与实测用的凭证、工作流都不写入真实的 AppID、corpid 与密钥。
  - 验证：脚本可重复执行，输出四种情况的 errcode、errmsg 与报错文字。

## 2. 提示表与凭证（spec: official-account/credentials、wechat-work/credentials「access_token 获取失败」，design D1–D3）

- [x] 2.1 在 `test/credentials/WechatOfficialAccountCredentials.test.ts` 与 `test/credentials/WechatWorkCredentials.test.ts` 先新增用例：`preAuthentication` 在接口返回已登记的 errcode 时，抛出的信息为 `获取 access_token 失败：errcode=…，errmsg=…；<提示>`，提示中的字段显示名与凭证界面逐字一致；返回未登记的 errcode 时只含 errcode 与 errmsg；公众号 40164 的信息与修改前逐字相同或只在措辞统一后变化（变化时在用例中写明新文案）。
  - 验证：改实现前运行 `npx jest test/credentials`，新增的 40013、40125、企业微信 40013、40001 用例失败，记录输出。
- [x] 2.2 在 `nodes/WechatOfficialAccount/GenericFunctions.ts` 与 `nodes/WechatWork/GenericFunctions.ts` 中各新增换取 access_token 阶段的提示表，紧邻 `ERRCODE_HINTS`；公众号 40164 的文案提为常量，由两张表共用。提示写清检查哪个字段、从哪里获得正确的值，中文与英文、数字之间加半角空格，句末不加句号。
  - 验证：新增用例断言公众号 `ERRCODE_HINTS` 中没有 40013 与 40125 的不限资源条目；现有 `executor.test.ts` 中 40164 的提示断言不修改也通过。
- [x] 2.3 修改两个凭证的 `preAuthentication`：按 errcode 从 2.2 的表中取提示拼入报错，删除公众号凭证里手写的 40164 文案；凭证测试规则中 40164、60020 的 `message` 改为引用同一常量拼成，展示文字与修改前保持同样的含义。
  - 验证：2.1 的用例全部通过；`npx jest test/credentials test/nodes/WechatOfficialAccount/executor.test.ts test/nodes/WechatWork/executor.test.ts` 通过；`grep -rn "IP 白名单" credentials nodes/WechatOfficialAccount/GenericFunctions.ts` 中 40164 的提示文案只定义一处。
- [x] 2.4 新增用例覆盖 spec「业务接口返回相同的 errcode」：公众号 v2 的业务接口返回 errcode 40013 时抛 `NodeApiError`，信息与说明都不含核对 `开发者ID(appid)` 的提示。
  - 验证：`npx jest test/nodes/WechatOfficialAccount` 通过。
- [x] 2.5 `npm run build` 后运行 `node scripts/verify-install.js`，确认凭证文件引用 `nodes/` 下的模块后仍能在禁用 require(esm) 的进程中加载。
  - 验证：安装校验通过，四个凭证与六个节点全部加载成功。不通过或 lint 报错时按 design D3 的备选改为独立模块，重跑 2.1–2.5。

## 3. 文档与约定

- [x] 3.1 更新 `docs/official-account.md`「凭证」中「IP 白名单（40164）」一段，补充 AppID、AppSecret 错误时的报错与提示；在 `docs/wechat-work.md` 的「Wechat Work API」中补充 corpid、corpsecret 错误时的报错与提示。用 `npx prettier --write` 格式化这两个文件。
  - 验证：文中的 errcode、报错格式与 1.1 的实测记录和 2.1 的用例一致；`npx prettier --check docs/official-account.md docs/wechat-work.md` 通过；文件内链接仍然有效。
- [x] 3.2 在 CLAUDE.md「错误处理」中补充：换取 access_token 阶段的提示登记在同一文件的独立提示表中，不放进 `ERRCODE_HINTS`；这类报错的提示并入 `message`，是凭证测试只展示 `message` 导致的例外。用 `npx prettier --write CLAUDE.md` 格式化。
  - 验证：表名与 2.2 的实现一致；`git diff CLAUDE.md` 只涉及「错误处理」一节。

## 4. 本地 n8n 实测

- [x] 4.1 重新 `npm run dev`，重跑 1.2 的回归脚本，并在界面上各做一次凭证测试与节点执行。
  - 验证：四种情况的报错都带对应提示，凭证测试与节点执行展示的文字一致；填回正确的凭证后测试通过、节点执行成功。记录执行 ID 与界面文字。

## 5. 整体验收

- [x] 5.1 `openspec validate improve-token-error-hints --strict` 通过。
- [x] 5.2 `git diff --stat main` 只包含两个凭证文件、两个 `GenericFunctions.ts`（或 D3 备选的独立模块）、`test/` 下对应用例、两个 docs 文件、CLAUDE.md 与本变更目录。
- [x] 5.3 `npm run lint` 为 0 个错误且只有 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 通过，`CallbackParser` 的耗时用例偶发超时时用 `npx jest --runInBand` 复核。

## Workflow follow-up

- 评审通过后归档本变更，把两个 delta 合入对应的主 spec。
- 回归脚本与测试用凭证保留，不删除、不归档。
