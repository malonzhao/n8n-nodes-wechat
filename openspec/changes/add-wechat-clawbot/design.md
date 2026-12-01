# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/clawbot/*` 与 `specs/ui-copy`。与实现方式相关的现状与约束：

- 协议依据：npm 包 `@tencent-weixin/openclaw-weixin` 2.4.10 的源码（`src/api/api.ts`、`src/api/types.ts`、`src/auth/login-qr.ts`、`src/monitor/monitor.ts`、`src/messaging/send.ts`），以及 GitHub 主干上的 `docs/protocol_zh_CN.md`。协议文档自己声明"客户端类型和行为不能代表完整的服务端契约"，所以凡是只能靠观察确认的行为，都放进 D12 的实测项。
- iLink 只支持拉取：`getupdates` 长轮询，服务端最多挂起约 35 秒，返回 `get_updates_buf` 游标。没有回调推送，所以无法沿用本仓库 Trigger 用 `webhook()` 的约定。
- 服务端按 `base_info.channel_version` 的前三段识别插件版本，高于最大支持版本时记为 0.0.0，低于最小支持版本时按不支持处理。其他宿主应写成 `<插件版本>/<宿主标识>`。
- `utils/WechatExecutor.ts` 的静态鉴权分支用 `httpRequestWithAuthentication` 加 `json: true`，只读取 `errcode`，基础地址是配置里写死的字符串。iLink 的业务错误在 `ret` 字段，基础地址来自扫码结果，消息 ID 是 uint64，三点都不满足。
- n8n-workflow 1.120.37 已确认存在：`ITriggerResponse.closeFunction` / `manualTriggerFunction`，`ITriggerFunctions.emit` / `emitError`，`IHttpRequestOptions.timeout` / `abortSignal`，`FunctionsBase.getWorkflowStaticData`。本地没有 n8n 核心源码，`emit` 时静态数据是否写回数据库要实测（D12 第 5 项）。
- `utils/PassiveReply.ts` 已有 `findUniqueUpstreamTrigger`，通过 `getParentNodes` 找上游唯一的 Trigger。

## Goals / Non-Goals

**Goals:**

- 新平台的取参、请求、错误判定与逐项执行走共用执行器；对执行器只做向后兼容的扩展，公众号与企业微信的现有测试不改即可通过。
- 不新增运行时依赖：随机数、base64 和 JSON 无损解析都用 Node 内置能力或自写的小函数实现。
- 「Trigger → AI Agent → 发送文本消息」这条链路的发送节点只需要填文本。
- 协议层（请求头、版本编码、无损解析、错误码读取）与 Trigger 循环都能脱离 n8n 运行时做单元测试。

**Non-Goals:**

- 不实现官方插件的本地能力：引用消息 SQLite 缓存、Markdown 过滤、斜杠命令、配对白名单、多账号管理。
- 不做同一凭证多个 Trigger 之间的协调或加锁，只在说明和文档中提示。
- 不缓存 `typing_ticket`，也不做 `getconfig` 的失败退避缓存（见 D9）。
- 不处理媒体的上传与下载，那是 `add-wechat-clawbot-media` 的范围。

## Decisions

### D1 目录与命名

```
credentials/WechatClawBotApi.credentials.ts      name: wechatClawBotApi，displayName: Wechat ClawBot API
nodes/WechatClawBot/
  WechatClawBot.node.ts                          name: wechatClawBot，displayName: Wechat ClawBot
  WechatClawBotTrigger.node.ts                   name: wechatClawBotTrigger，displayName: Wechat ClawBot Trigger
  WechatClawBot.type.ts                          NodeMap：login、message
  GenericFunctions.ts                            协议层常量与函数、ERRCODE_HINTS、执行器实例
  actions/login/{index,getLoginQrcode,getQrcodeStatus}.operation.ts
  actions/message/{index,sendText,setTyping,sendToolCallProgress}.operation.ts
  WechatClawBot.svg
```

资源取值为 `login`、`message`，操作取值与文件名一致。这些 `name` 与 `value` 一经发布就不能修改，所以要在本变更中定稿。

### D2 iLink 协议层

放在 `nodes/WechatClawBot/GenericFunctions.ts`：

- 常量：`DEFAULT_BASE_URL = https://ilinkai.weixin.qq.com`（登录接口固定用这个地址）、`ILINK_APP_ID = 'bot'`、`DEFAULT_CHANNEL_VERSION`、`DEFAULT_BOT_AGENT`（取值见 D11）。
- `encodeClientVersion(channelVersion)`：取开头的 `主.次.修订`（允许前缀 v/V），编码为 `(major<<16)|(minor<<8)|patch` 的十进制字符串；无法识别时为 `0`。
- `buildIlinkHeaders(credentials?)`：生成 `iLink-App-Id`、`iLink-App-ClientVersion`。需要鉴权时再加 `AuthorizationType` 与随机 `X-WECHAT-UIN`（`crypto.randomBytes(4).readUInt32BE` 转成十进制字符串后再 base64）。`Authorization` 由凭证的 `authenticate` 注入。
- `withBaseInfo(body, credentials)`：在请求体中合并 `base_info`。
- `parseIlinkJson(text)`：逐字符扫描 JSON 文本，只把对象键为 `message_id`、`msg_id`、`svr_id` 的裸数字加上引号，再交给 `JSON.parse`，字符串内部的内容不受影响。按官方插件的思路自行实现，不复制其代码。
- `readIlinkErrcode(data)`：`ret` 存在且不为 0 时返回 `ret`，否则返回不为 0 的 `errcode`，两者都没有时返回 `undefined`。
- `ERRCODE_HINTS`：登记 -14（重新扫码，更新 `Bot令牌(bot_token)`）、-2（参数缺失或无效；主动发送时让用户先给 ClawBot 发一条消息）、-4（无法获取输入状态凭据，让用户先给 ClawBot 发一条消息），依据见 D12 实测记录。

### D3 共用执行器扩展

`WechatExecutorConfig` 新增一个可选字段 `protocol`，只对 `staticAuthCredentials` 中的凭证生效：

```
protocol?: {
  resolveBaseURL(ctx, credentialType): Promise<string>        // 读取凭证中的 baseurl
  prepareRequest(ctx, options, credentialType): Promise<IHttpRequestOptions>
                                                               // 加 iLink 请求头与 base_info，执行器以 encoding: 'arraybuffer' 取回原始字节
  parseBody(text): IDataObject                                 // parseIlinkJson，执行器先把响应统一转成文本，空响应视为 {}
  readErrcode(data): number | undefined                        // readIlinkErrcode
  describeError(data): string                                  // 'ret=-14，errcode=-14'，用于错误信息
}
```

`protocol` 未配置时，`request` 与 `assertErrcode` 走现有代码路径，不改变公众号与企业微信的行为。字段形状实现时可以微调，但必须全部可选，且现有测试一个都不改。

- 备选一：ClawBot 自写执行器。否决原因：项目规则要求共用执行器；逐项执行、`continueOnFail`、`pairedItem` 的逻辑会出现两份。
- 备选二：把 `baseURL` 的类型改为字符串或函数。否决原因：会改变已有字段的语义，违反 `utils/*` 只做向后兼容扩展的约定。

### D4 凭证与凭证测试

- 字段按 spec。`baseurl` 提示写明：扫码结果返回的地址与默认地址不同时，以扫码结果为准。
- `authenticate`（generic）：请求头 `Authorization: =Bearer {{$credentials.bot_token}}`。
- 凭证测试用声明式 `test`：首选 `POST {{$credentials.baseurl}}/ilink/bot/getconfig`，请求体带 `ilink_user_id` 与固定的 `base_info`。声明式请求生成不了随机值，所以请求头中的 `X-WECHAT-UIN` 用固定值。用 `rules` 的 `responseSuccessBody` 把 `errcode: -14` 判为失败，并提示重新扫码；其他返回（包括有效令牌下的 `ret` -4、-2）都视为令牌可用。实测结论见 D12 第 6 项。
- 备选：`getupdates`。否决原因：会收走消息，导致 Trigger 漏收。

### D5 登录资源

- 两个操作都用 `execute(ctx, itemIndex)`，因为这个资源不要求凭证，也不走执行器的鉴权分支。请求通过 `helpers.httpRequest` 发出，请求头用 `buildIlinkHeaders()` 中不含鉴权的部分，版本号用默认值。
- 「获取登录二维码」：`POST /ilink/bot/get_bot_qrcode?bot_type=3`，请求体 `{ local_token_list: [] }`；开启「要求数字校验」时再加 `bot_spam_business_data`。`local_token_list` 固定为空，因为节点不保存历史令牌。代价是服务端无法据此判断已绑定，最多只是不返回 `binded_redirect`。
- 「查询扫码状态」：`GET /ilink/bot/get_qrcode_status?qrcode=…[&verify_code=…]`，客户端超时设为 40 秒，超时后输出 `{ status: 'wait' }`；填写了轮询地址时改发往 `https://<redirect_host>`。
- 二维码怎么展示取决于 D12 第 1 项。可以在浏览器里直接打开时，提示中写「用浏览器打开 qrcode_img_content 后用微信扫码」。不能打开时停下来，与用户确认是否引入二维码生成库（新增依赖需要先问）。无论哪种情况都不使用第三方渲染服务（spec「二维码内容不外传」）：拿到 `qrcode` 的第三方可以在用户确认后抢先轮询，从而取得 bot_token。

### D6 Trigger 用 `trigger()` 长轮询

```
trigger():
  ctrl = new AbortController()
  if mode != manual: notifyStart()            # 失败只记日志
  loop (until ctrl.aborted):
    if pausedUntil[credentialId] > now: sleep(pausedUntil - now, signal); continue
    resp = getupdates(buf, timeout = nextTimeout + 5s, signal = ctrl.signal)
      超时 -> 视为空结果
    err = readIlinkErrcode(resp)
    if err == -14: pausedUntil[credentialId] = now + 1h; emitError(NodeApiError + 提示); continue
    if err:        failures++; sleep(failures >= 3 ? 30s : 2s, signal); continue
    failures = 0; nextTimeout = resp.longpolling_timeout_ms || 35s
    if resp.get_updates_buf: staticData.node.get_updates_buf = resp.get_updates_buf
    for msg in resp.msgs:
      skip message_type == 2；skip 不在「消息类型」里的
      cacheContextToken(msg)                   # D7
      emit([[{ json: msg }]])
  closeFunction: ctrl.abort(); if mode != manual: notifyStop()（超时 10s，失败只记日志）
```

- 令牌失效的暂停状态记在进程内的 `Map<credentialId, { pausedUntil, tokenHash }>` 中，不放在 Trigger 实例里；`tokenHash` 是失效 bot_token 的 sha256，每次判断时与当前凭证比对，令牌已更换就清除暂停，避免用户更新凭证后仍要等一小时。原因：n8n 收到 `emitError` 后会移除该工作流的 Trigger（调用 `closeFunction`）、登记激活错误、执行错误工作流，并在 1 秒后排队重新激活（本机 n8n 2.49.9 `active-workflow-manager.js` 已确认）。所以循环在每次请求前先检查该凭证是否处于暂停期，是则 `sleep` 到期再请求；返回 -14 时先写入 `pausedUntil = now + 1h` 再 `emitError`。这样 n8n 重新激活出的新实例会继续等待，一小时内只报告一次错误、不再请求接口。n8n 重启后暂停状态丢失，会立即重试一次。
- 循环在 `trigger()` 返回后异步运行，`trigger()` 本身立即返回 `closeFunction`，保证激活不被阻塞。
- 循环中的请求用 `helpers.httpRequest`，由节点从 `getCredentials` 读出 bot_token 自行附加 `Authorization` 请求头，不用 `httpRequestWithAuthentication`。原因：n8n 2.x 的表达式引擎只在激活期间（调用 `trigger()` 时）为该工作流持有隔离上下文，`trigger()` 返回后即释放；`httpRequestWithAuthentication` 每次都要求值凭证 `authenticate` 中的 `={{...}}` 表达式，后台循环里会报 `No bridge acquired for this context`（本地 n8n 2.49.9 实测）。读取凭证本身不涉及表达式求值。同理，节点参数只在 `trigger()` 中同步读取一次。
- 网络异常（含 DNS、TLS）与非 0 的 `ret` 走同一套退避；`sleep` 监听 abort 信号，所以停用可以立即完成。
- 手动测试模式下不发上下线通知，避免影响正式运行的在线状态；收到第一条消息后 `emit`，由 n8n 关闭 Trigger。
- 每次只取 `item_list[0].type` 来判断消息类型。官方插件每条消息只有一个内容项；出现多个时以第一个为准，原始 `item_list` 照样完整输出。
- 备选一：`poll()`。否决原因：最短间隔 1 分钟，每次轮询还要挂起 35 秒，对话延迟太大。
- 备选二：`webhook()`。否决原因：服务端没有推送。

### D7 接收方与上下文令牌的取值

- 缓存结构：`getWorkflowStaticData('global').clawbot[credentialId][from_user_id] = { context_token, updatedAt }`，其中 `credentialId` 取自 `getNode().credentials.wechatClawBotApi.id`。每个凭证最多保留最近 50 个用户，超出时淘汰最早的。
- 发送类操作留空时的查找顺序按 spec。上游 Trigger 用与 `findUniqueUpstreamTrigger` 相同的方式查找（类型为 `wechatClawBotTrigger`、唯一），再通过 `evaluateExpression('{{ $("<节点名>").first().json }}', i)` 读出本次执行中的那条消息。一次执行只有一条消息，所以 `first()` 不受中间节点 pairedItem 断链的影响。
- 不能只靠缓存的原因：n8n 写回静态数据与启动执行是异步的，执行开始时加载的快照可能还是上一条消息的令牌。
- 备选：把参数默认值设为表达式 `{{$json.context_token}}`。否决原因：经过 AI Agent 后 `$json` 已经不是 Trigger 的输出了。

### D8 长文本拆分

按 Unicode 码点（`Array.from(text)`）每 4000 个切一段，依次发送并逐段输出。上限 4000 取自官方插件的 `textChunkLimit`，服务端的真实上限未知。有任何一段失败时整个 item 视为失败；已经发出的段不会撤回，这一点写进提示与文档。

### D9 设置输入状态

每次执行都先 `getconfig(ilink_user_id, context_token?)` 取 `typing_ticket`，再调用 `sendtyping`，属于不是单个 HTTP 请求的流程，所以用 `execute`。不缓存 ticket：从操作节点写静态数据，只在部分执行模式下会被持久化；多一次轻量请求的代价可以接受。

### D10 工具调用进度

请求体与官方插件 `reply-progress-sender` 一致：`item_list` 中只有一项，开始时为 `{ type: 11, create_time_ms, is_completed: false, tool_call_start_item }`，结束时为 `{ type: 12, create_time_ms, is_completed: true, tool_call_result_item }`；`message_state` 为 2；`run_id` 来自选项。单个请求，用 `buildRequest`。

### D11 版本声明默认值

- `DEFAULT_CHANNEL_VERSION = '2.4.10/n8n-nodes-wechat'`：前三段取实测时 npm 上最新的官方插件版本，后缀标明本包，符合协议文档对其他宿主的要求。
- `DEFAULT_BOT_AGENT = 'n8n-nodes-wechat/1'`：符合 UA 语法，只用于观测。
- 两者都可以在凭证中覆盖，腾讯调高最低支持版本时，用户不必等新版本发布就能自己改。

### D12 实测项与退路

这些放在 tasks 第 0 组，结论写回本节。

| #   | 实测内容                                                  | 预期           | 不符时的退路                                                        |
| --- | --------------------------------------------------------- | -------------- | ------------------------------------------------------------------- |
| 1   | `qrcode_img_content` 能否在浏览器打开显示二维码           | 能             | 停下与用户确认是否引入二维码库（新增依赖）                          |
| 2   | 游标为空或过期时，服务端是否重发历史消息                  | 不重发         | 只在文档中说明重启后的表现，不改设计                                |
| 3   | 不带上下文令牌、或令牌超过 24 小时时发送的结果与错误码    | 拒绝，`ret` -2 | 按实测错误码补充 `ERRCODE_HINTS`；如果能直接送达，在文档中说明      |
| 4   | 同一微信号为 n8n 再扫一次码，原来绑定的 OpenClaw 是否失效 | 未知           | 写进文档的已知问题                                                  |
| 5   | `trigger()` 模式下 `emit` 是否把静态数据写回数据库        | 会             | 先改 spec：去掉缓存这一级，主动发送改为必须手填上下文令牌；再改代码 |
| 6   | `getconfig` 能否区分令牌有效与失效、能否接受固定的 UIN    | 能             | 换其他无副作用的接口；都不行时先改 spec 的凭证测试要求              |
| 7   | 服务端是否接受 `2.4.10/n8n-nodes-wechat`                  | 接受           | 改为纯 `2.4.10`，本包的标识只放在 `bot_agent` 里                    |
| 8   | 工具调用进度消息在微信里如何显示                          | 正常显示       | 不显示或被拒绝时，先改 spec 移除该操作                              |
| 9   | 正式运行时再点测试 Trigger，消息如何分配                  | 被分走         | 只在文档中说明                                                      |

实测记录（2026-12-01，脚本在 `.tmp/regression/clawbot/`，记录中不含令牌与用户标识）：

- 第 1 项：符合预期。`qrcode_img_content` 是 `https://liteapp.weixin.qq.com/q/<短码>?qrcode=<qrcode>&bot_type=3` 形式的链接，桌面浏览器打开后显示腾讯页面「请使用「微信」扫码打开」与二维码，扫码确认后得到 `confirmed`，不需要二维码库。另外观察到：二维码约 2 分钟过期；`get_qrcode_status` 每次挂起约 30 秒后返回 `wait`；响应都带 `ret: 0`；`confirmed` 的字段为 `bot_token`、`ilink_bot_id`、`baseurl`、`ilink_user_id`、`ret`、`status`，`baseurl` 与默认地址相同。
- 第 6 项：符合预期，但失效时的字段是 `errcode` 而非 `ret`。伪造令牌、空令牌一律返回 `{"errcode":-14,"errmsg":"session timeout"}`；有效令牌在用户尚未发消息时返回 `{"ret":-4,"errmsg":"GetTypingTicket rpc failed"}`，不带 `ilink_user_id` 时返回 `{"ret":-2,"errmsg":"ilink_user_id required"}`；固定的 `X-WECHAT-UIN` 被接受；HTTP 状态码均为 200。据此 D4 改为按 `errcode: -14` 判定失败。
- 第 7 项：符合预期。`getconfig` 与 `getupdates` 不校验版本，`2.4.10/n8n-nodes-wechat`、`2.4.10`、`1.0.0`、`9.9.9/n8n-nodes-wechat`、`abc` 都被正常处理（`getupdates` 均进入挂起）；`sendmessage` 以 `2.4.10/n8n-nodes-wechat`、`2.4.10`、`1.0.0` 发出的文本都送达。默认值保持 D11 不变。
- 第 2 项：符合预期。收到消息并保存游标后，以空游标再次调用 `getupdates`，约 18 秒后返回 0 条消息，没有重发已收取的消息。
- 第 3 项：与预期不同，按退路处理。用户刚给 bot 发过消息时，不带上下文令牌发送的文本照常送达；重新扫码得到新的 bot、用户尚未给新 bot 发过消息时，不带上下文令牌发送返回 `{"message_id":"…"}`（HTTP 200），但微信里没有收到。也就是服务端不报错、静默丢弃。据此修改 spec `clawbot/outbound`「没有可用令牌」场景，要求在 `上下文令牌(context_token)` 的提示与文档中说明；令牌超过 24 小时的情况未能在本次实测中验证，写入文档的已知问题。本次观察到的错误码：-2 为参数缺失（`{"ret":-2,"errmsg":"ilink_user_id required"}`），-4 为用户未与 bot 互动时取不到输入状态凭据（`{"ret":-4,"errmsg":"GetTypingTicket rpc failed"}`），已登记到 D2 的 `ERRCODE_HINTS`。其他响应形态：文本发送成功时只返回 `message_id`，没有 `ret`；工具调用进度发送成功时响应体为空字符串；`getconfig` 成功时返回 `{"ret":0,"typing_ticket":"…"}`（带不带上下文令牌都可以），`sendtyping` 成功时返回 `{"ret":0}`。
- 第 8 项：符合预期。开始、结束（成功、失败）两种进度消息在微信里正常显示，与同一 `run_id` 的文本回复一起出现；「设置输入状态」的正在输入提示也正常显示。
- 第 4 项：已实测（用户同意）。该微信号原先绑定 OpenClaw，为 n8n 扫码确认后，OpenClaw 的绑定失效。再为 n8n 扫一次码，得到新的 `bot_token` 与新的 `ilink_bot_id`（`ilink_user_id` 与 `baseurl` 不变），第一次的令牌立即失效，`getconfig` 与 `sendmessage` 都返回 `{"errcode":-14,"errmsg":"session timeout"}`。结论：同一微信号同一时间只能绑定一个 ClawBot 宿主，重新扫码会使之前的令牌失效。写入文档的已知问题。
- 收到的用户消息结构：`seq`、`message_id`（uint64，按字符串输出）、`from_user_id`、`to_user_id`、`client_id`、`create_time_ms`、`update_time_ms`、`delete_time_ms`、`session_id`、`group_id`、`message_type`（1）、`message_state`（2）、`item_list`、`context_token`、`root_id`、`parent_id`；文本项为 `{ type: 1, create_time_ms, update_time_ms, is_completed, msg_id: "v1:…", button_item_list, at_bot_username_list, text_item: { text } }`。
- 附带观察：首次以空游标调用 `getupdates`，约 18 秒后返回 0 条消息，响应只有 `sync_buf`（已废弃字段）与新的 `get_updates_buf`，没有 `ret` 与 `longpolling_timeout_ms`；之后每次空闲挂起约 18 秒。

本地 n8n 2.49.9 实测（任务 4.5，工作流「ClawBot 对话链路（实测）」）：

- n8n 运行时约束：Trigger 后台循环最初用 `httpRequestWithAuthentication`，激活后每次请求都报 `No bridge acquired for this context`。原因是 n8n 2.x 的表达式引擎只在调用 `trigger()` 期间持有隔离上下文，而 `authenticate` 的 `={{...}}` 需要求值。改为 `helpers.httpRequest` 并由节点附加 `Authorization` 后恢复正常，见 D6。
- 第 2 项补充：新绑定的 bot 之前从未被拉取过的消息，在以空游标首次调用时会被下发（修复前用户发出的 3 条消息在修复后的首次长轮询中被收到）；已被拉取过的消息不会因游标置空而重发。
- 第 5 项：符合预期。`emit` 后游标写入节点静态数据、上下文令牌写入全局静态数据；重启 n8n 前后静态数据一致，重启后从已存游标继续，没有重复触发。
- 文本、语音（`item_list[0].type` 为 3，`voice_item.text` 为转写文本）都能触发；「设置输入状态 → 发送文本消息 → 取消输入」在接收方与上下文令牌都留空时送达；9000 个字符的回复拆成 3 条送达。
- 停用耗时约 43 毫秒，激活约 92 毫秒，上下线通知没有失败日志。
- 第 9 项：与预期不同。正式运行期间在编辑器里测试 Trigger，用户发送的第一条消息被手动测试与正式运行**各收到一次**（两者用同一游标长轮询），手动测试结束后的第二条只进入正式运行。也就是消息会被重复处理而不是被分走。据此把 spec `clawbot/inbound`「手动测试」与 Trigger 说明改为「同一条消息可能被重复处理」；多个不同工作流同时收取的情况未实测。

整条链路验收（任务 6.3，本地 n8n 2.49.9，工作流「ClawBot 登录（实测）」「ClawBot 对话链路（实测）」保留且后者保持激活）：

| 项目                                                                | 结果                                                                                                            |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 按 `docs/clawbot.md`「扫码绑定」在 n8n 中扫码、新建凭证并测试       | 通过：二维码约 2 分钟过期时节点原样输出 `expired`；重新获取后 `confirmed`，凭证测试返回 Connection successful   |
| 「Wechat ClawBot Trigger → 设置输入状态 → 发送文本消息 → 取消输入」 | 通过：接收方与上下文令牌都留空，文本、语音消息的回复都在微信中收到，并显示正在输入                              |
| 超过 4000 字的回复                                                  | 通过：9000 个字符拆成 3 条依次送达                                                                              |
| 同一工作流中定时触发器主动发送                                      | 通过：接收方与上下文令牌留空，取凭证的扫码用户与 Trigger 缓存的上下文令牌，消息送达                             |
| 填入失效令牌时测试凭证                                              | 通过：测试失败，提示「凭证测试失败：errcode=-14，令牌已失效。请在 Wechat ClawBot 节点「登录」资源中重新扫码……」 |

### D13 项目规则调整

`CLAUDE.md` 修改：

- 「节点实现」：「触发器用 programmatic 的 `webhook()`」后面补一句：服务端只支持拉取时用 `trigger()` 长轮询，并在 `closeFunction` 中中断请求。
- 「节点实现」第一条：共用执行器的列表加上 ClawBot，说明错误判定看 `ret`/`errcode`、没有 token 重放。
- 「结构」：`nodes/` 下加 `WechatClawBot`，`utils/WechatExecutor.ts` 的说明改为三组节点共用。
- 「凭证」：「需要先换取 token 的用 `preAuthentication`」后补一句：令牌只能通过扫码取得时，由操作节点输出，用户自己填入凭证。

## Risks / Trade-offs

- [协议不是公开的开放平台接口，腾讯可以随时调整或终止] → 版本声明可以在凭证中覆盖；README 的「兼容性」与 `docs/clawbot.md` 写明依据和风险；错误提示带上原始 `ret`/`errmsg`，方便排查。
- [bot_token 失效后只能人工重新扫码] → Trigger 用 `emitError` 交给 n8n 的错误工作流告警；文档给出重新扫码的步骤。
- [「查询扫码状态」的输出含明文 bot_token，会留在执行记录里] → 提示中建议复制后删除该次执行记录，文档建议把登录流程放在单独的手动工作流里。
- [上下文令牌明文存在工作流静态数据里] → 单独拿到它没有用，发送还需要 bot_token；只保留最近 50 个用户。
- [同一凭证有多个消费者时同一条消息被重复处理（D12 第 9 项实测）] → Trigger 说明与文档提示一个凭证只配一个 Trigger。
- [24 小时窗口限制了主动发送] → 文档写明前提；失败时的错误提示引导用户先发一条消息。
- [执行器扩展可能影响已有节点] → `protocol` 全部可选；公众号与企业微信的现有单元测试不改，必须全部通过。
- [官方插件和协议还在快速迭代] → 默认值所依据的插件版本写进 `docs/clawbot.md`；升级时对照官方的 CHANGELOG 复核。

## Migration Plan

只新增节点与凭证，已有工作流不受影响，不需要迁移。回滚时从 `package.json` 中移除新节点与凭证的登记，并撤回执行器的可选扩展；公众号与企业微信不受影响。
