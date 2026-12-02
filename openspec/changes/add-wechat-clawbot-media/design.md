# Design

## Context

动机见 proposal.md - Why，行为契约见 `specs/clawbot/media` 与 `specs/clawbot/inbound`。与实现方式相关的现状与约束：

- 协议依据：官方插件 `@tencent-weixin/openclaw-weixin` 2.4.10 的 `src/cdn/*`、`src/media/media-download.ts`、`src/messaging/process-message.ts`、`src/messaging/send.ts`、`src/messaging/send-media.ts`，以及协议文档的「CDN 媒体流程」。`add-wechat-clawbot` 的实测只覆盖了文本与语音转写，媒体消息的真实结构、CDN 的实际行为都还没有实测，放进 D9。
- 归档变更的实测结论（见 `openspec/changes/archive/2026-12-01-add-wechat-clawbot/design.md` D12）中与本变更有关的：
  - Trigger 的后台循环里不能用 `httpRequestWithAuthentication`，n8n 2.x 会报 `No bridge acquired for this context`，只能用 `helpers.httpRequest`。
  - 手动测试与正式运行用同一个游标长轮询时，同一条消息被两边各收到一次。这说明游标没有推进时消息会重新下发，但没有专门验证过，见 D9 第 7 项。
  - 发送成功时 `sendmessage` 只返回 `message_id`，没有 `ret`。
- n8n 2.49.9 源码中确认的行为：
  - Trigger 每次调用 `emit` 都会把工作流静态数据写回数据库；激活流程结束时也会写一次。
  - 二进制数据默认存放在文件系统（队列模式下为数据库），n8n 1.x 默认在内存。
  - `prepareBinaryData` 没有收到 MIME 类型时，先按文件名的扩展名查，再按内容识别；文件名原样使用，不会补扩展名。
  - `emit` 内部先发起静态数据落库，再读取工作流并创建执行，两步都是异步的，之间没有事务。
  - `emit` 有第四个参数 `deduplicationKey`：它写入执行记录的同名列（`varchar(255)`，全库唯一索引），与创建执行在同一个事务里；重复时 n8n 记一条警告日志并跳过，不创建执行。这个参数在 `n8n-workflow` 2.49.7 的 `ITriggerFunctions` 类型里，锁定的 1.120.37 里没有。
  - 自带的 IMAP Trigger 就是在 `trigger()` 的后台回调里调用 `prepareBinaryData` 再 `emit`，并用顶层开关加条件显示的从属字段控制附件下载。
- 现有代码：Trigger 的 `dispatchUpdates` 是同步函数，先把游标写进静态数据，再逐条 `emit`；发送类操作共用 `actions/message/outbound.ts`（`buildMessageBody`、接收方与上下文令牌选项）与 `recipient.ts`（`resolveTarget`）。

## Goals / Non-Goals

**Goals:**

- 加解密、密钥解析、CDN 地址构造、限量下载与上传重试集中在一个模块里，Trigger 与操作共用，并能脱离 n8n 运行时做单元测试。
- 「下载媒体」关闭时，Trigger 的请求与输出和现在完全一样。
- 下载不扩大丢消息的窗口，也不产生重复：停用、重启或崩溃打断下载时，这批消息能被重新收取，已经触发过的不再触发。
- 只有排在媒体后面的消息才等待下载，卡死的连接不长时间阻塞收取。
- 「Trigger（下载媒体）→ AI Agent」与「… → 发送媒体消息」两条链路都不需要用户填写接收方、上下文令牌或密钥。

**Non-Goals:**

- 不落盘，不做边下载边解密：密文收齐后一次解密，下载和解密期间内存占用约为文件大小的 2 倍。
- 不做下载并发：一批消息按顺序逐条下载。
- 不改 `utils/WechatExecutor.ts`。

## Decisions

### D1 模块划分

```
nodes/WechatClawBot/Media.ts                         加解密、密钥解析、CDN 地址、限量下载、上传
nodes/WechatClawBot/actions/message/sendMedia.operation.ts
nodes/WechatClawBot/WechatClawBotTrigger.node.ts     新增参数，批次处理改为异步
test/helpers/clawbotMedia.ts                         独立构造密文与媒体消息样本
```

`Media.ts` 只在 ClawBot 内使用，放在节点目录而不是 `utils/`。其中发请求的函数接收一个 `httpRequest` 函数与可选的 `AbortSignal`，Trigger 传 `this.helpers.httpRequest`，操作传 `ctx.helpers.httpRequest`，两边都不经过凭证鉴权，满足 spec「CDN 请求不携带 bot_token」。

### D2 加解密与密钥

- `aes-128-ecb`，Node `crypto` 的默认填充即 PKCS#7。密文大小为 `ceil((n + 1) / 16) * 16`。
- `parseAesKey(aes_key)`：base64 解码后为 16 字节时直接使用；为 32 字节且是十六进制 ASCII 时按十六进制再解一次；其他情况报「密钥格式无法识别」，不在错误信息与日志中输出密钥。
- 入站图片：`image_item.aeskey`（十六进制）优先，其次 `media.aes_key`，都没有时不解密。语音、文件、视频没有 `media.aes_key` 时按失败处理（官方插件直接跳过）。
- 出站：随机生成 16 字节密钥与 16 字节 `filekey`（十六进制）；`getuploadurl` 的 `aeskey` 传十六进制字符串；消息里的 `media.aes_key` 传「十六进制字符串的 base64」，`encrypt_type` 为 1，与官方插件一致。

### D3 CDN 地址

- 常量 `DEFAULT_CDN_BASE_URL = 'https://novac2c.cdn.weixin.qq.com/c2c'`。
- 下载：`full_url` 优先，否则 `<cdn>/download?encrypted_query_param=<编码后的 encrypt_query_param>`。上传：`upload_full_url` 优先，否则 `<cdn>/upload?encrypted_query_param=<编码后的 upload_param>&filekey=<filekey>`。
- 发请求前检查协议为 `https:`，否则按失败处理；请求设 `disableFollowRedirect`，3xx 按 CDN 返回错误处理，避免被重定向到非 HTTPS 地址。
- 不做成凭证字段或节点参数。腾讯更换 CDN 域名时服务端会下发完整地址；确实需要时以后再加可选字段也是向后兼容的。
  - 备选：凭证增加「CDN 地址」。否决原因：多数用户用不到，还要多一次 README 与凭证测试的变更。

### D4 Trigger 下载

**参数**：顶层开关 `downloadMedia`（下载媒体，默认 false），以及只在它开启时显示的 `binaryPropertyName`（二进制字段，默认 `data`）与 `maxFileSize`（文件大小上限，MB，默认 100，与官方插件入站上限一致）。

- 备选：三个参数都放进「选项」集合。否决原因：集合里的字段不能互相控制显示，用户要分三次添加，后两个在没开下载时也能加；n8n 自带的 IMAP Trigger 用的也是顶层开关加从属字段。

**选取媒体项**：消息通过类型过滤后，取 `item_list` 中第一个类型为图片、语音、文件、视频的内容项；没有时不下载，也不记失败。`ref_msg` 中被引用的内容不下载（D9 第 8 项实测引用内容只有消息 ID）。「消息类型」过滤仍按 `item_list[0].type` 判断，不改。

**批次处理顺序**：`dispatchUpdates` 改为异步。节点静态数据新增 `recent_message_ids`，保存最近触发过的 100 个 `message_id`，超出时淘汰最早的。

```
candidates = 同步筛选：跳过 bot 消息 -> 缓存上下文令牌 -> 类型过滤 -> 跳过 message_id 已在 recent_message_ids 中的
candidates 为空 -> 写游标，结束
for msg in candidates（按顺序）:
  需要下载 -> 下载；期间 signal 中止 -> 直接返回，不写游标
  msg 是最后一条 -> 把这次返回的非空 get_updates_buf 写进节点静态数据
  把 msg.message_id 记入 recent_message_ids
  emit(msg)
```

- n8n 在每次 `emit` 时把整份静态数据落库。前面的消息 `emit` 时落库的是「旧游标加已触发的 ID」，最后一条 `emit` 时落库的是「新游标加已触发的 ID」。任何时刻被打断，落库的状态都自洽：游标没推进时这批消息重新下发，已触发的按 ID 跳过。
- 游标在最后一条 `emit` 之前写入，而不是全部 `emit` 之后。`emit` 之后再写的内容要等到下一次 `emit` 才会落库。
- `recent_message_ids` 不随游标推进清空，只按数量淘汰，这样游标与 ID 记录哪个先落库都不会造成重复。消息没有 `message_id` 时不参与去重。
- 手动测试模式不读也不写 `recent_message_ids`，与 spec `clawbot/inbound`「手动测试」一致：正式运行已经处理过的消息，手动测试照常输出。
- 同一批内的 ID 过滤在循环开始前一次完成，同一批里 `message_id` 重复的消息不会被 ID 记录过滤；在支持去重键的 n8n 版本上，后一条因去重键相同而被 n8n 跳过。
- 关闭「下载媒体」时循环里没有等待，整批在同一个事件循环内处理完，请求与输出和现在相同。
- 备选一：保持现在的顺序（先写游标，再逐条下载、逐条 `emit`）。否决原因：一批里前面的消息 `emit` 后游标就落库了，这时停用或重启会丢掉还在下载的消息。
- 备选二：整批下载完再写游标、再逐条 `emit`，不记 ID。否决原因：排在媒体前面的文本也要等下载。
- 备选三：先 `emit` 不需要下载的消息，媒体下载完再补 `emit`（乱序）。否决原因：「发图再提问」时提问会先于图片到达工作流。
- 备选四：下载时继续长轮询。否决原因：要维护多批在途消息、滞后的游标与跨批去重，私聊只有一个人在发消息，收益很小。
- 备选五：做成单独的「下载媒体」操作，由执行上下文下载。否决原因：对话场景要多接一个节点并自己判断消息类型，AI Agent 不能直接拿到 Trigger 输出里的图片；以后需要时可以再加，不冲突。
- 剩余代价：排在媒体后面的消息（同一批里的，以及之后发来的）要等它下载完，等待时间是实际传输时间。

**限量下载**：

```
声明大小（file_item.len / video_item.video_size / image_item.hd_size 或 mid_size，取得到的）超限 -> 失败，不请求
resp = httpRequest({ url, encoding: 'stream', returnFullResponse: true, abortSignal })
Content-Length 超限 -> 销毁流，失败
边读边累计，超过上限 -> 销毁流，失败
连续 30 秒没有收到数据（含等待响应头）-> 中止请求，失败
总时长超过 5 分钟 -> 中止请求，失败
```

比较时上限按密文放宽 16 字节。两个时限都用自己的计时器加 `AbortController` 实现，停滞计时器在每次收到数据时重置；不依赖 `timeout` 选项，它对流式响应只管到响应头。下载期间不发起下一次长轮询，新消息留在服务端，稍后按游标取回。

**二进制输出**：

- 图片：不传文件名与类型调用 `prepareBinaryData`，再把文件名设为 `image.<识别出的扩展名>`，识别不出时为 `image`。
- 语音：`voice.silk`、`audio/silk`。文件：`file_name`（缺失时 `file`），不传类型。视频：`video.mp4`、`video/mp4`。

### D5 发送媒体消息

用 `execute`，因为不是单个 HTTP 请求。步骤：

1. 读「二进制字段」的元数据与 Buffer，字段不存在时报错，此时还没有发出任何请求。
2. 按「媒体类型」或 MIME 类型确定上传类型（图片 1、视频 2、文件 3）。
3. `resolveTarget` 取接收方与上下文令牌。
4. `clawBotRequest` 调 `POST /ilink/bot/getuploadurl`：`filekey`、`media_type`、`to_user_id`、`rawsize`、`rawfilemd5`、`filesize`、`no_need_thumb: true`、`aeskey`。响应里 `upload_full_url` 与 `upload_param` 都没有时抛 `NodeApiError`。
5. 加密后 `POST` 到上传地址，传入执行的取消信号（`getExecutionCancelSignal`），`Content-Type: application/octet-stream`，取完整响应，每次尝试的时限为 5 分钟。HTTP 200 且有响应头 `x-encrypted-param` 为成功；4xx 立即失败，错误说明取响应头 `x-error-message` 或响应体；其他情况（含超时）重试，总共最多 3 次，不加等待。
6. 用 `buildMessageBody` 发出媒体项：
   - 图片：`{ type: 2, image_item: { media, mid_size: 密文大小 } }`
   - 视频：`{ type: 5, video_item: { media, video_size: 密文大小 } }`
   - 文件：`{ type: 4, file_item: { media, file_name, len: 明文大小的十进制字符串 } }`
     其中 `media = { encrypt_query_param: x-encrypted-param, aes_key, encrypt_type: 1 }`。
7. 输出 `sendmessage` 的原始响应，每个输入 item 一个输出。

选项：复用 `recipientOption`、`contextTokenOption`、`runIdOption`；新增 `mediaType`（媒体类型）、`file_name`（文件名(file_name)）。操作取值 `sendMedia`，登记到 `actions/message/index.ts` 与 `NodeMap`。

不提供说明文字：在前面接一个「发送文本消息」效果相同，还避免了文字已发出而媒体失败的中间状态。

本地大小预检取决于 D9 第 4 项：实测得到明确的服务端上限时，先在 spec 增加本地预检的要求，再实现为读取 Buffer 之前用 `getBinaryMetadata` 检查（二进制数据带 id 时），否则读取后检查；没有明确上限时不加本地限制，由服务端拒绝并原样报错。

### D6 错误类型

- CDN 的 HTTP 失败、上传超时、`getuploadurl` 缺少上传地址：`NodeApiError`，`message` 带状态码与 CDN 的错误说明。
- 二进制字段不存在、地址不是 HTTPS、密钥格式无法识别：`NodeOperationError`，`message` 用界面上的显示名。
- Trigger 里的下载失败不抛错，转成 `media_download_error` 的中文说明，例如「下载失败：CDN 返回 HTTP 404」「文件大小 30 MB 超过上限 10 MB」「缺少解密密钥」。
- 实测发现的 `getuploadurl` 错误码登记到 `ERRCODE_HINTS`。

### D7 测试样本

`test/helpers/clawbotMedia.ts` 直接用 Node `crypto` 构造密文、两种编码的 `aes_key`、各类型的媒体消息和带媒体引用的文本消息，不调用 `Media.ts` 里的函数，保证加解密是用独立样本验证的。

### D8 文档

- `docs/clawbot.md`：「接收消息」增加「下载媒体」小节（三个参数、二进制字段的文件名与类型、`media_download_error`、大小上限与内存占用、下载时限、排在媒体后面的消息等它下载完再触发、SILK 语音如何处理）；「重启与停用」补充打断后重新收取、消息去重与去重键的生效条件，以及仍可能丢失或重复的两个毫秒级窗口；「发送消息」增加「发送媒体消息」小节，说明需要附带文字时接「发送文本消息」；「限制与已知问题」删去「暂不支持媒体」，补上不支持发送语音、不传缩略图、引用消息中的媒体不下载（引用内容只有消息 ID）、转发的图片与视频由微信重新压缩。
- `README.md`：「功能概览」里「ClawBot 暂不支持收发图片、语音、文件等媒体内容」改为只保留不支持群聊和他人绑定；新增的是操作与参数，不涉及节点、资源、凭证字段，其他章节不动。
- `docs/clawbot.md`「下载媒体」小节下单独设「注意事项」，面向使用者把下面几点逐条写明，每条写清表现、原因和可以怎么应对，不要求读者了解实现：
  1. **消息按发送顺序触发，不会乱序**：Trigger 不会让后面的消息先于正在下载的媒体触发。原因是「先发图再提问」时，提问不能先于图片到达工作流。
  2. **排在媒体后面的消息会等待**：同一批里排在媒体后面的消息，以及下载期间新发来的消息，要等这个媒体下载完才触发；排在媒体前面的消息不等待。等待时间是实际传输时间，文件越大越久。
  3. **等待的上限**：连续 30 秒没有收到数据、或总时长超过 5 分钟时下载被中断，消息带着 `media_download_error` 照常触发，后面的消息随即继续。
  4. **怎么减少等待**：不需要媒体内容时关闭「下载媒体」；只需要小文件时调小「文件大小上限」，超限的文件不下载，消息带着失败原因立即触发。
  5. **仍可能重复或丢失的两种极端情况**：n8n 在触发一条消息的前后几毫秒内崩溃时，这条消息可能被重复处理一次（不支持去重键的 n8n 版本上），或者丢失（所有版本）。写明去重键从哪个 n8n 版本开始生效，以及执行记录被清理或工作流设置为不保存成功的执行时去重键不再起作用。
  6. **内存占用**：下载和解密期间占用约为文件大小 2 倍的内存。

### D9 实测项与退路

放在 tasks 第 0 组（第 5、9 项在 2.7），结论写回本节，记录中去掉令牌、用户标识、下载参数与密钥。

| #   | 实测内容                                                                                                                                                  | 预期                                         | 不符时的退路                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 图片、语音、文件、视频四类入站消息的真实结构：是否带 `full_url`，`aes_key` 用哪种编码，有哪些大小字段，语音是否带媒体引用，`item_list` 是否会有多个内容项 | 与官方插件的类型定义一致，每条消息一个内容项 | 按实测结构调整 D2、D4 的取值；语音没有媒体引用时，先改 spec，语音只输出转写文本                                                                                                 |
| 2   | 不带任何鉴权请求头能否从 CDN 下载并解密出与原文件一致的内容；响应是否带 `Content-Length`                                                                  | 能，带                                       | 需要额外请求头时先改 spec「CDN 请求」再实现；不带 `Content-Length` 时只靠累计字节数判断                                                                                         |
| 3   | `getuploadurl` 的响应形态与 CDN 上传的响应头；图片、视频、文件发出后在微信里的显示（含不传缩略图的视频、中文文件名、GIF 与 WebP 图片）                    | 正常显示                                     | 某一类型无法正常显示时，先改 spec 去掉该类型或把它改为按文件发送                                                                                                                |
| 4   | 上传较大文件（约 30 MB）时的结果与错误码                                                                                                                  | 成功或返回明确的错误码                       | 得到明确上限时按 D5 增加本地预检，并把上限与错误码写进文档和 `ERRCODE_HINTS`                                                                                                    |
| 5   | Trigger 后台循环中以流式下载、调用 `prepareBinaryData` 并带二进制 `emit`，在 n8n 2.x 中是否正常                                                           | 正常（IMAP Trigger 是同样的做法）            | 不可用时停下来与用户讨论，改为 D4 备选五的单独操作                                                                                                                              |
| 6   | 下载地址在收到消息一段时间后（如 10 分钟）是否仍然有效                                                                                                    | 有效                                         | 只在文档中说明时效                                                                                                                                                              |
| 7   | 用同一个游标连续调用两次 `getupdates`，第二次是否重新下发同一批消息                                                                                       | 重新下发                                     | 不重新下发时，D4 的批次顺序不能避免丢失：先改 spec「下载被打断时不丢消息也不重复」，去掉重新下发的要求，并在文档中说明下载被打断会丢消息；`recent_message_ids` 保留，没有副作用 |
| 8   | 引用图片、引用文件后发送文本时 `ref_msg` 的真实结构：是否带 `message_item` 与下载信息                                                                     | 至少部分客户端带                             | 都不带时，先改 spec 去掉「引用消息中的媒体」，并写进文档的已知问题                                                                                                              |
| 9   | 本地 n8n 中 `trigger()` 节点传入的去重键是否生效：同一条消息第二次触发时不创建执行，日志出现重复去重键的警告；正常消息不受影响                            | 生效                                         | 不生效时只在文档中说明；有副作用（如正常消息被拦截、报错）时先改 spec 去掉「触发去重键」                                                                                        |

实测记录（2026-12-01，脚本 `.tmp/regression/clawbot/media.mjs`，自行实现加解密，不依赖 `Media.ts`；使用本地 n8n 中的 ClawBot 实测凭证，实测期间 n8n 未运行，没有其他消费者收取消息）：

- 第 3 项：符合预期。`getuploadurl` 成功时 HTTP 200，响应只有 `upload_full_url`（指向默认 CDN 的 `/c2c/upload`），没有 `ret`，也没有 `upload_param`。CDN 上传成功时 HTTP 200、`content-length: 0`，响应头带 `x-encrypted-param`。PNG、GIF、WebP 按图片发送，MP4 按视频发送（不传缩略图），「实测报价单.txt」按文件发送，在微信中都正常显示、播放或打开，中文文件名正确；`sendmessage` 均只返回 `message_id`。
- 第 4 项：符合预期。约 30 MB 的文件上传耗时约 53 秒，返回成功，微信中可下载；没有出现错误码，也没有得到明确的大小上限，所以不做本地预检，D6 没有待登记的错误码。另外观察到：上传返回的 `x-encrypted-param` 不能直接用于下载，用它构造下载地址得到 HTTP 400、`x-error-code: -5102008`（`invalid encrypted_param`）；接收方的下载参数由服务端在入站消息中另行下发。
- 第 1 项：基本符合预期。图片、语音、文件、视频与两条引用消息各一条，`item_list` 都只有一个内容项。四类媒体的 `media` 都同时带 `encrypt_query_param`、`aes_key` 与 `full_url`，没有 `encrypt_type`；`aes_key` 都是「32 位十六进制字符串的 base64」，没有出现「16 字节密钥的 base64」；图片另带十六进制的 `image_item.aeskey`，与 `media.aes_key` 解出的密钥相同。大小字段：图片有 `mid_size`、`hd_size`、`thumb_size`，视频有 `video_size`（等于明文大小）与 `thumb_media`，文件有 `len`（明文大小的十进制字符串）与 `md5`，语音没有大小字段，只有 `encode_type`（实测为 4）、`sample_rate`、`playtime` 与转写文本 `text`。语音带媒体引用，按计划下载。
- 第 2 项：符合预期。不带任何请求头，`full_url` 与「默认 CDN + `encrypt_query_param`」两种地址都返回 HTTP 200，内容相同；`full_url` 就是默认 CDN 的 `/c2c/download`，查询参数为同一个 `encrypted_query_param` 加 `taskid`。响应带 `Content-Length`（等于密文大小），没有 `Content-Type`。文件解密后与原文件 MD5 一致，也与消息中的 `md5` 一致；语音解密后以 `#!SILK` 开头（尽管 `encode_type` 为 4）；转发的 PNG 解密后是 JPEG（微信转发时重新压缩），视频解密后是 MP4，大小与原视频不同（微信重新编码）；相册照片解密后是 JPEG，大小与 `hd_size`、`mid_size` 都不相等。据此：图片按内容识别类型的设计不变；声明大小取 `hd_size` 时偏大，按它预检只会更保守。
- 第 6 项：符合预期。消息发出约 12 分钟后，用同一批消息中的 `full_url` 再次下载，五个媒体都返回 HTTP 200，解密结果与第一次下载逐字节一致。
- 第 7 项：符合预期。收取 8 条消息后不保存新游标，用收取前的游标再次调用 `getupdates`，同样的 8 条消息（`message_id` 相同）立即被重新下发。
- 第 8 项：与预期不符，按退路处理。引用相册照片、引用文件后发送文本，`ref_msg.message_item` 都是 `type` 为 0 的内容项，只有 `msg_id` 与时间字段，没有 `title`，也没有任何媒体字段与下载信息。据此从 spec 去掉「引用消息中的媒体」，改为「引用媒体的文本」场景：不下载、不记失败；proposal 移入「不在本次范围」，D4 与 D8 同步修改，写入文档的已知问题。

本地 n8n 2.49.9 实测（任务 2.7，工作流「ClawBot 对话链路（实测）」：Trigger 开启「下载媒体」后，带二进制的图片、文件、视频交给「发送媒体消息」原样发回，图片再按文件发回一次，其他消息走原来的文本回复链路）：

- 第 5 项：符合预期。后台循环中流式下载、`prepareBinaryData` 与带二进制的 `emit` 都正常。相册照片输出 `image.jpg`、`image/jpeg`；语音输出 `voice.silk`、`audio/silk`，内容以 `#!SILK` 开头，转写文本仍在 `json` 中；文件输出原文件名（如 `实测报价单.txt`、`text/plain`；`30MB 实测.bin`、`application/octet-stream`），MD5 与原文件及消息中的 `md5` 一致；视频输出 `video.mp4`、`video/mp4`，MD5 与消息中的 `video_md5` 一致。四类二进制数据都能在 n8n 中下载。
- 引用照片后发送文本：没有二进制数据，也没有 `media_download_error`。
- 「文件大小上限」改为 1 MB 后转发约 30 MB 的文件：立即触发，`media_download_error` 为「文件大小 30 MB 超过上限 1 MB」，没有二进制数据。
- 停用期间先发文本、再转发约 30 MB 的文件，然后激活：文本在激活后约 0.9 秒触发，没有等文件下载（文件下载约 10 秒）；文本触发后立即停用，此时文件正在下载，停用后文件没有触发，数据库中的游标没有推进，文本的 ID 已记录；重新激活后这一批被重新下发，文件只触发一次，文本没有再次触发。
- 关闭「下载媒体」后发送文本与照片：两条都只走文本回复，输出没有二进制数据，与变更前相同。
- 第 9 项：符合预期。停掉 n8n，在静态数据中删去最近一条消息的 ID，并把游标恢复到本轮实测开始前的值，再启动：服务端重新下发了这期间的全部消息，已记录 ID 的被跳过，被删去 ID 的那条以原来的去重键触发，n8n 没有创建新的执行，日志中出现一次 `Scheduled execution skipped: duplicate deduplication key`；之后游标推进，该 ID 重新记入。正常消息不受影响。
- 附带观察：n8n 重启时 Trigger 用静态数据中的旧游标收取，服务端重新下发了游标之后的全部消息，再次印证第 7 项。

整条链路验收（任务 4.3，按代码审查意见修复后重启本地 n8n 再测，工作流「ClawBot 对话链路（实测）」保留并保持激活）：

| 项目                                                                              | 结果                                                                                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 「Trigger（下载媒体）→ 发送媒体消息」发回图片、文件、视频，接收方与上下文令牌留空 | 通过：照片、`实测报价单.txt`、视频都在微信中原样收到；Trigger 输出的文件 MD5 与原文件一致，视频 MD5 与消息中的 `video_md5` 一致 |
| 图片按文件发送（「媒体类型」选择「文件」）                                        | 通过：以 `image.jpg` 文件收到                                                                                                   |
| 引用照片提问                                                                      | 通过：工作流照常回复，输出没有二进制数据，也没有 `media_download_error`                                                         |
| 「下载媒体」关闭                                                                  | 通过：文本与照片都只走文本回复，与变更前相同（见上方 2.7 记录）                                                                 |

### D10 触发去重键

- 键：`clawbot:` 加上 `sha256(工作流 ID + "\0" + 节点 ID + "\0" + message_id)` 的十六进制，共 72 个字符。带上工作流与节点 ID，是因为唯一索引是全库范围的，两个工作流用同一凭证收到同一条消息时不能互相拦截。
- 调用：`emit(data, undefined, undefined, key)`。锁定的类型声明里没有第四个参数，在这一处做类型转换，并在 `CLAUDE.md` 登记例外（D11）。旧版 n8n 的 `emit` 只读前三个参数，多传不会出错。
- 生效版本（按 npm 发布包核对）：n8n **2.19.1** 起，Trigger 的 `emit` 接收第四个参数并传给 `runWorkflow`；2.19.0 已有类型声明（`n8n-workflow` 2.19.0）与执行记录的 `deduplicationKey` 列迁移（`@n8n/db` 1.19.0），但 `emit` 仍只读前三个参数。n8n 1.x（最新 1.123.102）不支持。
- 手动测试模式、没有 `message_id` 的消息、取不到工作流 ID 时不传键，此时 `emit` 只传第一个参数。工作流 ID 与节点 ID 在 `trigger()` 中同步读取。
- 与 `recent_message_ids` 的分工：消息 ID 记录是第一层，在所有 n8n 版本上生效；去重键是第二层，只在支持它的版本上、且执行记录还在时生效，用来关掉「执行已创建、消息 ID 记录还没落库时崩溃」的重复窗口。
- 不能依赖去重键而让消息 ID 记录延后写入：旧版 n8n 上没有第二层，`emit` 之后才写的内容要等下一次 `emit` 才落库，会让最后一条消息在每次重启后重复。
- 关不掉的窗口：消息 ID 记录已落库、执行还没创建时崩溃，这条消息丢失。两步的顺序在 n8n 内部，节点无法控制；窗口为毫秒级，n8n 所有 Trigger 都有。只在文档中说明。
  - 备选：用 `helpers.checkProcessedAndRecord` 做去重。否决原因：它同样是与创建执行分开的一次写入，关不掉任何一个窗口，还多一次数据库往返。

### D11 项目规则调整

`CLAUDE.md` 第一节「`n8n-workflow` 锁定在 1.120.x」一条后补充例外：Wechat ClawBot Trigger 调用 `emit` 时传入第四个参数 `deduplicationKey`，该参数只在较新的 n8n 中生效，旧版忽略；除此之外不使用锁定类型声明中不存在的 API。

## Risks / Trade-offs

- [下载和解密时内存占用约为文件大小的 2 倍] → 上限可配置，下载前按声明大小检查，下载中按已接收的字节数中断；文档说明内存占用。
- [排在媒体后面的消息要等它下载完才触发，下载期间长轮询暂停] → 等待时间是实际传输时间；连接停滞 30 秒即中断，总时限 5 分钟，超时按失败处理并照常触发；停用可以立即中断下载；文档说明。
- [打断后重新下发依赖服务端按游标重发] → D9 第 7 项实测；不成立时按退路修改 spec 与文档。
- [执行已创建、消息 ID 记录还没落库时崩溃，重启后重复触发] → D10 的去重键在支持它的 n8n 版本上拦截；旧版上保留这个毫秒级的窗口。
- [消息 ID 记录已落库、执行还没创建时崩溃，消息丢失] → 节点无法控制 n8n 内部的顺序，毫秒级，只在文档中说明。
- [去重键使用了锁定类型声明之外的参数] → 只在一处做类型转换并登记例外；D9 第 9 项实测；n8n 改变该参数的含义时去掉即可，不影响第一层去重。
- [每次 `emit` 多落库 100 个消息 ID] → 约几 KB，可以接受。
- [服务端返回的下载地址被用来请求任意主机] → 只允许 HTTPS，不携带任何凭证；地址来自腾讯服务端的鉴权响应，不由聊天对方直接控制；请求经过 n8n 自己的请求层，不绕过它的任何限制。
- [语音是 SILK，多数工具不能直接播放] → 文档说明并提示优先使用 `voice_item.text` 的转写文本。
- [协议细节来自官方插件源码而非公开文档] → D9 逐项实测；与预期不符时按表中的退路先改 spec。

## Migration Plan

只新增一个操作和 Trigger 的可选参数，默认值保持现有行为，已保存的工作流不受影响，不需要升级节点版本。回滚时移除新操作与新参数即可。
