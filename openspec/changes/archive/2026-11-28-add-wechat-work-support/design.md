# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/wechat-work/*`。与实现方式相关的现状与约束：

- 包内公众号与企业微信共享 `utils/HttpRequest`、`utils/Helpers`、`utils/WechatCrypto`。公众号节点已发布，其对外行为不能变。
- 公众号节点的通用 `execute` 由 `option.routing.request` 声明 qs/body 的键名，再从节点参数中取值；`getNodeParameters` 固定读取第 0 个 item。
- n8n 只在 HTTP 401 时触发凭证 `preAuthentication` 的自动刷新，而企业微信的 token 失效是以 HTTP 200 加 errcode 40014/42001 返回的。
- n8n 会把 webhook 的 XML 请求体预解析成小写键的对象（`body.xml.encrypt`），但解密后的内层 XML 需要自行解析。
- 本地只安装了 `n8n-workflow` 1.120.x，没有 n8n 核心源码；webhook 响应模式的细节需要在真实 n8n 中验证。

## Goals / Non-Goals

**Goals:**
- 企业微信节点拥有独立的执行器，实现逐项执行、errcode 报错与 token 重试，不改变公众号节点的代码路径与行为。
- 共享工具只做向后兼容的扩展：新增可选参数或新方法，不修改既有方法的签名与语义。
- 回调解析、加解密、执行器的关键分支都可以脱离 n8n 运行时做单元测试。

**Non-Goals:**
- 不重构公众号节点，也不把它迁到新执行器上。
- 不在节点内实现限流、排队或跨执行的 token 锁。
- 不支持智能机器人 API 模式（长连接，以及 JSON 格式、带 response_url 的 URL 回调）。它与消息推送、自建应用回调是不同的产品，凭证也不同（BotID/Secret 或 Token/EncodingAESKey）。

## Decisions

### D1 去掉 `HttpRequest` 单例
`HttpRequest.create()` 改为每次返回新实例。`reqOptions` 这类实例状态随实例走，并发执行不再互相覆盖。公众号的 `createHttpClient` 调用方式不变。
- 备选：按 credentialType 缓存实例。否决原因：同类型的并发执行仍然共享 `reqOptions`；而且创建实例几乎没有开销，缓存没有收益。

### D2 企业微信独立执行器
在 `nodes/WechatWork/GenericFunctions.ts` 中实现执行器，`WechatWork.node.ts` 的 `execute` 只负责分发：

```
for i in items:
  try:
    op.execute ? op.execute(ctx, i)                      # 自定义操作（消息推送、被动回复、分页）
               : request(buildFromRouting(op, i))        # 声明式操作
    -> assertErrcode(res)                                # errcode 不为 0 时抛 NodeApiError
    -> push(res, pairedItem: i)
  catch e:
    continueOnFail ? push({error}, pairedItem: i) : throw
```

- `utils/Helpers.getNodeParameters` 增加可选参数 `itemIndex = 0`。公众号不传这个参数，行为不变。
- 构造请求体时，剔除 `undefined`、空字符串、空数组、只含空字符串的数组和空对象，`0` 与 `false` 保留。这样可以满足 spec 里"未填写的可选字段不出现在请求中"的要求，例如 owner_filter、mentioned_list 和备注类字段。
- 企业微信的 `Operation.execute` 签名改为 `(ctx, itemIndex) => Promise<IDataObject | IDataObject[] | INodeExecutionData[]>`，定义在 `WechatWork.type.ts` 中，与公众号的类型互不影响。
- 操作可以额外声明 `buildRequest(ctx, itemIndex)`，用来替代 routing 取参。这适用于需要自定义请求体（拆分逗号列表、本地校验），又需要执行器统一处理分页与重试的操作。分发优先级为 `execute`，其次 `buildRequest`，最后 routing。
- 请求选项可以是对象，也可以是每次调用都重新构造的函数。multipart 上传在 token 重放时用后者重新生成 FormData。
- 备选：在 `utils` 中抽出通用执行器供两边共用。否决原因：这是用户明确拒绝的范围，会改变公众号的行为。

### D3 token 生命周期
- 沿用 `sessionToken`（expirable）加 `expiresAt` 的缓存方式，以及剩余不足 5 分钟时主动刷新的阈值。
- 被动重试：执行器在发现 errcode 为 40014 或 42001 时，调用 `HttpRequest.preAuthentication` 强制刷新（传入清空 sessionToken 的 `credentialsDecrypted`，由 n8n 写回凭证），然后对同一请求重放一次。用一个标记位保证只重放一次。
- 消息推送请求不经过这条路径（D4）。

### D4 两类凭证与按资源切换
- `wechatWorkApi`：增加可选的 `agentid` 字段，修正字段说明文字，保留 `preAuthentication` 与 `authenticate`；凭证测试使用凭证自身的声明式 `test`：n8n 测试时会强制执行 `preAuthentication` 换取 token（gettoken 失败时抛出的 errcode 与 errmsg 原样作为测试结果），再请求 `get_api_domain_ip`，用一条 `responseSuccessBody` 规则把 errcode 60020 判为失败并提示配置可信 IP。
  - 备选一：节点 credentials 上的 `testedBy` 加 `methods.credentialTest`，能展示任意 errmsg。否决原因：n8n 只为以 npm 包安装（PackageDirectoryLoader）的节点建立凭证到节点的 supportedNodes 映射，以 `n8n-node dev` 等方式加载的 `CUSTOM.*` 节点没有该映射，测试会提示 "No testing function found"（已在 n8n 2.49.8 源码与本地实测中确认）。
  - 备选二：凭证上的函数式 `test`。否决原因：只有 n8n 2.x 支持，而 peerDependencies 声明的是 n8n-workflow ^1.105.0。
  - 规则只覆盖 60020，不覆盖 48002 等错误码：使用「客户联系」等专用 Secret 时测试接口可能返回无权限，判为失败会把可用的凭证误报为不可用。
- `wechatWorkMessagePushApi`（显示名 `Wechat Work Message Push API`，符合 n8n lint 规范）：只有一个 `key`（password）字段，显示为「消息推送Key(Webhook Key)」；没有 `preAuthentication`。节点上不再保留 `key` 参数。
  - `authenticate` 为函数：调用凭证文件导出的 `normalizeMessagePushKey`，先去掉首尾空白与引号；`key=` 位于开头或紧跟 `?`、`&`、`;`（兼容 HTML 转义的 `&amp;`）之后时，取其后到 `&`、`#`、引号或空白之前的部分，再注入 qs 的 `key`。
    - 备选：generic 加表达式提取。否决原因：表达式里的提取逻辑无法单独做单元测试。lint 规则 `cred-class-field-authenticate-type-assertion` 只禁止类型断言，不禁止函数形式；`IAuthenticate` 的函数形式在 n8n-workflow 1.x 中即已支持。
  - 凭证测试使用声明式 `test`：POST `https://qyapi.weixin.qq.com/cgi-bin/webhook/send`，body 为 `{ msgtype: 'text', text: {} }`。有效 key 返回 44004（empty content），无效 key 返回 93000，两种情况都不会发出消息（已实测）。用一条 `responseSuccessBody` 规则把 93000 判为失败，提示应填写的 key 格式与来源。
    - 规则只覆盖 93000：45009 等其他 errcode 不能说明 key 无效，判为失败会误报。
- 命名：企业微信 v4.1.41 起把「群机器人」更名为「消息推送」，新版客户端群聊中已没有「添加群机器人」入口；同时智能机器人的 BotID、Secret、Token、EncodingAESKey 容易被误当作 key（验收中实际发生过）。因此凭证、资源、操作与提示统一使用「消息推送」，资源显示为「消息推送（原群机器人）」，保留旧名方便老用户识别。凭证名不使用 Webhook 一词，避免与 Trigger 的 n8n Webhook URL、智能机器人 URL 回调（官方文档也称 Webhook）混淆。内部标识同步改为 `wechatWorkMessagePushApi`、资源值 `messagePush`、操作值 `sendMessage`；企业微信功能尚未发布，没有兼容负担。
- 节点的 `credentials` 用 `displayOptions.show.resource` 切换：`messagePush` 资源对应消息推送凭证；`message`、`media`、`customer` 资源对应 API 凭证；`response` 资源不需要凭证。
- 消息推送的请求直接以 `wechatWorkMessagePushApi` 凭证鉴权，不走 `createHttpClient` 的 token 逻辑。

### D5 Trigger 响应方式
- 新增节点参数 `responseMode`，取值为 `immediate`（默认）或 `passive`。POST webhook 的 `responseMode` 使用表达式：`passive` 映射到 `responseNode`，其余映射到 `onReceived`。
- `immediate`：`webhook()` 验签解密成功后，自行 `res.status(200).send('')`，并返回 `{ noWebhookResponse: true, workflowData }`，避免 n8n 默认返回 `{"message":"Workflow was started"}`。
- `passive`：`webhook()` 只返回 `workflowData`，由「被动回复」操作调用 `sendResponse` 应答。
- 激活时校验：Trigger 声明 `webhookMethods.default`，`checkExists` 恒为 false，使 n8n 每次激活都调用 `create`；`create` 校验 Token 与 EncodingAESKey，不合规时抛出 NodeOperationError 让激活失败。只挂在 POST 的 `default` webhook 上，每次激活只校验一次。原因：配置错误若只在收到回调时暴露，n8n 只会向请求方返回笼统的 500 且不生成执行记录，用户看不到原因。
  - n8n 2.x 默认启用异步发布（`useWorkflowPublicationService`）：激活接口先返回 200，后台注册触发器时调用 `create`；校验失败后发布状态变为 `failed`，错误原因记入激活错误并显示在界面上，webhook 不会注册（已在 n8n 2.49.8 实测）。
- GET 验证请求始终是 `onReceived`，自行 send 明文后返回 `noWebhookResponse`。
- webhook path 从 `work` 改为 `wechat-work`，这时节点尚未发布，不存在兼容问题。
- 备选：POST 固定为 `responseNode`，immediate 模式也用 `noWebhookResponse` 提前应答。作为 D5 在真实 n8n 中验证失败时的后备方案。

### D6 被动回复不依赖凭证
- 加密被动回复需要 receiveid（即 corpid）。回调明文的 ToUserName 就是 corpid，因此「被动回复」默认把 FromUserName 设为 `{{$json.tousername}}`，并用这个值作为 receiveid 加密，不需要读取凭证。
- 上游 Trigger 按节点类型 `wechatWorkTrigger` 查找，从它的参数中读取 `token`、`aesKey`、`responseMode`。公众号是按显示名称查找的，用户改名后就会失效；企业微信这边不沿用这个做法。
- 多个输入 item 时只为第一个 item 调用 `sendResponse`。

### D7 回调 XML 解析
- 外层：从 n8n 预解析的 `body.xml.encrypt` 取得密文。
- 内层：在 Trigger 本地实现递归转换，不修改公众号使用的 `xml2obj` 语义。规则如下：
  - 元素只含 `_cdata` 时取字符串；
  - 只含 `_text` 时，是数字且为安全整数或有限小数则转为数值，否则保留字符串；
  - 含子元素时递归转为对象；
  - xml-js 产生的同名数组保留为数组；
  - 键名统一转小写。
- 备选：所有值都保留为字符串。否决原因：CreateTime、AgentID 这类字段作为数值更方便使用，而且和公众号 Trigger 的现有行为一致。

### D8 `WechatCrypto` 扩展
- 新增 `decryptMessage(text, aesKey)`，返回 `{ message, receiveId }`。现有的 `decrypt` 改为调用它并只返回 `message`，签名与行为都不变。
- 新增 aesKey 校验：必须是 43 个字符，且 base64 解码后为 32 字节。校验失败时抛出带说明的错误。
- 被动回复复用现有的 `encryptResponse(text, aesKey, token, receiveId)`。

### D9 消息推送自定义执行
`sendMessage`（位于 `actions/messagePush/`）实现自己的 `execute(ctx, i)`，各消息类型的处理如下：
- 图片：`getBinaryDataBuffer(i, field)` 取得 Buffer，超过 2MB 时直接报错；否则用 Node `crypto` 计算 md5，再转 base64。
- 文件和语音：填写了二进制字段时，先以 multipart（字段名 `media`）上传到 `/cgi-bin/webhook/upload_media?type=...`，再发送；只填了 media_id 时直接发送。企业微信规定 media_id 只能由上传它的那个消息推送使用，「素材管理」得到的 media_id 不能用于消息推送，参数说明中写明这一点。
- 模板卡片：用 `n8n-workflow` 的 `jsonParse` 解析，解析结果不是对象时报错。
- 图文：本地校验 1 到 8 篇。

### D10 返回全部
- 需要分页的操作在自己的模块中声明 `pagination: { itemsField, cursorParam, nextCursorField }`，由执行器统一循环，直到 `next_cursor` 为空。
- 返回全部开启时，每条记录作为一个 item 输出，都配对到同一个输入 item；关闭时只请求一页并原样输出。
- 任意一页报错时，整体按接口错误处理（见 spec）。

### D11 错误提示
执行器维护一张 errcode 提示表，只覆盖 spec 中点名的错误码：93000（消息推送 key 无效）、45009（消息推送限频）、48002（客户联系权限）、60020（可信 IP）。93000 与 45009 只在消息推送凭证的请求中生效。命中时把提示写进 `NodeApiError` 的 description，message 中保留原始 errcode 与 errmsg。

### D12 测试
- 在 `devDependencies` 中显式加入 `jest`（与现有 `ts-jest` 的 peer 范围匹配，使用 30.x），并新增 `"test": "jest"`。
- 源码统一使用相对路径导入，不再使用 `@utils`、`@nodes`、`@credentials` 路径别名，也不依赖 `tsc-alias`，以兼容 `n8n-node dev` 只运行 `tsc` 的构建方式；因此 `jest.config.js` 不需要 `moduleNameMapper`。
- 测试放在仓库根目录的 `test/`，不在 tsconfig 的 include 中，也不在 lint 范围内，因此不影响构建与发布。
- 加解密测试的密文，由测试内按企业微信方案独立拼装生成（random 16 + len 4 + msg + receiveid，PKCS#7 32 字节填充，AES-256-CBC，iv 取 key 前 16 字节），不调用被测代码的 `encrypt`，避免循环验证。
- 执行器测试使用最小化的伪造 `IExecuteFunctions`，覆盖逐项执行、errcode 报错、continueOnFail、40014/42001 重放一次、分页。

## Risks / Trade-offs

- [D5 的 `responseMode` 表达式和 `noWebhookResponse` 组合在当前 n8n 版本中的实际行为未经验证] → tasks 中安排在本地 n8n 实测两种模式。若行为不符，改用 D5 的后备方案，spec 不变。
- [被动回复模式下，工作流走到没有「被动回复」的分支时，n8n 的默认响应不受节点控制，企业微信可能会重试] → README 说明被动回复模式下每个分支都要以「被动回复」结束；默认使用立即返回模式。
- [企业微信 5 秒内未收到响应会重试，被动回复模式下慢工作流会被重复触发] → README 提示把耗时操作放到立即返回模式，再用应用消息主动推送结果。
- [新建的自建应用没有配置可信 IP 时，所有业务接口都返回 60020] → 凭证测试会暴露这个问题；D11 给出提示；README 写明配置步骤。
- [多个执行同时发现 token 临近过期，会并发刷新] → 不做跨执行加锁。gettoken 频率限制宽松，并且每个请求只重放一次，影响可控。
- [D1 修改的是公众号也在使用的 `HttpRequest`] → 只改变实例生命周期，不改变请求参数。tasks 中安排一次公众号操作的回归验证。
- [返回全部一次性把所有记录放进内存] → 单页上限遵循接口限制；客户群规模的数据量可以接受。

## Migration Plan

- 企业微信节点和凭证尚未发布，不需要数据迁移；公众号节点的行为不变。
- 发布：不在分支上手动改版本号。合并到 main 后，`publish.yml` 用 `scripts/update-version.js` 按 `feat` 提交自动执行 `npm version minor`，从 1.0.6 升到 1.1.0；手动修改会导致 CI 再升一次，变成 1.2.0。因此合并进 main 的提交主题必须以 `feat` 开头。
- 回滚：npm 上回退到 1.0.6 即可。删除企业微信节点不影响公众号工作流。

## Open Questions

（无）

已决定：
- 消息推送的 @ 成员是否产生提醒：开发文档列出了 `mentioned_list`、`mentioned_mobile_list`，帮助中心却写着"暂不支持通过「消息推送」@成员"。用户实测用 `mentioned_list` @ 成员能收到提醒，帮助中心的说法已过时，两个 @ 字段的说明保持「填写 @all 提醒群内所有人；不填则不提醒」不变（tasks 8.9）。内容中的 `<@userid>` 写法未实测，说明中不写。
