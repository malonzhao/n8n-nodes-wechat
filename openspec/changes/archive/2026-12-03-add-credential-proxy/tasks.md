# Tasks

字段与参数名见 design.md 决策 4；注入方式见决策 2；报错方式见决策 5、6。示例地址一律用文档保留网段（如 `203.0.113.10`）与 `example.com`，变更产物与回归记录中不写真实的代理地址、账号与凭证数据。

## 1. 准备与前置核实

- [x] 1.1 确认在从最新 `main` 切出的分支 `feat/credential-proxy` 上工作，带上本变更目录。
  - 验证：`git branch --show-current` 为 `feat/credential-proxy`；`git merge-base HEAD origin/main` 等于 `origin/main` 的最新提交。
- [x] 1.2 编写本地记录型代理脚本 `.tmp/regression/credential-proxy/proxy.js`（只用 Node 内置模块）：监听指定端口，处理 CONNECT 并逐条记录目标主机与端口；同时记录收到的非 CONNECT 请求行；可选开启 Basic 认证，认证失败时返回 407。脚本留作回归，不删除。
  - 验证：启动脚本后 `curl -x http://127.0.0.1:<端口> https://example.com -o /dev/null -w '%{http_code}'` 输出 200，日志出现 `CONNECT example.com:443`；开启认证后不带账号的同一命令失败，日志记录 407。
- [x] 1.3 定位支持代理的最低 n8n 版本：用 `npm pack` 取 `n8n-core` 1.91 至 1.99 的发布包（放在仓库外的临时目录，只读比对），找出第一个用代理 agent 处理 `proxy` 选项的版本，再查对应 `n8n` 主包依赖的 `n8n-core` 版本，换算成 n8n 的版本号。
  - 验证：`.tmp/regression/credential-proxy/README.md` 记录每个比对版本的结论、分界的 `n8n-core` 版本与换算出的 n8n 最低版本。结论只作背景，文档按 design.md 决策 8 写 n8n 2.0 及以上。

## 2. 共用代理模块（spec:「代理配置字段」「代理地址校验」）

- [x] 2.1 新增 `utils/CredentialProxy.ts`：导出代理字段定义（四个字段，显隐由 `proxyEnabled` 控制，说明文字可由调用方传入平台相关的部分）、代理选项构造（开关关闭返回 `undefined`，打开时校验并返回 `proxy` 选项）、代理失败提示常量、「是否启用代理」的判断，以及换取 access_token 失败时的错误转换（design.md 决策 6）。新增 `test/utils/CredentialProxy.test.ts`，覆盖：
  - 字段定义：四个字段的 `name`、类型、默认值、`displayOptions`，`代理地址` 必填，`代理密码` 为密码框，`启用代理` 的 `hint` 写明关闭并保存后不保留；
  - 开关关闭或缺失时返回 `undefined`，即使另外三个字段有值；
  - `http://203.0.113.10:3128` 得到主机、端口与 `protocol` 为 `http`；`https://proxy.example.com` 得到端口 443 且 `protocol` 为 `https`；`http://` 省略端口得到 80；
  - 首尾空白与末尾单独的 `/` 被忽略；
  - 有 `代理用户名` 时带 `auth`，用户名为空时不带；
  - 地址为空、`socks5://`、无法解析、带用户名密码、带路径、带查询参数、带片段时各自抛错，错误信息含界面显示名与改法；
  - 换取 access_token 的错误转换：`code` 或 `message` 中含 ECONNREFUSED、ETIMEDOUT、ENOTFOUND、getaddrinfo 等网络错误码时，`message` 为「获取 access_token 失败：经代理服务器 <主机>:<端口> 请求失败（<中文原因>）；<提示>」且不含任何会被 n8n 改写的错误码，原始信息放进 `description`；`ENETUNREACH`、`EPROTO`、`EPIPE` 有中文原因，`ECONNABORTED` 且 `message` 含 timeout 时原因为请求超时，`message` 中的错误码按整词识别；代理主机名含会被改写的错误码字样（如 `remoteaccess.example.com`）时省略主机与端口，其他错误原文中的该主机名替换为 `<代理主机>` 后保留原文，替换后仍含改写字样时为网络错误，代理主机名中的词不被当成错误码，转换后再经 `new NodeApiError(node, error)` 包装 `message` 不变；`Request failed with status code 407` 等其他错误保留原文；转换后的错误再经 `new NodeApiError(node, error)` 包装，`message` 不变、`description` 为原始信息；未启用代理时原样返回。
  - 验证：`npx jest test/utils/CredentialProxy.test.ts` 全部通过；`npx tsc --noEmit` 通过。
- [x] 2.2 在项目 `CLAUDE.md` 的结构清单中登记 `utils/CredentialProxy.ts` 及其职责。
  - 验证：`git diff CLAUDE.md` 只新增这一行。

## 3. 凭证接入与来源 IP 提示（spec:「请求经代理发出」「代理请求失败」中换取 access_token 的部分，以及各 MODIFIED 需求）

- [x] 3.1 `credentials/WeComApi.credentials.ts`：在现有可见字段之后加入代理字段；`authenticate` 改为函数形式，返回写入 `qs.access_token` 的新请求选项，开关打开时带上 `proxy`；`preAuthentication` 的 gettoken 请求带上同一代理选项，开关打开且请求抛错时改抛 `获取 access_token 失败：<原始错误信息>；<代理提示>`。更新 `test/credentials/WeComCredentials.test.ts`：
  - 表单展示 corpid、corpsecret、agentid 与默认关闭的 `启用代理`，另外三个代理字段受开关控制；
  - `authenticate` 未启用代理时只写入 `qs.access_token`，保留原有 `qs`，不修改传入对象，结果中没有 `proxy` 键；启用时带 `proxy`；`代理地址` 非法时抛错；
  - `preAuthentication` 未启用代理时发出的请求选项与改动前一致（没有 `proxy` 键）；启用时 gettoken 请求带 `proxy`；
  - 启用代理且请求抛出网络错误时，错误信息以「获取 access_token 失败」开头，含代理地址、中文原因与代理提示，不含错误码原文，经 `new NodeApiError(node, error)` 包装后 `message` 不变；407 等其他错误含原始错误信息；未启用时原样抛出；gettoken 返回 errcode 不为 0 时不带代理提示。
  - 验证：`npx jest test/credentials/WeComCredentials.test.ts` 全部通过，`WeCom Message Push API` 的用例不改且通过。
- [x] 3.2 `credentials/WechatOfficialAccountApi.credentials.ts`：做与 3.1 相同的改动，换取 access_token 的请求为 stable_token。更新 `test/credentials/WechatOfficialAccountCredentials.test.ts`，覆盖项与 3.1 对应，并保留「不带 force_refresh、qs 中没有 secret」的既有断言。
  - 验证：`npx jest test/credentials/WechatOfficialAccountCredentials.test.ts` 全部通过。
- [x] 3.3 更新来源 IP 提示：`nodes/WeCom/GenericFunctions.ts` 的 `TRUSTED_IP_HINT` 与 `nodes/WechatOfficialAccount/GenericFunctions.ts` 的 `IP_WHITELIST_HINT` 改为同时说明未启用代理与启用代理时应登记的出口 IP；同步更新引用这两条文案的测试断言。
  - 验证：`npm test` 全部通过；`git grep -n 'n8n 服务器的出口 IP' -- nodes credentials` 的每一处都同时出现了代理服务器的出口 IP。
- [x] 3.4 更新文档（内容见 design.md 决策 9）：`docs/wecom.md` 的「WeCom API」与 `docs/official-account.md` 的「凭证」各加代理小节，写明四个字段的填法、支持的协议、白名单应登记的 IP、关闭并保存后不保留、素材上传下载占用代理流量、需要 n8n 2.0 及以上、环境变量代理、SSRF 保护与凭证「Allowed HTTP Request Domains」的影响；两份文档中 60020、40164 的既有说明同步改为区分是否启用代理。`README.md` 的「凭证」中两个凭证各加一条并链接到文档，一级章节不增减。
  - 验证：`npx prettier --check README.md docs` 通过；README 与 `docs/` 中新增的相对链接与锚点都能在目标文件中找到对应标题；两个代理小节写明需要 n8n 2.0 及以上，不出现 n8n 1.x 的版本号。

## 4. 业务请求的代理失败提示（spec:「代理请求失败」中业务请求的部分）

- [x] 4.1 `utils/WechatExecutor.ts`：按 design.md 决策 6 的业务请求部分实现，在带 token 的凭证分支里，开关打开时先校验 `代理地址`，不通过时抛带 `itemIndex` 的 `NodeOperationError`；`createHttpClient`、业务请求、token 重放抛错，凭证启用了代理，且错误信息不以「获取 access_token 失败」开头时，改抛新建的 `NodeApiError`：`message` 不变，`description` 附带代理提示，带 `itemIndex`。判断不依赖 `instanceof`。不改已有方法的签名，不改公众号 v1 的代码。更新 `test/utils/WechatExecutor.test.ts`：
  - 启用代理且请求抛出网络错误：抛 `NodeApiError`，`message` 不变，`description` 含代理提示，带 `itemIndex`，原错误的 `messages` 保留在新错误中；原错误已是 `NodeApiError` 并带 `description` 时，原说明保留、代理提示附在其后；
  - 启用代理且 `createHttpClient` 换取 access_token 时抛出网络错误（错误信息不以「获取 access_token 失败」开头）同样附带提示；
  - `代理地址` 非法时抛 `NodeOperationError`，错误信息与凭证校验一致，没有发出请求；
  - `continueOnFail` 下该 item 输出 `{ error, description }` 并带 `pairedItem`，后续 item 继续执行；
  - 未启用代理时抛出的错误与改动前一致；
  - 接口返回 errcode 不为 0 时没有代理提示；
  - 以「获取 access_token 失败」开头的错误（errcode 与已带提示两种）不附加提示；构造请求选项时抛出的错误（如二进制字段缺失）不附加提示。
  - 验证：`npx jest test/utils/WechatExecutor.test.ts` 全部通过；`git diff --stat -- test/nodes/WechatOfficialAccount` 中 v1 的测试文件没有变更且 `npm test` 通过；ClawBot 的既有用例不改且通过。
- [x] 4.2 在 3.4 新增的两个代理小节中补充排查条目：代理不可达、代理认证失败时的报错样式与处理方法（业务请求的报错按 5.3 实测记录的 n8n 原文写），并说明公众号 v1 节点的业务请求报错不带代理提示。
  - 验证：`npx prettier --check docs` 通过；条目中的报错文字与 3.1、4.1 实现的文案逐字一致。

## 5. 整体验收与本地实测

- [x] 5.1 运行项目验收命令。本变更不改 `dependencies`、`peerDependencies`，不新增第三方运行时 import，不需要安装校验。
  - 验证：`npm run lint` 为 0 个错误、0 个警告；`npx tsc --noEmit` 通过；`npm test` 全部通过；`git diff main -- eslint.config.mjs package.json package-lock.json` 无输出。
- [x] 5.2 按项目 `CLAUDE.md`「验收」的方式启动本地 n8n 并运行 `npm run dev`，启动 1.2 的代理脚本；新建回归工作流「凭证代理回归」，包含 WeCom「通用接口 - 调用接口」、WeCom 素材上传与下载、公众号 v2 的一个只读操作、公众号 v2 的素材上传与下载、公众号 v1 节点各一个。工作流留作回归，不删除不归档。
  - 验证：工作流在编辑器中打开时没有无法识别的节点；`.tmp/regression/credential-proxy/README.md` 记录工作流名称与各节点用途。
- [x] 5.3 按 specs 的场景实测，每项把实际结果、执行 ID 或截图、代理日志片段记入 README：
  - 表单：新建两种凭证时 `启用代理` 默认关闭且不显示代理字段；打开后显示三个字段，`代理密码` 为密码框；`代理地址` 留空时无法保存；
  - 关闭开关并保存后再次打开，三个字段为空（确认 `hint` 所述属实）；
  - 现有的两个凭证不做任何修改直接点击测试并执行工作流，结果与改动前一致，代理日志没有新记录；
  - 启用代理（代理不要求认证）：两个凭证点击测试，代理日志分别出现 `CONNECT qyapi.weixin.qq.com:443` 与 `CONNECT api.weixin.qq.com:443`，日志中没有任何明文请求行；
  - 执行回归工作流：五类节点的请求都在代理日志中出现，素材上传下载的输出与未启用代理时一致，v1 的输出结构不变；
  - 代理要求认证：账号正确时成功；`代理密码` 错误时凭证测试与节点执行失败并带代理提示，记录 407 在 n8n 中的原始报错文字；
  - 停掉代理：新建一个尚无 access_token 的凭证点击测试，错误以「获取 access_token 失败」开头并带代理提示；已有缓存 token 的凭证执行 v2 与企业微信节点，错误说明带代理提示；同一时刻关闭开关后请求恢复成功，证明启用时没有回退为直连；
  - `代理地址` 分别填 `socks5://…`、带用户名密码、带路径：凭证测试与节点执行给出同样的错误，代理日志没有新记录；
  - 以环境变量把实例代理指向第二个本地代理端口重启本地 n8n 一次：启用代理的凭证只出现在凭证指定的代理日志中，关闭开关的凭证出现在环境变量代理的日志中；验证后去掉环境变量重启。
  - 验证：以上每项都有记录且与 specs 一致；任何一项不符即回到对应任务组修正，或按 design.md 的 Risks 先改 spec 再改代码。
- [x] 5.4 核对来源 IP 报错：在能触发 60020 或 40164 的条件下（例如出口 IP 暂未登记），核对提示文案，并记录 errmsg 中是否带有平台看到的来源 IP；确认带有时在文档的代理小节写明可据此核对出口 IP。无法触发时，以单元测试为准并在 README 中记为未实测。
  - 验证：README 中有这一项的结论（已实测及 errmsg 样例的脱敏写法，或未实测的原因）；文档中的相关表述与结论一致。
- [x] 5.5 固定 IP 远端代理的端到端验证：用户提供可用的固定 IP 代理时，把该代理的出口 IP 登记到白名单，移除本机出口 IP，确认两个凭证测试通过、回归工作流执行成功。用户未提供时记为未实测。
  - 验证：README 中有这一项的结论；记录中不出现代理的真实地址与账号。

## Workflow follow-up

- 高风险改动（涉及鉴权），实施按 `implementer` 完成后再由新上下文的 `reviewer` 对照任务审 diff。
- 提交信息与分支前缀一致（`feat:`），正文写明背景、改动范围、验证步骤与本变更目录；推送与创建 PR 前先取得确认。
- 合并后归档本变更，并核对归档后的 `wecom/credentials`、`official-account/credentials` 主 spec。
