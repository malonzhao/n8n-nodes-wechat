# Tasks

## 0. 分支与媒体协议实测（design D9）

实测沿用 `add-wechat-clawbot` 的做法：脚本放在 `.tmp/regression/clawbot/` 并保留，使用已绑定的微信号与现有的 ClawBot 凭证，不需要重新扫码。实测记录写回 design D9 时去掉令牌、用户标识、下载参数与密钥。

- [x] 0.1 确认 `feat/wechat-clawbot` 已合并进 `main`，然后从最新的 `main` 切出 `feat/wechat-clawbot-media`；尚未合并时停下来与用户确认分支方式；验证：`git log main --oneline` 中有 ClawBot 的提交，`git status` 显示在新分支且没有本变更以外的改动
  - 结论：`feat/wechat-clawbot` 尚未合并进 `main`，用户确认在 `feat/wechat-clawbot` 上继续实现，不另切分支；工作区中本变更以外的改动只有 `.gitignore` 的 `.playwright-mcp/`，不纳入本变更的提交
- [x] 0.2 实测入站消息的结构（D9 第 1、8 项）：让用户分别发送图片、语音、文件、视频，再分别引用一张图片、一个文件后发送文本，记录 `item_list` 与 `ref_msg` 的字段；验证：各类结构写入 D9，与预期不符时先按退路修改 design 或 spec
- [x] 0.3 实测 CDN 下载与解密（D9 第 2、6 项）：不带鉴权请求头下载四类媒体并解密，与原文件比对，记录响应是否带 `Content-Length`；间隔约 10 分钟后再次下载；验证：比对结果与地址时效写入 D9
- [x] 0.4 实测上传与发送（D9 第 3、4 项）：发送 PNG、GIF、WebP 图片、视频、中文文件名的文件各一个，以及一个约 30 MB 的文件，记录 `getuploadurl` 的响应形态、CDN 响应头与微信中的显示；验证：结论写入 D9，新发现的错误码列入 D6 待登记的清单；某类型无法正常显示、或得到明确的大小上限时先按退路修改 spec
- [x] 0.5 实测游标重发（D9 第 7 项）：收到一条消息后不推进游标，用同一个游标再调用一次 `getupdates`；验证：结论写入 D9，不重新下发时先按退路修改 spec「下载被打断时不丢消息也不重复」

## 1. 媒体模块（spec: clawbot/media「媒体解密」「CDN 请求」「文件大小上限」「下载时限」）

- [x] 1.1 新增 `test/helpers/clawbotMedia.ts`，直接用 Node `crypto` 构造密文、两种编码的 `aes_key`、四类媒体消息与带媒体引用的文本消息样本（design D7）；验证：一个冒烟用例通过，文件中没有引用 `Media.ts`
- [x] 1.2 在 `nodes/WechatClawBot/Media.ts` 实现加解密、密文大小计算与密钥解析（design D2）；验证：`test/nodes/WechatClawBot/Media.test.ts` 用 1.1 的样本覆盖加密后可被独立解密、解密独立构造的密文、1000 字节对应密文 1008 字节、16 字节与 32 位十六进制两种 `aes_key`、无法识别的密钥报错且错误信息不含密钥
- [x] 1.3 实现 CDN 地址构造、限量下载与带重试的上传（design D3、D4「限量下载」、D5 第 5 步）；验证：单元测试覆盖完整地址优先、回退到默认 CDN 时参数经过 URL 编码、非 HTTPS 地址不发请求、请求头不含 `Authorization` 与 iLink 请求头、`Content-Length` 超限时不读取响应体、累计字节数超限时中断并销毁流、用可控时钟验证连续 30 秒没有数据时中断、持续有数据的下载在 2 分钟时不被中断、总时长超过 5 分钟时中断、上传 4xx 只尝试 1 次、5xx 后重试成功、超时计入重试、连续 3 次失败报错、缺少 `x-encrypted-param` 视为失败、中止信号取消请求

## 2. Trigger 下载媒体与去重（spec: clawbot/media、clawbot/inbound）

- [x] 2.1 为 Trigger 增加顶层开关「下载媒体」与两个从属参数，按 design D4 的批次处理顺序改写消息处理（异步、`recent_message_ids` 去重、最后一条触发前写游标）；验证：现有 `trigger.test.ts` 的全部用例不做修改且通过；新增用例覆盖从属参数只在开关开启时显示、「下载媒体」关闭时不请求 CDN 且输出与之前相同、「文本、视频」中文本在视频下载完成前已触发、「视频、文本」中文本在视频之后触发、已记录的 `message_id` 再次下发时不触发、ID 记录超过 100 个时淘汰最早的、没有 `message_id` 的消息照常触发
- [x] 2.2 实现四类媒体的下载、解密与二进制输出；验证：单元测试覆盖图片密钥优先级与未加密图片、文件名与 MIME 类型（文件、图片 `image.jpg`、视频、语音 `audio/silk`）、自定义二进制字段、文本消息与被过滤的消息不请求 CDN、`json` 中接口返回的字段不变
- [x] 2.3 引用消息中的媒体不下载（D9 第 8 项退路，spec「引用媒体的文本」）；验证：单元测试覆盖引用内容只有消息 ID、以及引用内容带有下载信息时都不请求 CDN、没有二进制数据也没有 `media_download_error`，`ref_msg` 原样输出
- [x] 2.4 实现大小上限与失败处理；验证：单元测试覆盖声明大小超限时不请求 CDN、未声明大小时下载中超限被中断、CDN 返回 404、缺少密钥、缺少下载地址、下载停滞或超过总时限都输出 `media_download_error` 且没有二进制数据、成功时没有该字段、一批中第一条失败不影响第二条、失败写入日志
- [x] 2.5 实现停用时中断下载；验证：单元测试覆盖「文本、图片」中文本已触发、图片下载进行中调用 `closeFunction` 后请求被取消、图片不 `emit`、节点静态数据中的游标没有变化而文本的 ID 已记录；重新创建 Trigger 后以原游标收到同一批消息，只为图片触发一次
- [x] 2.6 实现触发去重键（design D10），并按 D11 在 `CLAUDE.md` 登记例外；查明 `deduplicationKey` 从哪个 n8n 版本开始支持，写入 design D10 与文档；验证：单元测试覆盖正式运行时 `emit` 的第四个参数为 72 个字符的键、同一消息的键稳定、工作流 ID 或节点 ID 不同时键不同、键中不含令牌与用户标识、手动测试模式与没有 `message_id` 的消息不传键；`npx tsc --noEmit` 通过且类型转换只出现在这一处
- [x] 2.7 在本地 n8n 实测（含 D9 第 5、9 项）：开启「下载媒体」后分别发送图片、语音、文件、视频，检查二进制数据能预览或下载且与原文件一致；引用一张图片后发送文本，确认没有二进制数据也没有 `media_download_error`；把上限调小后发送超限文件；停用期间依次发送一条文本和一个较大的文件再激活，确认文本不等文件下载就触发；在文件下载过程中停用再重新激活，确认文件被重新收取并只触发一次、文本没有重复触发；停掉 n8n 后从静态数据中删去最近一条消息的 ID 并恢复上一个游标再启动，确认该消息再次下发时没有产生第二次执行、日志中有重复去重键的警告；验证：结论写入 D9，流式下载或 `prepareBinaryData` 在 Trigger 后台不可用时停下来与用户讨论；实测工作流按固定名称保留
- [x] 2.8 `docs/clawbot.md`「接收消息」新增「下载媒体」小节并更新「重启与停用」（design D8）；验证：参数显示名与界面逐字一致，文件名与类型的说明与 2.7 实测一致，`npx prettier --check docs/clawbot.md` 通过
- [x] 2.9 在「下载媒体」小节下写「注意事项」，逐条覆盖 design D8 列出的 6 点（按顺序触发不乱序、排在媒体后面的消息会等待、等待的上限、怎么减少等待、仍可能重复或丢失的两种极端情况、内存占用），其中的时限、版本号与实际表现以 2.6、2.7 的结论为准；验证：6 点在文档中各有一条且都写了表现、原因与应对，文中的数值与代码中的常量一致，「限制与已知问题」有指向该小节的链接且锚点有效

## 3. 发送媒体消息（spec: clawbot/media）

- [x] 3.1 新增 `actions/message/sendMedia.operation.ts` 的选项与参数，登记到 `actions/message/index.ts` 与 `NodeMap`；验证：`npx tsc --noEmit` 与 `npm run lint` 通过，现有的显示名一致性与副标题测试覆盖到新操作并通过
- [x] 3.2 实现类型判定、申请上传地址、上传与发送（design D5）；验证：`test/nodes/WechatClawBot/sendMedia.test.ts` 覆盖 `getuploadurl` 请求体（`rawsize`、MD5、`filesize`、`no_need_thumb`、十六进制 `aeskey`）、上传的密文可用请求中的密钥解密回原文、图片、视频、文件三种消息体、自动判断与手动指定媒体类型、文件名取选项或二进制自带的文件名、接收方与上下文令牌留空时取上游 Trigger 的消息、`run_id` 填与不填、每个输入 item 输出一个原始响应
- [x] 3.3 实现失败处理；验证：单元测试覆盖二进制字段不存在时报错且不发请求、`getuploadurl` 缺少上传地址时不上传、上传失败时不调用发送接口、`ret` 不为 0 时抛 `NodeApiError`、多个 item 逐项执行且带 `pairedItem`、「出错时继续」
- [x] 3.4 把实测发现的 `getuploadurl` 与发送媒体的错误码登记到 `ERRCODE_HINTS`；0.4 得到明确的大小上限时按 design D5 实现本地预检；验证：单元测试断言这些错误码的报错带有对应提示、超过上限的文件在申请上传地址之前报错；实测没有发现新错误码或明确上限时在本任务下注明
  - 结论：0.4 实测中 `getuploadurl` 与 `sendmessage` 都没有返回错误码，约 30 MB 的文件上传成功，没有得到明确的大小上限，所以不登记新的错误码，也不做本地预检（design D9 第 3、4 项）。用上传返回的参数直接下载得到的 `x-error-code: -5102008` 是 CDN 响应头，不经过 `ERRCODE_HINTS`，节点也不会这样请求
- [x] 3.5 `docs/clawbot.md`「发送消息」新增「发送媒体消息」小节，更新「限制与已知问题」；更新 `README.md`「功能概览」中关于媒体的说明（design D8）；验证：参数显示名与界面逐字一致，`npx prettier --check README.md docs/clawbot.md` 通过，README 与 `docs/` 之间的链接和锚点有效

## 4. 集成验收

- [x] 4.1 运行 `npm run lint`、`npx tsc --noEmit`、`npm test`；验证：lint 0 个错误且只有 `icon-prefer-themed-variants` 警告，类型检查与全部测试通过
  - 结论：lint 0 个错误、10 个警告都是 `icon-prefer-themed-variants`；类型检查通过；串行 `npx jest -i` 53 个套件、1394 个用例全部通过。并行 `npm test` 中 `test/utils/CallbackParser.test.ts` 的两条耗时断言（256KB 在 400 毫秒内完成）在本机失败，本变更没有改动该文件，排除全部新增测试套件后、以及在 HEAD 的工作树中以同样方式运行时同样失败，属于既有的、受并行负载影响的计时用例，另行处理
- [x] 4.2 运行 `npm run build` 与 `node scripts/verify-install.js`；验证：两者通过，`package.json` 的依赖没有变化
- [x] 4.3 在本地 n8n 实测整条链路：「Wechat ClawBot Trigger（下载媒体）→ 发送媒体消息」把用户发来的图片、文件、视频原样发回，接收方与上下文令牌都留空；把图片按文件发送；引用一张图片提问时工作流照常回复且不下载；「下载媒体」关闭时行为与变更前一致；验证：逐项记录结果写入 D9，发回的文件与原文件一致，实测工作流按固定名称保留，不停用含 Trigger 的工作流；交付说明中向用户指出 `docs/clawbot.md` 的「注意事项」小节
- [x] 4.4 运行 `openspec validate add-wechat-clawbot-media --strict`，并检查 openspec 文档中没有令牌、用户标识、下载参数与密钥等真实数据；验证：校验通过，`grep` 检查无命中

## Workflow follow-up

- 评审通过并合并后归档本变更，把 `clawbot/media` 与 `clawbot/inbound` 的 delta 同步到主 spec。
