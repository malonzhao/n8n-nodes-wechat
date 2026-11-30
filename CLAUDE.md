# n8n-nodes-wechat

- 参考 [n8n · Create nodes](https://docs.n8n.io/connect/create-nodes/overview)，页面 URL 加 `.md` 取原文，索引见 `https://docs.n8n.io/llms.txt`。
- `n8n-workflow` 锁定在 1.120.x：使用文档中的 API 前，先查 `node_modules/n8n-workflow` 的类型声明确认存在；不要删除锁文件重建。
- 新功能和对外行为变更走 OpenSpec：在 `openspec/changes/<id>/` 下编写，可以用 `openspec-*` skill。实现以 spec 为契约，需要调整时先改 spec 再改代码。

## 分支

- 任何变更都先从最新的 `main` 切出新分支再处理，不在 `main` 上直接提交，此条优先于全局约定。
- 分支名为 `<type>/<description>`：`type` 取 Conventional Commits 推荐类型（`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`），并与提交信息前缀一致。
- `description` 只用小写字母、数字和连字符（版本号可用点号），简短描述改动对象；有 issue 时带上编号，如 `fix/issue-42-token-refresh`。

## 验收

- 交付前必须通过：`npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`。
- 改动 description、webhook 响应、凭证与 token 刷新、二进制上传下载时，还要用 `npm run dev` 在本地 n8n（`http://localhost:5678`）实测；改了 description 需要重启。
- 改动 `dependencies`/`peerDependencies` 或新增第三方运行时 import 时，`npm run build` 后还要通过 `node scripts/verify-install.js`。
- `npm run format` 只覆盖 `nodes`、`credentials`，其他文件用 `npx prettier --write`。

## lint 豁免

- `eslint.config.mjs` 只关闭 `no-runtime-dependencies`、`valid-peer-dependencies`、`webhook-lifecycle-complete`（仅 `*Trigger.node.ts`），不得增加。
- 逐行豁免写 `// eslint-disable-next-line <rule>`，不加说明，只允许：
  - `n8n-nodes-base/*-type-unsorted-items`：中文选项按业务顺序排列。
  - `n8n-nodes-base/node-param-default-wrong-for-limit`：默认值受接口约束。
  - `@n8n/community-nodes/credential-unnecessary-password`：仅 `WechatWorkMessagePushApi` 的 `key`。
- 确需新增豁免时，同步更新本清单，并在提交信息说明理由。

## 结构

```
credentials/<Name>Api.credentials.ts
nodes/<NodeName>/
  <NodeName>.node.ts / <NodeName>Trigger.node.ts
  <NodeName>.type.ts                资源到操作的 NodeMap
  GenericFunctions.ts               执行器、请求封装、errcode 处理
  actions/<resource>/index.ts       操作选项与 description 汇总
  actions/<resource>/<operation>.operation.ts
utils/                              两组节点共用代码
utils/WechatExecutor.ts             两组节点共用的执行器与通用接口校验
utils/CallbackParser.ts             两组 Trigger 共用的回调 XML 解析
utils/PassiveReply.ts               两组节点共用的被动回复 XML 构造与上游 Trigger 查找
test/                               镜像源码目录
docs/                               两组节点的参数、输出与限制说明
```

- import 一律用相对路径，不用 tsconfig `paths` 别名。
- 新增节点或凭证时，在 `package.json` 的 `n8n.nodes`/`n8n.credentials` 登记 `dist/...js`，图标放在同目录。png/svg 只能放在 `nodes/`、`credentials/` 下。
- 每个操作一个文件，导出 `option`（`name`、`value`、`action`、`description`，可带 `routing.request`）和 `description`（用 `updateDisplayOptions({ show: { resource, operation } }, properties)`），按需导出 `execute`、`buildRequest`、`pagination`。
- 新增操作要同步三处：`actions/<resource>/index.ts`、`<NodeName>.type.ts` 的 `NodeMap`、`docs/` 对应章节。参数或凭证配置有变更时，也要同步更新 `docs/`；是否还要更新 README 见「文档」。

## 节点实现

新代码一律按企业微信的模式写。

- `option.routing.request` 只声明 method、url 和 qs/body 的键名。取参、发请求、errcode 判定和 token 重放（企业微信 40014/42001，公众号另含 40001）交给共用执行器（企业微信 `executeWechatWork`、公众号 v2 `executeOfficialAccount`），不要改成纯 declarative。
- 分发优先级为 `execute` > `buildRequest` > routing：
  - 简单请求只写 routing，参数 `name` 与接口字段同名；
  - 需要拆分列表、本地校验或组装嵌套 body 时，写 `buildRequest(ctx, itemIndex)`；
  - 不是单个 HTTP 请求的流程，才写 `execute(ctx, itemIndex)`。
- 空的可选字段用 `pruneEmpty` 剔除。分页只声明 `pagination`，复用 `actions/customer/pagination.ts` 的 `pageProperties`、`readPageParams`、`cursorPagination`。
- 触发器用 programmatic 的 `webhook()`。
- 操作直接输出接口的原始响应，不加 `{ deleted: true }`、Simplify；ID 由用户填写，不用 Resource Locator 或 `loadOptions`。
- 逐项处理：
  - 用 `getNodeParameter(name, itemIndex)` 读取参数；
  - 每个输出带 `pairedItem: { item: i }`；
  - 不修改 `getInputData()` 返回的对象；
  - `continueOnFail()` 时，失败项输出 `{ json: { error, description? }, pairedItem }`。
- HTTP 请求只用 `helpers.httpRequest`、`httpRequestWithAuthentication` 或 `utils/HttpRequest`。不读写环境变量和文件系统。
- 二进制数据用 `getBinaryDataBuffer` 读取、`prepareBinaryData` 输出，字段名参数默认值为 `data`。
- JSON 文本参数用 `jsonParse` 解析，并兼容表达式直接返回对象的情况；类型不对时抛 `NodeOperationError`。
- 对外不兼容的变更（参数改名或删除、默认值变化、输出结构变化）用 light versioning：
  - `version` 改为数组；
  - 新参数用 `displayOptions.show['@version']` 区分；
  - 代码按 `this.getNode().typeVersion` 分支；
  - 不改变 v1 的行为。

## 错误处理

- 接口失败（HTTP 错误、errcode 不为 0）抛 `NodeApiError`；参数、配置、转换问题抛 `NodeOperationError`。两者都带 `itemIndex`。
- `message` 写发生了什么，带上参数显示名和原始 errcode/errmsg；`description` 写怎么解决。
- errcode 的排查提示统一登记在 `GenericFunctions.ts` 的 `ERRCODE_HINTS`。
- catch 之后，要么转成上述两类错误，要么在 `continueOnFail` 下输出失败项。需要原样抛出时写成 `throw error instanceof NodeApiError || error instanceof NodeOperationError ? error : new NodeOperationError(...)`。
- 日志用 `this.logger`。

## 凭证

- 凭证 `name` 必须与节点 `credentials[].name` 一致；secret、key、token、EncodingAESKey 等敏感字段加 `typeOptions: { password: true }`。
- 认证信息用 `authenticate` 注入；需要先换取 token 的，用 `preAuthentication` 加 `expirable` 隐藏字段，参照 `WechatWorkApi`。
- 凭证测试只用凭证上的声明式 `test`，按 errcode 判定成败时用 `rules` 的 `responseSuccessBody`；不要用节点 `testedBy` 加 `methods.credentialTest`。
- 按资源切换凭证用 `credentials[].displayOptions.show.resource`，新增资源时同步更新 `RESOURCE_CREDENTIALS`。

## UI 文案

- 节点与凭证的 `displayName`、`defaults.name` 用英文；其余 UI 文案、错误信息、README 和 `docs/` 用中文。
- 前两个参数固定为 `资源(Resource)`、`操作(Operation)`，并设 `noDataExpression: true`。
- 主节点 `subtitle` 为 `={{ $parameter["resource"] + ": " + $parameter["operation"] }}`；Trigger 也必须有 subtitle，显示关键参数对应的中文选项名。
- 参数 `displayName` 用中文；需要对照官方文档时写成 `中文(接口字段名)`，如 `消息ID(MsgId)`。
- 操作 `option`：
  - `name`、`action` 写带操作对象的动宾短语，如 `撤回应用消息`；
  - `description` 只补充限制条件和适用范围；
  - `value` 用 lowerCamelCase 动宾结构，与文件名一致，如 `getCustomerList`。
- 术语沿用微信或企业微信管理后台的叫法，同一概念全项目只用一个词。
- 参数 `name` 与接口字段同名。不同操作中含义相同的字段复用同一个 `name`，并用 `displayOptions` 保证同一时刻只显示一个。
- 字段顺序：必填在前，按重要性、再按范围从大到小。可选字段放进 `options` collection（显示名 `选项`，placeholder `添加选项`）。
- 帮助信息：
  - 说明写在 `hint`；
  - `notice` 只用于关键提醒；
  - `placeholder` 给示例值；
  - boolean、`returnAll`、`limit` 的 `description` 用 lint 规定的英文，中文说明放进 `hint`。

## 文档

- README 面向初次了解本包的用户，一级章节固定为：功能概览、安装、凭证、使用要点、节点版本、兼容性、相关资源、许可证与支持，不再新增。
- 操作的参数、输出、限制、已知问题与排查写进 `docs/`，每个平台一个文件；README 需要展开说明时链接过去，不在 README 里展开。
- README 各章节的写法：
  - 「功能概览」每个节点一行用途、每个资源一行能力，不逐个列操作；
  - 「凭证」每种凭证只写用途、需要填写的字段和关键前提，获取步骤与排查写进 `docs/`；
  - 「使用要点」只写接入时必须知道、且不限于单个操作的事项，两个平台共通的只写一次；
  - 「节点版本」写版本间的概要差异与换用方法，并逐项列出 v1 的共享层缺陷修复。
- 以下变更要更新 README，其余变更只更新 `docs/`：
  - 新增或移除节点、资源、凭证、凭证字段；
  - 新增节点版本或 v1 共享层缺陷修复；
  - 接入步骤、响应方式变化；
  - Node.js 或 `n8n-workflow` 的版本要求变化。
- README 与 `docs/` 之间用相对链接；修改标题时，同步更新指向它的锚点。
- 改动 README 或 `docs/` 后用 `npx prettier --write` 格式化，并确认内部链接与锚点有效。

## 测试

- 测试放在 `test/` 下，目录镜像源码。`describe`、`it` 用中文。日期断言按 `Asia/Shanghai` 时区写。
- 用 `test/helpers/fakeExecuteFunctions.ts`、`fakeWebhookFunctions.ts` 伪造上下文并 mock HTTP，不发真实请求。
- 每个新操作至少覆盖：
  - 请求构造，包括空的可选字段被剔除；
  - errcode 不为 0 时抛 `NodeApiError`；
  - 多个 item 逐项执行，且带 `pairedItem`；
  - 涉及分页、token 重放、`continueOnFail` 的，还要覆盖对应分支。
- 加解密等算法用独立构造的样本验证，参照 `test/helpers/wecomCrypto.ts`。

## 兼容与依赖

- 不得更改：节点 `name`、凭证 `name`、参数 `name`、选项 `value`、webhook path。
- `utils/*` 只做向后兼容的扩展，不改已有方法的签名和语义。
- 公众号节点 v1 执行路径冻结（包括只处理第 0 个 item），v2 与企业微信共用 `utils/WechatExecutor.ts`。例外：只允许经 OpenSpec 立项的共享层缺陷修复（如音乐回复改为 `<Music>`），并在 README「节点版本」中列出。
- 新增依赖前先问，优先用 `n8n-workflow` 自带的工具和 Node 内置模块。
- `package.json` 相对官方模板的以下偏离要保留：
  - `n8n.strict: false`；
  - 多出 `test`、`format` 脚本和 jest 依赖；
  - 不含 `release-it`；
  - `form-data` 放在 `dependencies`，不得移回 `peerDependencies`（n8n 安装社区包时会剥离 peer 依赖）；
  - 保留 `engines` 和 `dependencies`。
