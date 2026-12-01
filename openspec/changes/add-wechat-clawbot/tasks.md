# Tasks

## 0. 分支与协议实测（design D12）

实测要用一个真实的个人微信号扫码，开始前先与用户确认使用哪个账号。该账号如果已经绑定了 OpenClaw，第 4 项可能使原绑定失效，同样要先确认。实测脚本放在 `.tmp/regression/clawbot/`，测完保留。实测记录写回 design D12 时去掉 bot_token、用户 ID、上下文令牌等标识。

- [x] 0.1 从最新的 `main` 切出分支 `feat/wechat-clawbot`；验证：`git status` 显示在该分支且工作区干净
- [x] 0.2 编写实测脚本，完成扫码登录并取得 bot_token，确认 `qrcode_img_content` 能否在浏览器中直接显示二维码（D12 第 1 项）；验证：结论写入 D12；不能直接显示时停下，与用户确认是否引入二维码库
- [x] 0.3 实测版本声明与凭证测试接口（D12 第 6、7 项）：`2.4.10/n8n-nodes-wechat` 是否被接受，`getconfig` 对有效令牌、伪造令牌分别返回什么，`X-WECHAT-UIN` 取固定值是否被接受；验证：结论与返回结构写入 D12，不符预期时先按 D12 的退路修改 spec 或 design
- [x] 0.4 实测收发行为（D12 第 2、3、8 项）：游标置空后是否重发历史消息；不带上下文令牌发送的结果与错误码；工具调用进度消息在微信中的显示；验证：结论写入 D12，新发现的错误码登记到 D2 的 `ERRCODE_HINTS` 清单
- [x] 0.5 实测重复绑定（D12 第 4 项，需用户确认后再做）；验证：结论写入 D12；用户不同意实测时在 D12 标注未实测，并在 5.6 的文档已知问题中说明

## 1. 协议层与执行器扩展（spec: clawbot/credentials）

- [x] 1.1 按 design D2 在 `nodes/WechatClawBot/GenericFunctions.ts` 实现协议层常量与函数（版本编码、请求头、`base_info`、无损 JSON 解析、错误码读取）；验证：`test/nodes/WechatClawBot/GenericFunctions.test.ts` 覆盖 `2.4.10`、`v2.5.0-rc.1`、`2.4.10/n8n-nodes-wechat`、无法识别的版本四种编码结果，UIN 为随机 uint32 十进制字符串的 base64，超大 `message_id`、`msg_id`、`svr_id` 保留全部位数，字符串值中出现 `"message_id": 123` 字样时不被改写，`ret` 与 `errcode` 的各种组合
- [x] 1.2 按 design D3 为 `utils/WechatExecutor.ts` 增加可选的 `protocol` 扩展点；验证：`test/utils/WechatExecutor.test.ts` 新增用例覆盖配置 `protocol` 后的基础地址解析、请求改写、响应解析与按 `ret` 报错；公众号与企业微信的全部现有测试不做修改且通过
- [x] 1.3 新增 `nodes/WechatClawBot/WechatClawBot.type.ts` 与执行器实例（资源到凭证的映射、`ERRCODE_HINTS`、Custom API Call 报错）；验证：`npx tsc --noEmit` 通过；单元测试覆盖 `ret` 为 -14、-2 时错误信息含原始返回值与对应提示，开启「出错时继续」时输出错误 item 并继续

## 2. 凭证（spec: clawbot/credentials）

- [x] 2.1 新增 `credentials/WechatClawBotApi.credentials.ts`（字段、`authenticate`、声明式 `test`）与图标，在 `package.json` 的 `n8n.credentials` 登记；验证：`test/credentials/WechatClawBotCredentials.test.ts` 覆盖字段、密码框、`authenticate` 注入的请求头、`test` 的请求与 `rules`；`npm run build` 后 `dist/credentials/` 中有该文件
- [x] 2.2 `docs/clawbot.md` 新增「凭证」章节：各字段的来源、何时需要覆盖 `插件版本(channel_version)`、令牌失效后的处理；验证：字段名与凭证表单逐字一致，`npx prettier --check docs/clawbot.md` 通过

## 3. 登录资源（spec: clawbot/login）

- [x] 3.1 新增主节点 `WechatClawBot.node.ts`（资源、操作、按资源切换凭证、由选项生成的副标题）与图标，在 `package.json` 的 `n8n.nodes` 登记；验证：`npm run build` 与 `npm run lint` 通过，单元测试断言「登录」资源不要求凭证、副标题为「资源名: 操作名」
- [x] 3.2 实现「获取登录二维码」（design D5）；验证：单元测试覆盖请求地址固定为默认接口地址、请求不带 `Authorization` 与 `base_info`、开启与关闭「要求数字校验」时的请求体、原样输出、接口失败时抛 `NodeApiError`、多个 item 逐项执行且带 `pairedItem`
- [x] 3.3 实现「查询扫码状态」；验证：单元测试覆盖 `wait`、`confirmed`、`expired`、`binded_redirect` 的原样输出，客户端超时输出 `wait`，HTTP 失败报错，填写校验数字时带 `verify_code`，填写轮询地址时请求发往新地址，执行后凭证与静态数据不变
- [x] 3.4 `docs/clawbot.md` 新增「扫码绑定」章节：两个操作的参数与输出、各状态的含义与下一步、把 bot_token 填入凭证并删除执行记录、二维码不要交给第三方渲染；验证：按文档步骤在本地 n8n 完成一次绑定并得到可用凭证

## 4. Trigger（spec: clawbot/inbound）

- [x] 4.1 新增 `test/helpers/fakeTriggerFunctions.ts`，伪造 `ITriggerFunctions`（`emit`、`emitError`、静态数据、凭证、可编排的 HTTP 响应与可控时钟）；验证：一个冒烟用例通过
- [x] 4.2 按 design D6 实现 `WechatClawBotTrigger.node.ts` 的长轮询主循环、消息过滤与副标题，在 `package.json` 登记；验证：单元测试覆盖单条与多条消息各自触发、跳过 `message_type` 为 2 的消息、按「消息类型」过滤、长轮询超时不触发、采用服务端建议的超时、语音转写与 `ref_msg` 原样输出
- [x] 4.3 实现游标持久化与上下文令牌缓存（design D7 的缓存部分）；验证：单元测试覆盖游标原样回传、空游标不覆盖、重新创建 Trigger 后从已存游标继续、同一用户的令牌被新消息覆盖、超过 50 个用户时淘汰最早的
- [x] 4.4 实现令牌失效暂停、失败退避、上下线通知与停用中断；验证：单元测试用可控时钟覆盖 -14 时 `emitError` 并在一小时内不再请求、暂停期间停用立即结束、连续 3 次失败后等待 30 秒、通知失败不阻止激活、`closeFunction` 取消进行中的请求且之后不再 `emit`、手动测试模式不发上下线通知
- [ ] 4.5 在本地 n8n 实测 Trigger（含 D12 第 5、9 项）：激活后收到文本与语音消息；重启 n8n 后游标与令牌缓存仍在；停用在数秒内完成；正式运行时点测试 Trigger 的消息分配情况；验证：结论写入 D12；静态数据未写回时先按 D12 的退路修改 spec；用于实测的工作流按固定名称保留
- [ ] 4.6 `docs/clawbot.md` 新增「接收消息」章节：输出字段、消息类型取值、一个凭证只配一个 Trigger、令牌失效的表现与恢复、重启后的行为；验证：输出字段说明与 4.5 实测得到的结构一致

## 5. 消息资源（spec: clawbot/outbound）

- [x] 5.1 实现接收方与上下文令牌的取值（design D7）；验证：单元测试覆盖参数优先、上游唯一 Trigger 的 `from_user_id` 与 `context_token`、接收方不同时改用缓存、回退到凭证的扫码用户ID、都没有时报错且不发请求、没有令牌时请求不带该字段
- [x] 5.2 实现「发送文本消息」与长文本拆分（design D8）；验证：单元测试覆盖请求体结构、每条消息的 `client_id` 各不相同、空文本报错、`run_id` 填与不填、9000 个字符拆成 3 条、emoji 位于边界不被拆开、关闭拆分时原样发送、`ret` 不为 0 时抛 `NodeApiError`、多个 item 逐项执行且带 `pairedItem`、「出错时继续」
- [x] 5.3 实现「设置输入状态」（design D9）；验证：单元测试覆盖先取凭据再设置、两种状态的 `status` 取值、获取凭据失败时不调用设置接口、多个 item 逐项执行
- [x] 5.4 实现「发送工具调用进度」（design D10）；验证：单元测试覆盖开始与结束两种请求体、三种调用结果的取值、未填写的 `tool_call_id` 与 `run_id` 不出现在请求中
- [x] 5.5 把 ClawBot 节点纳入已有的界面文案检查（`test/helpers/displayNameConsistency.ts`、副标题测试），并按 `specs/ui-copy` 核对用词；验证：相关测试通过，节点、Trigger、凭证的说明与错误信息中只出现「ClawBot」与「上下文令牌」
- [ ] 5.6 `docs/clawbot.md` 新增「发送消息」与「限制与已知问题」章节：三个操作的参数与输出、接收方与上下文令牌的取值顺序、主动发送的前提、拆分发送不可撤回、只支持本人私聊、协议依据的插件版本与失效风险、第 0 组中未能实测的事项；验证：文档中的参数显示名与界面逐字一致
- [ ] 5.7 更新 `README.md`（功能概览、凭证、使用要点、兼容性）与 `CLAUDE.md`（design D13 的四处调整）；验证：`npx prettier --check README.md docs/clawbot.md CLAUDE.md` 通过，README 与 `docs/` 之间的链接和锚点有效

## 6. 集成验收

- [ ] 6.1 运行 `npm run lint`、`npx tsc --noEmit`、`npm test`；验证：lint 0 个错误且只有 `icon-prefer-themed-variants` 警告，类型检查与全部测试通过
- [ ] 6.2 运行 `npm run build` 与 `node scripts/verify-install.js`；验证：两者通过，`dist/` 中有新节点、Trigger、凭证与图标
- [ ] 6.3 在本地 n8n 实测整条链路：新建凭证并测试通过；「Wechat ClawBot Trigger → 设置输入状态 → 发送文本消息」在微信中收到回复，发送节点的接收方与上下文令牌都留空；超过 4000 字的回复被拆成多条；同一工作流中用定时触发器主动发送成功；填入失效令牌时凭证测试失败并给出重新扫码的提示；验证：逐项记录结果，实测用的工作流按固定名称保留，不停用含 Trigger 的工作流
- [ ] 6.4 运行 `openspec validate add-wechat-clawbot --strict`，并检查 openspec 文档中没有 bot_token、用户 ID、上下文令牌等真实标识；验证：校验通过，`grep` 检查无命中

## Workflow follow-up

- 评审通过并合并后归档本变更，把 `clawbot/*` 与 `ui-copy` 的 delta 同步到主 spec。
- 归档后再为 `add-wechat-clawbot-media` 补写 design、specs 与 tasks。
