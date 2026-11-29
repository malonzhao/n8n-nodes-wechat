# n8n-nodes-wechat 开发规范

n8n 社区节点包，包含微信公众号（`WechatOfficialAccount` + Trigger）与企业微信（`WechatWork` + Trigger）两组节点。

- 本项目面向中文用户，**不申请 n8n 官方认证**。UI 文案、README、错误信息都用中文；官方 UX 规则按 §7 的中文等价规则执行。与认证要求的差异集中记在 §11，属于有意保留，不要顺手"修正"。
- 规范依据 [n8n · Create nodes](https://docs.n8n.io/connect/create-nodes/overview)。在文档页面 URL 后加 `.md` 可以拿到原文，索引见 `https://docs.n8n.io/llms.txt`。
- 本地使用的 `n8n-workflow` 是 1.120.x（peer `^1.105.0`）。文档里标注为 n8n 3.x 才有的能力不可用，例如错误的 `failure` 声明。使用文档中的新 API 前，先到 `node_modules/n8n-workflow` 的类型声明里确认它存在。

## 1. 命令与验收

构建、开发、lint 和发布使用官方 CLI `n8n-node`（devDependency `@n8n/node-cli`），统一通过 npm scripts 调用。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | `n8n-node build`：清空 `dist`、编译、拷贝 png/svg |
| `npm run build:watch` | `tsc --watch` 持续编译，不启动 n8n |
| `npm run dev` | `n8n-node dev`：编译并监听源码，把本包软链到 `~/.n8n-node-cli/.n8n/custom`，用 `npx n8n@latest` 在 `http://localhost:5678` 启动 n8n 并热重载（首次运行要下载 n8n） |
| `npm run lint` / `npm run lint:fix` | `n8n-node lint [--fix]`，按 `eslint.config.mjs` 检查全部 TS 文件与 `package.json`（不含 `test/`） |
| `npm run release` | `n8n-node release`：仅供 GitHub Actions 调用（lint、build、带 provenance 的 `npm publish`），本地不要运行 |
| `npm test` | jest 单元测试 |
| `npm run format` | 用 prettier 格式化 `nodes` 和 `credentials` |

- `package.json` 按官方模板（`n8n-node new` 生成的结构）组织，只在以下几处有意偏离，调整时保持这些偏离：
  - `n8n.strict` 为 `false`。
  - 多出 `test`、`format` 两个脚本，以及 jest 系列等 devDependencies。
  - 不含 `release-it`，`release` 只在 CI 中调用。
  - peerDependencies 多一个 `form-data`，它是运行时引用的。
  - 保留 `engines` 和 `dependencies`。
  - 与模板重合的 devDependencies 沿用模板的版本写法：`@n8n/node-cli: "*"`，`eslint`、`prettier`、`typescript` 锁定具体版本。
- peerDependencies 写的是 `n8n-workflow: "*"`，编译用的版本由 `package-lock.json` 锁定（当前是 1.120.x）。不要删除锁文件后重新生成，否则可能装上不兼容的大版本。
- 每次交付代码改动前，以下三项必须全部通过：`npm run lint`（0 个错误）、`npx tsc --noEmit`、`npm test`。
- 以下改动还要在本地 n8n 里用 `npm run dev` 实测：description（参数、显示条件、文案）、webhook 响应、凭证与 token 刷新、二进制上传下载。改了 description 要重启 `npm run dev` 才会生效。
- 发布只由 GitHub Actions 执行，流程见 §9。`prepublishOnly` 是 `n8n-node prerelease`，未设置 `RELEASE_MODE` 时拦截 `npm publish`。

### lint 配置与豁免

- `eslint.config.mjs` 基于 `@n8n/node-cli/eslint` 的 `configWithoutCloudSupport`。`package.json` 里设了 `n8n.strict: false`，因为 strict 模式要求该文件与官方默认配置逐字一致。
- 配置级只关闭以下 3 条规则，不得再增加：
  - `@n8n/community-nodes/no-runtime-dependencies` 与 `valid-peer-dependencies`：保留 `mime`、`xml-js` 运行时依赖，以及 peerDependencies 中的 `form-data`（见 §11）。
  - `@n8n/community-nodes/webhook-lifecycle-complete`（只针对 `*Trigger.node.ts`）：微信回调地址只能在后台手动填写，没有可供注册的接口。
- 逐行豁免（`// eslint-disable-next-line <rule>`，只写指令，不加说明文字）只允许用于以下场景：
  - `n8n-nodes-base/*-type-unsorted-items`：中文选项按业务顺序排列。
  - `n8n-nodes-base/node-param-default-wrong-for-limit`：默认值受接口取值约束。
  - `@n8n/community-nodes/credential-unnecessary-password`：只用于 `WechatWorkMessagePushApi` 的 `key`，消息推送 key 本身就是密钥。
  - `@n8n/community-nodes/missing-paired-item`：只用于公众号节点的遗留实现（见 §9）。
- 确需新增其他豁免时，同步更新本清单，并在提交信息里说明理由。
- 允许保留的警告只有 `@n8n/community-nodes/icon-prefer-themed-variants`（见 §11）。

## 2. 目录与文件

```
credentials/<Name>Api.credentials.ts     凭证类，同目录放凭证图标 svg
nodes/<NodeName>/
  <NodeName>.node.ts                     主节点：description 加 execute 分发
  <NodeName>Trigger.node.ts              触发器
  <NodeName>.type.ts                     Resource / Operation 类型，以及资源到操作的 NodeMap
  GenericFunctions.ts                    执行器、请求封装、errcode 处理等节点内公共逻辑
  <NodeName>.svg                         节点图标（正方形 SVG）
  actions/index.ts                       export * as <resource> from './<resource>'
  actions/<resource>/index.ts            Operation 下拉选项，并汇总该资源下各操作的 description
  actions/<resource>/<operation>.operation.ts
utils/                                   两组节点共用：HttpRequest、Helpers、WechatCrypto
test/                                    目录结构镜像源码
openspec/                                需求、设计与任务（见 §10）
```

- 文件名、目录名、类名按 linter 约定命名，lint 会检查：节点文件为 `*.node.ts`，凭证文件为 `*.credentials.ts`，目录名与节点类名相同。
- 新增节点或凭证时，必须同时在 `package.json` 的 `n8n.nodes` / `n8n.credentials` 里登记 `dist/...js` 路径，否则 n8n 不会加载。图标放在节点或凭证的同目录，`n8n-node build` 会拷贝到 `dist`。它会拷贝整个仓库里的 `**/*.{png,svg}`（只排除 `dist`、`node_modules` 和点目录），所以 png/svg 只能放在 `nodes/` 和 `credentials/` 下，否则会被一起打进发布包。
- import 一律用相对路径，不使用 tsconfig `paths` 别名：`n8n-node build` 和 `n8n-node dev` 只执行原生 `tsc`，不会替换别名。同一个模块只写一条 import（`import-x/no-duplicates`）。
- 每个操作单独一个文件，必须导出 `option` 和 `description`，再按需导出 `execute`、`buildRequest`、`pagination`（见 §3）：
  - `option`（`INodePropertyOptions`）：包含 `name`、`value`、`action`、`description`，可以带 `routing.request`。
  - `description`：用 `updateDisplayOptions({ show: { resource, operation } }, properties)` 绑定到所属的资源与操作。
- 新增操作要同步修改三处：`actions/<resource>/index.ts` 的选项列表与 description 汇总、`<NodeName>.type.ts` 的 `NodeMap`、README 对应章节。

## 3. 节点构建方式

- 官方默认推荐 declarative 风格。本项目的主节点采用 **programmatic `execute` + routing 声明** 的混合模式：`option.routing.request` 只声明 method、url 以及 qs/body 的键名，取参和发请求都由节点自己的执行器完成。这样做是因为微信接口用"HTTP 200 + errcode"表示失败，token 失效（40014/42001）时还要刷新后重放，声明式风格表达不了。新操作沿用这个模式，不改成纯 declarative。
- 企业微信执行器（`executeWechatWork`）按 `execute` > `buildRequest` > routing 的优先级分发：
  - 简单请求只写 routing，参数 `name` 与接口字段同名，由执行器按键名取值。
  - 需要拆分列表、本地校验、组装嵌套 body 时写 `buildRequest(ctx, itemIndex)`。分页、重放、errcode 判定仍由执行器统一处理。
  - 不是单个 HTTP 请求的流程（先上传再发送、被动回复等）才写 `execute(ctx, itemIndex)`。
- 空的可选字段不得出现在请求里。用 `pruneEmpty` 剔除，它会保留 `0` 和 `false`。
- 分页只声明 `pagination`，复用 `actions/customer/pagination.ts` 里的 `pageProperties`、`readPageParams`、`cursorPagination`，不要在操作里自己写循环。
- 触发器一律用 programmatic 的 `webhook()` 实现。
- 版本：所有节点当前都是 `version: 1`。对外行为发生不兼容变化时（参数改名或删除、默认值变化、输出结构变化），必须用 light versioning：把 `version` 改成数组，新参数用 `displayOptions.show['@version']` 区分，代码里用 `this.getNode().typeVersion` 分支，不能直接改变 v1 的行为。已保存的工作流会一直按保存时的版本运行。

## 4. 执行逻辑

- 逐项处理：参数一律用 `getNodeParameter(name, itemIndex)` 按项读取，不要固定读第 0 项。
- 每个输出 item 必须带 `pairedItem: { item: i }`。一个输入产生多条输出时，这些输出都配对到同一个 `i`。
- 不得修改 `getInputData()` 返回的对象；需要改动时，复制一份再返回新对象。
- 开启 `continueOnFail()` 时，失败项输出 `{ json: { error, description? }, pairedItem }`，然后继续处理下一项。
- HTTP 请求只用 `this.helpers.httpRequest`、`httpRequestWithAuthentication`，或封装了它们的 `utils/HttpRequest`。禁止引入 axios 等第三方 HTTP 库。禁止使用已移除的 `helpers.request`。
- 类型：不用 `any`（`@typescript-eslint/no-explicit-any`），改用 `IDataObject`、`Record<string, unknown>` 或 `unknown` 再收窄；`case` 分支内声明变量时加 `{}` 块作用域（`no-case-declarations`）。
- 不读写环境变量和文件系统。需要的数据都从节点参数或凭证里取。
- 二进制数据用 `getBinaryDataBuffer` 读取、`prepareBinaryData` 输出。字段名参数默认值为 `data`。
- 需要 JSON 的文本参数用 `jsonParse` 解析，同时兼容表达式直接返回对象的情况。解析结果类型不对时抛 `NodeOperationError`。

## 5. 错误处理

- 外部接口失败（HTTP 错误、errcode 不为 0）抛 `NodeApiError`。参数校验失败、配置问题、数据转换失败抛 `NodeOperationError`。不得抛普通 `Error`（lint 规则 `node-execute-block-wrong-error-thrown`）。
- 两类错误都要带上 `itemIndex`。
- `message` 写清发生了什么：涉及的参数要带上显示名，接口错误要保留原始 errcode 和 errmsg。`description` 写清怎么解决：到后台哪里配置、改哪个参数。不要只写"请求失败"这类空话。
- errcode 的排查提示统一登记在 `GenericFunctions.ts` 的 `ERRCODE_HINTS` 里，按凭证类型或资源生效，不要在各个操作里零散地写。
- 不吞错误：catch 之后要么转换成上述两类错误重新抛出，要么在 `continueOnFail` 下输出失败项。在 catch 中不能直接 `throw` catch 参数（`require-node-api-error`）。已经是这两类错误、需要原样抛出时，写成 `throw isNodeError ? error : new NodeOperationError(...)`。
- 日志走 `this.logger`，不用 `console`（`no-console`）。

## 6. 凭证

- 凭证 `name` 用 lowerCamelCase 并以 `Api` 结尾，类名是它的首字母大写形式，文件名为 `<类名>.credentials.ts`。`displayName` 用英文并以 `API` 结尾，例如 `Wechat Work API`。必须填写 `documentationUrl`。以上都由 lint 检查。
- 凭证 `name` 必须与节点 `credentials[].name` 完全一致。
- secret、key、token、EncodingAESKey 这类敏感字段必须加 `typeOptions: { password: true }`。
- 认证信息的注入优先用 `authenticate: IAuthenticateGeneric`。需要先换取 token 的接口，用 `preAuthentication` 加 `typeOptions.expirable` 的隐藏字段缓存 token，可参照 `WechatWorkApi`。
- 凭证测试一律用凭证上的声明式 `test`，需要按 errcode 判定成败时用 `rules` 的 `responseSuccessBody`，可参照 `WechatWorkApi` 与 `WechatWorkMessagePushApi`。不要用节点 `credentials[].testedBy` 加 `methods.credentialTest`：`n8n-node dev` 等非 npm 包加载方式下找不到测试函数，凭证测试按钮会失效。
- 节点按资源切换凭证时，用 `credentials[].displayOptions.show.resource`。新增资源要同步更新 `RESOURCE_CREDENTIALS`。

## 7. UI 与文案（中文等价规则）

- 节点 `displayName`、`defaults.name` 和凭证 `displayName` 用英文，因为 lint 和节点面板搜索都依赖它们。触发器名以 ` Trigger` 结尾，名字里不出现 "Node"。
- 第一个参数是 Resource，第二个是 Operation，显示名固定为 `资源(Resource)` 和 `操作(Operation)`，并且都设 `noDataExpression: true`。`subtitle` 固定为 `={{ $parameter["resource"] + ": " + $parameter["operation"] }}`。
- 每个节点都必须有 `subtitle`，Trigger 也不例外（`require-node-description-fields`）。Trigger 的 subtitle 用表达式把关键参数映射成中文选项名，例如 `WechatWorkTrigger` 显示响应方式。
- 参数 `displayName` 用中文。字段与接口一一对应、用户需要对照官方文档时，写成 `中文(接口字段名)`，例如 `消息ID(MsgId)`。显示名里的 ID、URL、JSON 必须大写（lint）。
- 操作 `option`：
  - `name` 和 `action` 写完整的动宾短语，并带上操作对象，例如 `撤回应用消息`。
  - `description` 补充 `name` 没说到的信息，例如限制条件和适用范围，不要复述 `name`。
  - `value` 用 lowerCamelCase 的动宾结构，与操作文件名一致，例如 `getCustomerList`。
- 术语：跟随微信或企业微信管理后台的叫法，后台界面的用语优先于 API 字段名。同一个概念在全项目只用一个词。
- 参数 `name` 与接口字段同名。不同操作中含义相同的字段复用同一个 `name`，用户切换操作时输入得以保留；靠 `displayOptions` 保证同一时刻只显示其中一个。
- 字段顺序：必填字段在前，按重要性、再按范围从大到小排列。可选字段收进名为 `options` 的 collection（显示名 `选项`，placeholder `添加选项`）。依赖其他字段的参数用 `displayOptions` 逐步展开。
- 帮助信息：
  - 来源、取值范围、格式等说明写在 `hint` 里，这是本项目主要的帮助形式。
  - `notice` 只用于关键提醒，少用。
  - `placeholder` 给出示例值，例如 `zhangsan,lisi`。
- lint 强制英文固定文案的字段：
  - boolean 参数不写 `description`，中文说明放进 `hint`；如果写了 `description`，必须以 `Whether` 开头。
  - `returnAll`、`limit` 的 `description` 必须用 lint 规定的英文文案，中文说明放进 `hint`。
- lint 豁免的范围以 §1「lint 配置与豁免」为准。

## 8. 测试

- 用 jest 加 ts-jest。测试放在 `test/` 下，目录镜像源码；`test/` 不在 tsconfig 的 include 里，也不在 lint 范围内。jest 固定 `TZ=Asia/Shanghai`。
- 用 `test/helpers/fakeExecuteFunctions.ts` 和 `fakeWebhookFunctions.ts` 构造伪上下文，mock `httpRequestWithAuthentication` 和 `httpRequest`，断言请求的 method、url、qs、body 以及输出 item。测试不发真实网络请求。
- 每个新操作至少覆盖三点：请求构造（包括空的可选字段被剔除）、errcode 不为 0 时抛 `NodeApiError`、多 item 逐项执行并带 `pairedItem`。涉及分页、token 重放、`continueOnFail` 的操作，还要覆盖对应分支。
- 加解密之类的算法，用测试里独立构造的样本来验证（参照 `test/helpers/wecomCrypto.ts`），不要用被测代码生成样本再拿它自己验证。
- `describe` 和 `it` 用中文描述被测行为。

## 9. 兼容、依赖与发布

- 共享代码 `utils/*` 只做向后兼容的扩展，即新增可选参数或新方法，不修改已有方法的签名和语义。
- 已发布的行为不得改变：公众号节点已发布，其对外行为（包括只处理第 0 个 item 等遗留行为）未经专门立项不得改动，也不要把它迁到企业微信的执行器上。新代码一律按企业微信的模式写。
- 以下名称发布后不可更改，否则会破坏用户已保存的工作流：节点 `name`、凭证 `name`、参数 `name`、选项 `value`、webhook path。
- 运行时依赖目前只有 `mime` 和 `xml-js`。`form-data`、`n8n-workflow` 是 peerDependencies，由 n8n 提供。新增任何依赖前先问；优先用 `n8n-workflow` 自带的工具（`jsonParse`、`updateDisplayOptions`、`deepCopy` 等）和 Node 内置模块（如 `crypto`）。
- 发布由 `.github/workflows/publish.yml` 在合并到 main 后自动完成，本地不发布：
  - `scripts/update-version.js` 根据上一个 tag 之后的提交主题决定版本号：主题含 `BREAKING CHANGE` 升 major，`feat` 开头升 minor，`fix` 开头升 patch，半角 `!` 不影响版本。没有需要升级的提交时跳过发布。
  - 依次执行 `npm ci --ignore-scripts`、lint、`tsc --noEmit`、测试、build，全部通过后才更新版本号。两个工作流的 `--ignore-scripts` 都不能去掉：runner 上的 npm 11 默认运行依赖的安装脚本，`eslint-plugin-n8n-nodes-base` 的 `preinstall: npx only-allow pnpm` 会让 `npm ci` 失败；发布 job 持有写权限与 id-token，也不应运行任何依赖脚本。
  - 提交版本号并打 tag `v<version>`，用 `git push --atomic` 同时推送版本提交与 tag；main 在运行期间已前进时整体拒绝，本次不发布，下一次推送会包含这些提交。
  - 执行 `npm run release`，即 `n8n-node release` 的 CI 模式：lint、build，再以 `RELEASE_MODE=true`、`NPM_CONFIG_PROVENANCE=true` 执行 `npm publish`。发布成功后才用 runner 预装的 `gh release create` 创建 GitHub Release。
  - 发布 job 持有 `contents: write` 与 `id-token: write`，可推送 main、打 tag 并换取 npm 发布凭证，其中不使用第三方 action，只用 GitHub 官方的 `actions/*`。
- 在 Actions 页面手动运行 Publish Package 即为预演：没有需要升级的提交时按 patch 计算，只执行检查与 `npm publish --dry-run`，不推送提交和 tag，也不发布。
- PR 和 main 上的推送由 `.github/workflows/ci.yml` 执行 lint、`tsc --noEmit`、测试和 build，再用 `npm pack` 生成 tgz 并作为 artifact 上传（保留 14 天），便于下载后在本地 n8n 安装实测。
- Dependabot（`.github/dependabot.yml`）每周把 GitHub Actions 的版本更新合并成一个 PR，提交前缀为 `chore`，不触发发版。不开启 npm 依赖更新，因为它会提议升级被锁定的 `n8n-workflow`（见 §1）。
- 推送之后的步骤失败时，Re-run 无法补救：`npm run release` 失败时，删除远端 tag `v<version>`，在 main 上 revert 版本号提交并推送，这次推送会重新触发发布；只有创建 Release 失败时，为该 tag 手工补建 Release。
- 本地执行 `npm publish` 会被 `prepublishOnly`（`n8n-node prerelease`）拦截。
- 版本号完全由 CI 根据提交主题决定，因此：
  - 不要手动改 `package.json` 的版本号，否则 CI 会再升一次。
  - 提交主题带 `feat:`、`fix:`、`chore:`、`doc:` 等前缀，与现有历史保持一致。
  - 只有真正的破坏性变更才在主题中写 `BREAKING CHANGE`。
- README 是中文用户文档。新增或变更操作、参数、凭证配置步骤时，要同步更新 README 的对应章节。

## 10. 需求与设计（OpenSpec）

- 新功能和对外行为变更走 OpenSpec：在 `openspec/changes/<change-id>/` 下编写 `proposal.md`、`design.md`、`specs/`、`tasks.md`，再按 tasks 实施，完成后归档到 `openspec/changes/archive/`。可以使用 `openspec-*` 系列 skill。
- 实现以 spec 为行为契约。实现过程中发现 spec 需要调整时，先更新 change 的产物，再改代码。

## 11. 与 n8n 认证要求的差异（有意保留）

| n8n 官方要求或建议 | 本项目现状 |
| --- | --- |
| UI、README、错误信息只用英文 | 中文（§7） |
| 不含运行时依赖 | 依赖 `mime`、`xml-js` |
| 用 `n8n-node` 完成构建、开发、lint 和发布，lint 用 strict 模式下的默认配置 | build、dev、lint 已接入，release 只在 GitHub Actions 中以 CI 模式调用，不使用 `release-it`（§9）；lint 用 `configWithoutCloudSupport`、关闭 strict，并有 §1 列出的豁免 |
| 节点和凭证图标提供浅色、深色两套 | 只有单个 svg，lint 保留 7 条 `icon-prefer-themed-variants` 警告 |
| 通过 GitHub Actions 发布并附带 provenance | 由 push main 触发并自动定版，不是官方模板的 tag 触发；provenance 由 `npm run release` 设置的 `NPM_CONFIG_PROVENANCE` 开启 |
| 一个包只集成一个服务 | 公众号与企业微信在同一个包里 |
| 每个节点配一个 codex 文件 `<NodeName>.node.json` | 缺失 |
| 删除类操作输出 `{ deleted: true }`；字段超过 10 个时提供 Simplify；用 Resource Locator 或 `loadOptions` 提供"名称或 ID"选择 | 未采纳，直接输出接口原始响应，ID 由用户手动填写 |
| 节点逐项执行，输出带 `pairedItem`，支持 `continueOnFail` | 企业微信节点已满足；公众号节点是遗留实现，不满足（§9） |

调整上表中的任意一项都要单独立项，不要夹带在其他改动里。
