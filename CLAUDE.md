# n8n-nodes-wechat

- 参考 [n8n · Create nodes](https://docs.n8n.io/connect/create-nodes/overview)，页面 URL 加 `.md` 取原文，索引见 `https://docs.n8n.io/llms.txt`。
- `n8n-workflow` 锁定在 1.120.x：使用文档中的 API 前，先查 `node_modules/n8n-workflow` 的类型声明确认存在；不要删除锁文件重建。
  - 例外：Wechat ClawBot Trigger 调用 `emit` 时传入第四个参数 `deduplicationKey`，该参数只在较新的 n8n 中生效，旧版忽略；除此之外不使用锁定类型声明中不存在的 API。
- 新功能和对外行为变更走 OpenSpec：在 `openspec/changes/<id>/` 下编写，可以用 `openspec-*` skill。实现以 spec 为契约，需要调整时先改 spec 再改代码。

## 分支

- 任何变更都先从最新的 `main` 切出新分支再处理，不在 `main` 上直接提交，此条优先于全局约定。
- 分支名为 `<type>/<description>`：`type` 取 Conventional Commits 推荐类型（`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`），并与提交信息前缀一致。
- `description` 只用小写字母、数字和连字符（版本号可用点号），简短描述改动对象；有 issue 时带上编号，如 `fix/issue-42-token-refresh`。

## 验收

- 开发需要 Node.js 24 及以上，这是开发工具链 `@n8n/node-cli` 与本地 n8n 的要求。
- 交付前必须通过：`npm run lint`（0 个错误、0 个警告）、`npx tsc --noEmit`、`npm test`。
- 改动 description、webhook 响应、凭证与 token 刷新、二进制上传下载时，还要在本地 n8n（`http://localhost:5678`）实测：
  - 本地 n8n 固定为 2.50.6，数据目录为 `~/.n8n-node-cli`：在该目录下运行 `N8N_USER_FOLDER="$PWD" N8N_DEV_RELOAD=true npx n8n@2.50.6` 启动，n8n 会读取该目录的 `.env`。
  - 再在项目目录运行 `npm run dev`：它把本项目链接进上述数据目录，编译通过后通知 n8n 热重载节点；改了 description 不用重启 n8n，刷新编辑器页面即可。
  - 不直接运行不带 `--external-n8n` 的 `n8n-node dev`，也不升级上述 n8n：前者会在 Docker 中新建一个没有账号与回归工作流的实例，后者会迁移数据目录且无法回退。在新版本 n8n 上验证兼容性时另起独立实例。
- 改动 `dependencies`/`peerDependencies` 或新增第三方运行时 import 时，`npm run build` 后还要通过 `node scripts/verify-install.js`。
- `npm run format` 只覆盖 `nodes`、`credentials`，其他文件用 `npx prettier --write`。

## lint 豁免

- `eslint.config.mjs` 只关闭以下规则，不得增加：
  - `no-runtime-dependencies`、`valid-peer-dependencies`；
  - `webhook-lifecycle-complete`（仅 `*Trigger.node.ts`）；
  - `n8n-nodes-base/node-param-display-name-miscased`（仅 `nodes/**`）：显示名括号中的接口字段名照抄官方原名，与该规则要求的首字母大写冲突。英文大小写改由审查人工核对。
- 逐行豁免写 `// eslint-disable-next-line <rule>`，不加说明，只允许：
  - `n8n-nodes-base/*-type-unsorted-items`：中文选项按业务顺序排列。
  - `n8n-nodes-base/node-param-default-wrong-for-limit`：默认值受接口约束。
  - `@n8n/community-nodes/credential-unnecessary-password`：仅 `WechatWeComMessagePushApi` 的 `key`。
  - `n8n-nodes-base/node-param-display-name-miscased-id`：仅括号中接口字段名恰为 `id` 的显示名，如 `菜单值(id)`。
- 确需新增豁免时，同步更新本清单，并在提交信息说明理由。

## 结构

```
credentials/<Name>Api.credentials.ts
nodes/<NodeName>/                   WechatOfficialAccount、WechatWeCom、WechatClawBot
  <NodeName>.node.ts / <NodeName>Trigger.node.ts
  <NodeName>.node.json              节点元数据：搜索别名、分类与文档链接
  <NodeName>.type.ts                资源到操作的 NodeMap
  GenericFunctions.ts               执行器、请求封装、errcode 处理
  actions/<resource>/index.ts       操作选项与 description 汇总
  actions/<resource>/<operation>.operation.ts
utils/                              多组节点共用代码
utils/WechatExecutor.ts             三组节点共用的执行器，并重导出 ExecutorTypes、ExecutorRequest、ExecutorUpload、GenericApiRequest 中对外的类型与函数
utils/ExecutorTypes.ts              执行器的操作、分页、errcode 提示与配置类型
utils/ExecutorRequest.ts            执行器的请求构造、errcode 读取与响应解析基础函数，以及 isPlainObject、pruneEmpty
utils/ExecutorUpload.ts             执行器的上传二进制字段校验与上传请求源的生成
utils/ExecutorPagination.ts         执行器按分页声明翻页的辅助函数
utils/GenericApiRequest.ts          通用接口的参数校验与请求构造
utils/GenericApiOperation.ts        两组节点共用的「通用接口 - 调用接口」操作工厂
utils/CallbackParser.ts             两组 Trigger 共用的回调 XML 解析
utils/CallbackWebhook.ts            两组 Trigger 共用的签名参数读取、拒绝、解密、收尾与激活校验
utils/PassiveReply.ts               两组节点共用的被动回复 XML 构造、上游 Trigger 查找与应答步骤
utils/CredentialProxy.ts            公众号与企业微信凭证共用的代理字段、代理选项构造与地址校验、代理失败提示
test/                               镜像源码目录
docs/                               三组节点的参数、输出与限制说明
```

- import 一律用相对路径，不用 tsconfig `paths` 别名。
- 新增节点或凭证时，在 `package.json` 的 `n8n.nodes`/`n8n.credentials` 登记 `dist/...js`，图标放在同目录。png/svg 只能放在 `nodes/`、`credentials/` 下。新增节点时在节点文件同目录添加同名的 `.node.json`，写明搜索别名、分类与文档链接，并同步 `node-discovery` spec 的别名表。
- 每个操作一个文件，导出 `option`（`name`、`value`、`action`、`description`，可带 `routing.request`）和 `description`（用 `updateDisplayOptions({ show: { resource, operation } }, properties)`），按需导出 `execute`、`buildRequest`、`pagination`。
- 新增操作要同步三处：`actions/<resource>/index.ts`、`<NodeName>.type.ts` 的 `NodeMap`、`docs/` 对应章节。参数或凭证配置有变更时，也要同步更新 `docs/`；是否还要更新 README 见「文档」。

## 节点实现

新代码一律按企业微信的模式写。

- `option.routing.request` 只声明 method、url 和 qs/body 的键名。取参、发请求、errcode 判定和 token 重放（企业微信 40014/42001，公众号另含 40001）交给共用执行器（企业微信 `executeWechatWeCom`、公众号 v2 `executeOfficialAccount`、ClawBot `executeClawBot`），不要改成纯 declarative。ClawBot 通过执行器的 `protocol` 扩展按 `ret`/`errcode` 判定错误，没有 token 重放。
- 分发优先级为 `execute` > `buildRequest` > routing：
  - 简单请求只写 routing，参数 `name` 与接口字段同名；
  - 需要拆分列表、本地校验或组装嵌套 body 时，写 `buildRequest(ctx, itemIndex)`；
  - 不是单个 HTTP 请求的流程，才写 `execute(ctx, itemIndex)`。
- 空的可选字段用 `pruneEmpty` 剔除。分页只声明 `pagination`：企业微信复用 `actions/customer/pagination.ts` 的 `pageProperties`、`readPageParams`、`cursorPagination`，公众号复用 `actions/pagination.ts` 的 `returnAllProperty`、`hideWhenReturnAll`。
- 触发器用 programmatic 的 `webhook()`；服务端只支持拉取时用 `trigger()` 长轮询，并在 `closeFunction` 中中断请求。n8n 只在调用 `trigger()` 期间持有表达式引擎，`trigger()` 返回后的后台循环不能求值表达式：参数在 `trigger()` 中同步读取，请求用 `helpers.httpRequest` 并自行附加鉴权头，不用 `httpRequestWithAuthentication`。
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
- errcode 的排查提示统一登记在 `GenericFunctions.ts` 的 `ERRCODE_HINTS`；换取 access_token 阶段的提示登记在同一文件的 `TOKEN_ERRCODE_HINTS`，不放进 `ERRCODE_HINTS`。
- 凭证测试只展示 `message`，所以凭证 `preAuthentication` 的报错把提示并入 `message`，写成 `获取 access_token 失败：errcode=…，errmsg=…；<提示>`，不另设 `description`，是上述拆分的例外。
- catch 之后，要么转成上述两类错误，要么在 `continueOnFail` 下输出失败项。需要原样抛出时写成 `throw error instanceof NodeApiError || error instanceof NodeOperationError ? error : new NodeOperationError(...)`。
- 日志用 `this.logger`。

## 凭证

- 凭证 `name` 必须与节点 `credentials[].name` 一致；secret、key、token、EncodingAESKey 等敏感字段加 `typeOptions: { password: true }`。
- 认证信息用 `authenticate` 注入；需要先换取 token 的，用 `preAuthentication` 加 `expirable` 隐藏字段，参照 `WechatWeComApi`；令牌只能通过扫码取得时，由操作节点输出，用户自己填入凭证，参照 `WechatClawBotApi`。
- 凭证测试只用凭证上的声明式 `test`，按 errcode 判定成败时用 `rules` 的 `responseSuccessBody`；不要用节点 `testedBy` 加 `methods.credentialTest`。
- 按资源切换凭证用 `credentials[].displayOptions.show.resource`，新增资源时同步更新 `RESOURCE_CREDENTIALS`。

## UI 文案

- 节点与凭证的 `displayName`、`defaults.name` 用英文；其余 UI 文案（包括节点 `description`、选项名）、错误信息、README 和 `docs/` 用中文。专有名词与接口取值保留英文，如 GET、POST、Markdown、IOS、Android。
- 前两个参数固定为 `资源(Resource)`、`操作(Operation)`，并设 `noDataExpression: true`。
- 主节点 `subtitle` 从资源选项与各资源的操作选项生成映射表，显示「资源名: 操作名」，取值没有对应显示名时回退为原始取值；不手写映射。Trigger 也必须有 subtitle，显示关键参数对应的中文选项名。
- 参数 `displayName`：
  - 有接口字段的写成 `中文(接口字段名)`，字段名与官方文档逐字一致、不改大小写，如 `消息ID(msgid)`、`客服账号(kf_account)`；
  - 字段名取值依次为：请求体或查询参数的字段（嵌套对象写最内层字段名，如 `视频标题(title)`）、被动回复 XML 字段（如 `接收方(ToUserName)`）、Trigger 对应的管理后台配置项英文名（如 `令牌(Token)`）、凭证换取 token 或发送请求时使用的字段名（如 `开发者ID(appid)`）；
  - fixedCollection 内部分组，以及没有接口字段、只控制节点行为的本地参数只写中文，如 `返回全部`、`请求方法`、`二进制字段`；
  - 中文、英文与括号之间不加空格；数量上限等限制条件不写进显示名。
- 操作 `option`：
  - `name` 与 `action` 相同，写带操作对象的中文动宾短语，不带英文后缀，如 `撤回应用消息`；
  - `description` 只写限制条件和适用范围，不复述名称；公众号每个操作都要写；
  - `value` 用 lowerCamelCase 动宾结构，与文件名一致，如 `getCustomerList`。
- 术语沿用微信或企业微信管理后台的叫法，同一概念全项目只用一个词，统一用词见 `openspec/specs/ui-copy/spec.md` 的「全项目术语统一」。
- 错误信息提到参数时，使用与界面逐字一致的显示名。
- 参数 `name` 与接口字段同名。不同操作中含义相同的字段复用同一个 `name`，并用 `displayOptions` 保证同一时刻只显示一个。
- 字段顺序：必填在前，按重要性、再按范围从大到小。可选字段放进 `options` collection（显示名 `选项`，placeholder `添加选项`）。
- 帮助信息：
  - 说明写在 `hint`，写清填什么、从哪里获得、有什么限制，一般一到两句，不以「注意：」「说明：」等前缀开头；数值限制、格式与取值来源对照官方文档与实际行为核实；
  - hint、操作说明、错误信息等说明文字中，中文与英文、数字之间加一个半角空格，句末不加句号，引用其他操作或参数时用「」；
  - `notice` 只用于删除不可恢复等关键风险提醒；
  - `placeholder` 给示例值；
  - 参数 `description` 只用于 boolean、`returnAll`、`limit` 等 lint 规定的英文，中文说明放进 `hint`；选项的 `description` 可以保留。

## 文档

- README 面向初次了解本包的用户，一级章节固定为：功能概览、安装、凭证、使用要点、相关资源、许可证与支持，不再新增。
- 操作的参数、输出、限制、已知问题与排查写进 `docs/`，每个平台一个文件；README 需要展开说明时链接过去，不在 README 里展开。
- README 各章节的写法：
  - 「功能概览」每个节点一行用途、每个资源一行能力，不逐个列操作；
  - 「安装」写安装方式与运行所需的 Node.js 版本；
  - 「凭证」每种凭证只写用途、需要填写的字段和关键前提，获取步骤与排查写进 `docs/`；
  - 「使用要点」只写接入时必须知道、且不限于单个操作的事项，两个平台共通的只写一次。
- 以下变更要更新 README，其余变更只更新 `docs/`：
  - 新增或移除节点、资源、凭证、凭证字段；
  - 新增节点版本；
  - 接入步骤、响应方式变化；
  - 运行所需的 Node.js 版本变化。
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
- 加解密等算法用独立构造的样本验证，参照 `test/helpers/wechatWeComCrypto.ts`。

## 兼容与依赖

- 不得更改：节点 `name`、凭证 `name`、参数 `name`、选项 `value`、webhook path。
- `utils/*` 只做向后兼容的扩展，不改已有方法的签名和语义。
- 公众号节点 v1 执行路径冻结（包括只处理第 0 个 item），v2、企业微信与 ClawBot 共用 `utils/WechatExecutor.ts`。例外：只允许经 OpenSpec 立项的共享层缺陷修复（如音乐回复改为 `<Music>`），并在公众号文档（`docs/official-account.md`）的「v1 的共享层缺陷修复」中逐项列出。
- 新增依赖前先问，优先用 `n8n-workflow` 自带的工具和 Node 内置模块。
- `package.json` 相对官方模板的以下偏离要保留：
  - `n8n.strict: false`；
  - 多出 `test`、`format` 脚本和 jest 依赖；
  - 不含 `release-it`；
  - `form-data` 放在 `dependencies`，不得移回 `peerDependencies`（n8n 安装社区包时会剥离 peer 依赖）；
  - 保留 `engines` 和 `dependencies`。
