# Tasks

## 1. 基础设施与测试环境

- [x] 1.1 与用户确认后，把工作区中与本变更无关的 `package-lock.json`、`.github/workflows/publish.yml`、`.gitignore` 改动单独提交；验证：`git status` 中只剩企业微信相关文件
- [x] 1.2 在 `devDependencies` 中显式加入 `jest`（30.x，与 `ts-jest` peer 范围匹配），新增 `"test": "jest"`；同步 `package-lock.json`（源码改为相对路径导入后不再需要 `moduleNameMapper`，见 design D12）；验证：`npm ci` 成功，`npm test` 能运行 `test/` 下的一个冒烟用例
- [x] 1.3 按 design D1 去掉 `utils/HttpRequest` 的单例，`create()` 每次返回新实例；验证：单元测试断言两次 `create()` 得到的实例互不相同，且各自保留自己的 baseOptions 与 credentialsType，`npx tsc --noEmit --incremental false` 通过
- [x] 1.4 `utils/Helpers.getNodeParameters` 增加可选参数 `itemIndex = 0`；验证：单元测试覆盖不传参时读取第 0 个 item、传参时读取指定 item，公众号调用处无需改动

## 2. 凭证与通用执行器（spec: wechat-work/credentials）

- [x] 2.1 `credentials/WechatWorkApi.credentials.ts`：增加可选的 AgentId 字段，修正 corpid、corpsecret 的说明文字与 documentationUrl；验证：`npm run build` 通过，在本地 n8n 新建凭证时能看到三个字段，测试按钮对正确的凭证提示通过
- [x] 2.2 新增 `credentials/WechatWorkWebhookApi.credentials.ts`（只有 key 字段，generic 方式把 key 注入 qs），在 `package.json` 的 `n8n.credentials` 中登记；验证：`npm run build` 后 `dist/credentials/` 中有该文件，本地 n8n 中可以新建该凭证
- [x] 2.3 更新 `nodes/WechatWork/WechatWork.type.ts`：`Operation.execute(ctx, itemIndex)` 新签名、分页声明类型、完整的 NodeMap；验证：`npx tsc --noEmit --incremental false` 通过
- [x] 2.4 按 design D2 在 `nodes/WechatWork/GenericFunctions.ts` 中实现执行器：逐项执行、按 routing 构造请求并剔除空值、errcode 不为 0 时抛 `NodeApiError`（附带 D11 的提示表）、支持 continueOnFail、设置 pairedItem；验证：`test/` 下单元测试覆盖 3 个 item 逐项请求、errcode 报错信息包含 errcode 与 errmsg、continueOnFail 时输出错误 item 并继续、空值字段不进入请求体
- [x] 2.5 按 design D3 实现 40014/42001 时强制刷新 token 并重放一次；验证：单元测试覆盖首次 42001 后重试成功、重试仍为 40014 时报错且业务请求总共只发出 2 次
- [x] 2.6 重写 `WechatWork.node.ts`：execute 改为调用执行器；资源改为 `webhook`、`message`、`media`、`customer`、`response`；`credentials` 按资源用 displayOptions 切换（D4）；验证：`npm run build`、`npm run lint` 通过，在本地 n8n 中切换资源时凭证选择框随之变化，`response` 资源不要求凭证
- [x] 2.7 README 增加「企业微信」章节的凭证部分：corpid、Secret、AgentId 的获取位置，可信 IP 配置与 60020 说明，客户联系 Secret 的说明，群机器人 key 的获取；验证：README 中出现以上内容，且字段名与凭证表单一致

## 3. 消息推送（原群机器人）（spec: wechat-work/message-push）

本节的文件名、资源值与操作值已由第 8 节更名，以第 8 节为准。

- [x] 3.1 把 `actions/message/sendBotMessage.operation.ts` 迁移到 `actions/webhook/`，资源值改为 `webhook`；实现文本消息（含 mentioned_list、mentioned_mobile_list，未填写时不出现）以及 Markdown、MarkdownV2；修正错误的说明文字；验证：单元测试断言三种类型的请求体，以及未填写提醒列表时请求体中没有这两个字段
- [x] 3.2 实现图片消息：读取二进制字段，计算 base64 与 md5，超过 2MB 或字段不存在时在本地报错；验证：单元测试用固定图片 Buffer 断言 md5/base64 正确，3MB Buffer 与缺失字段两种情况都报错且不发请求
- [x] 3.3 实现图文消息（本地校验 1 到 8 篇）和模板卡片（`jsonParse`，非对象时报错）；验证：单元测试覆盖 2 篇正常发送、9 篇报错、合法 JSON 原样发送、非法 JSON 报错
- [x] 3.4 实现文件与语音消息：只填 media_id 时直接发送；填了二进制字段时先调用 `webhook/upload_media`，再发送；上传失败时不再调用发送接口；验证：单元测试覆盖三种情况，并断言发送请求中的 media_id 来自上传响应
- [x] 3.5 验证 45009 提示：单元测试断言群机器人返回 45009 时，错误信息包含每分钟 20 条的限制说明
- [x] 3.6 README 增加群机器人的用法：各消息类型、二进制字段约定、限频说明；验证：README 中出现对应小节

## 4. 接收消息与事件、被动回复（spec: wechat-work/callback）

- [x] 4.1 按 design D8 扩展 `utils/WechatCrypto`：新增 `decryptMessage` 返回 `{ message, receiveId }`，新增 aesKey 校验，原有 `decrypt` 行为不变；验证：单元测试用测试中独立拼装的密文覆盖解密与 receiveId 提取、43 位以外的 aesKey 报错、`decrypt` 返回值与改动前一致
- [x] 4.2 重写 `WechatWorkTrigger.node.ts` 的参数：Token 与 EncodingAESKey 必填、新增「响应方式」（默认立即返回）、API 凭证改为可选、修正 description 与 activationMessage、webhook path 改为 `wechat-work`；验证：`npm run build` 通过，本地 n8n 中节点默认值符合 spec
- [x] 4.3 修复验签流程：GET 请求对 echostr 验签、解密后原样返回明文；POST 请求对 Encrypt 验签；缺少参数、签名错误、解密失败时拒绝请求且不触发工作流；验证：单元测试用伪造的 `IWebhookFunctions` 覆盖 GET 验证通过、GET 签名错误、POST 正常、POST 伪造签名、缺少参数五种情况
- [x] 4.4 实现 receiveid 校验：选择了凭证时比对 corpid，未选择时跳过；验证：单元测试覆盖 receiveid 一致、不一致、未配置凭证三种情况
- [x] 4.5 按 design D7 实现递归 XML 解析；验证：单元测试覆盖普通文本消息的字段小写化、SendPicsInfo 多 item 解析为数组、MsgId `7225616052734251018` 保留为字符串、CDATA 中的数字保持字符串
- [x] 4.6 按 design D5 实现两种响应方式；验证：单元测试断言立即返回模式下调用了 `send('')` 并返回 `noWebhookResponse` 与 `workflowData`，被动回复模式下不调用 send、只返回 `workflowData`
- [x] 4.7 新增「被动回复」资源（文本、图片、语音、视频、图文）：按节点类型查找上游 Trigger，校验其响应方式为被动回复，只为第一个 item 应答，并按 design D6 用 tousername 作为 receiveid 生成加密 XML；验证：单元测试把生成的 XML 解密回明文，断言 MsgType、内容与 ArticleCount 正确，并覆盖「没有上游 Trigger」「Trigger 为立即返回」两种报错
- [x] 4.8 在本地 n8n 中实测：用企业微信后台保存回调 URL 完成 GET 验证；向应用发送一条消息，确认立即返回模式只触发一次工作流；切换为被动回复模式后确认成员收到回复。如果 D5 的方案行为不符，改用 design 中的后备方案并复测；验证：记录三项实测结果
- [x] 4.9 README 增加 Trigger 与被动回复的用法：配置项、两种响应方式的区别、5 秒限制与重试、被动回复模式下每个分支都必须以「被动回复」结束；验证：README 中出现对应小节
- [x] 4.10 按用户确认新增激活时校验：Trigger 通过 `webhookMethods.default` 在激活时校验 Token 与 EncodingAESKey，不合规时激活失败并说明原因；验证：单元测试覆盖合规、42 位密钥、非法字符、空 Token、带空格 Token；在本地 n8n 中用 42 位密钥激活失败且显示原因，用正确配置激活成功

## 5. 应用消息与素材（spec: wechat-work/app-message）

- [x] 5.1 新增「发送应用消息」：成员、部门、标签用 `|` 拼接，`@all` 原样传递，三者都为空时报错；AgentId 从凭证读取，缺失时报错；验证：单元测试覆盖多成员拼接、`@all`、三者为空报错、缺少 AgentId 报错
- [x] 5.2 实现文本、Markdown、图片、语音、视频、文件、文本卡片、图文（1 到 8 篇）、模板卡片（JSON）消息类型；验证：单元测试断言文本卡片、视频、图文的请求体，以及模板卡片 JSON 非法时报错
- [x] 5.3 实现保密消息、ID 转译、重复消息检查及其间隔选项，未设置的选项不出现在请求中；验证：单元测试断言开启保密消息时 safe 为 1、开启重复检查时两个字段正确、全部未设置时请求体中没有这些字段
- [x] 5.4 新增「撤回应用消息」，按 msgid 撤回；验证：单元测试断言请求体为 `{ msgid }`；在本地 n8n 中撤回一条刚发送的消息成功
- [x] 5.5 新增「素材管理」资源：「上传临时素材」（image、voice、video、file）与「上传图片」，复用 `buildUploadOptions` 补全扩展名；验证：单元测试断言 multipart 字段名为 `media`、无扩展名文件按 MIME 补全扩展名；在本地 n8n 中上传一个文件并拿到 media_id
- [x] 5.6 新增「获取临时素材」：附件响应输出二进制并保留文件名与 MIME；JSON 响应按 errcode 报错；验证：单元测试覆盖附件响应和 errcode JSON 响应两种情况
- [x] 5.7 README 增加应用消息与素材的用法：AgentId 要求、接收范围、invaliduser 的含义、media_id 3 天有效期；验证：README 中出现对应小节

## 6. 客户联系（spec: wechat-work/external-contact）

- [x] 6.1 新增「获取配置了客户联系功能的成员列表」「获取客户列表」「获取客户详情（含 cursor）」三个操作；验证：单元测试断言三个操作的请求方法、路径与参数
- [x] 6.2 新增「修改客户备注」，未填写的可选字段不出现在请求中；验证：单元测试断言只填备注名时，请求体只包含 userid、external_userid 与 remark
- [x] 6.3 修正「获取客户群列表」（未填写群主筛选时不带 owner_filter，单页数量 1 到 1000）与「获取客户群详情」（need_name 改为开关，映射为 0/1）；验证：单元测试覆盖不带和带群主筛选两种请求体、need_name 开关映射
- [x] 6.4 按 design D10 在执行器中实现分页，并在「获取客户群列表」与新增的「批量获取客户详情」（本地校验 1 到 100 个 UserID）中启用「返回全部」；验证：单元测试覆盖 3 页自动翻页后逐条输出、中途某页报错时整体报错、关闭返回全部时原样输出一页、101 个 UserID 时报错
- [x] 6.5 验证 48002 提示：单元测试断言客户联系接口返回 48002 时，错误信息包含客户联系 Secret 或可调用应用的配置提示
- [x] 6.6 README 增加客户联系的用法：Secret 要求、返回全部的输出形态；验证：README 中出现对应小节

## 7. 集成验收与发布准备

- [x] 7.1 全量检查：`npm run build`、`npm run lint`、`npx eslint -c .eslintrc.prepublish.js nodes credentials package.json`、`npm test` 全部通过；验证：记录各命令的退出码
- [x] 7.2 在本地 n8n 中回归公众号：执行一个公众号接口操作，然后在同一进程中执行一个企业微信接口操作，再执行一次公众号操作，三次都成功；验证：记录三次执行结果，证明 D1 已消除串用
- [x] 7.3 不手动修改版本号（由 CI 按 `feat` 提交自动升到 1.1.0，见 design Migration Plan）；README 的「下一步」去掉"新增企业微信支持"，并在简介中注明支持企业微信；验证：`npm pack --dry-run` 输出中包含两个企业微信凭证与两个企业微信节点

## 8. 消息推送更名与配置引导（spec: wechat-work/message-push、wechat-work/credentials、wechat-work/callback）

- [x] 8.1 按 design D4 重命名内部标识：凭证改为 `credentials/WechatWorkMessagePushApi.credentials.ts`（类 `WechatWorkMessagePushApi`，name `wechatWorkMessagePushApi`，displayName `Wechat Work Message Push API`），更新 `package.json` 的 `n8n.credentials`；`actions/webhook/` 改为 `actions/messagePush/`，资源值 `messagePush`，操作值 `sendMessage`；常量 `WEBHOOK_CREDENTIAL` 改为 `MESSAGE_PUSH_CREDENTIAL`；测试同步改名；删除 `dist/` 中旧的凭证与 actions 产物；验证：`npm run build`、`npm run lint`、`npm test` 通过，`grep -rn "wechatWorkWebhookApi\|WechatWorkWebhookApi\|sendBotMessage\|WEBHOOK_CREDENTIAL\|'webhook'" nodes credentials test package.json` 无结果
- [x] 8.2 统一用户可见文字：资源显示「消息推送（原群机器人）」，操作 action「推送群消息」，操作说明与错误信息改用「消息推送」；凭证字段显示「消息推送Key(Webhook Key)」，说明写明获取入口、36 位格式、不是智能机器人的 BotID 或 Secret；验证：`grep -rn "群机器人" nodes credentials` 只剩「原群机器人」
- [x] 8.3 实现 `normalizeMessagePushKey` 与函数式 `authenticate`（design D4）；验证：单元测试覆盖纯 key、完整 Webhook 地址、地址后还有其他参数、首尾空白与换行四种输入，并断言 `authenticate` 把提取结果写入 qs 的 `key`
- [x] 8.4 为消息推送凭证增加声明式 `test`（design D4）；验证：单元测试断言请求方法、地址、body 与 93000 规则；本地 n8n 中正确 key 测试通过且群里没有新消息，错误 key 测试失败并显示 93000 的说明
- [x] 8.5 errcode 提示表新增 93000（仅消息推送凭证），45009 改用「消息推送」措辞（design D11）；验证：单元测试断言 93000 提示只在消息推送凭证下出现，用应用凭证请求返回 93000 时不带该提示
- [x] 8.6 补充参数说明：markdown_v2 不支持 `<@userid>` 与字体颜色，语音不超过 60 秒，模板卡片只支持 text_notice 与 news_notice，媒体文件ID 只能使用同一个消息推送上传得到的 media_id；Trigger 说明注明不支持智能机器人 API 模式；验证：单元测试断言这些说明文字出现在对应参数中
- [x] 8.7 README 更新凭证与消息推送章节：新名称、获取入口、36 位格式、可粘贴完整地址、凭证测试、93000 排查、media_id 来源限制、不支持智能机器人；验证：README 中不再出现「添加群机器人」，出现新的获取入口
- [x] 8.8 本地 n8n 实测：把本地已有的消息推送凭证迁移到新类型，以新资源值发送一条文本消息，在 key 字段粘贴完整 Webhook 地址后再发送一条，凭证测试的通过与失败两种情况；验证：记录各项结果
- [x] 8.9 根据用户在群里对 @ 成员提醒的实测结果，更新 @ 成员两个字段的说明文字（design Open Questions）；验证：说明文字与实测结果一致

## Workflow follow-up

- 提交信息按全局约定写一行主题加一段正文；`git push` 前需要用户确认。
- 合并后执行 openspec archive，把 5 个 spec 归档到 `openspec/specs/wechat-work/`。
