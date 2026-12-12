# wecom/callback Specification

## Purpose

让工作流通过 Wechat WeCom Trigger 接收企业微信推送的消息与事件，完成 URL 验证、验签与解密，把回调内容转换为结构化数据，并按配置立即应答或以被动回复的加密消息应答。

## Requirements

### Requirement: Trigger 配置项
Wechat WeCom Trigger SHALL 提供必填的 Token、必填的 EncodingAESKey、「响应方式」选项（立即返回 / 被动回复，默认立即返回），以及可选的 `Wechat WeCom API` 凭证；节点说明文字 MUST 描述企业微信自建应用回调，并注明不支持智能机器人 API 模式的回调，不得沿用无关描述。

#### Scenario: 默认配置
- **WHEN** 用户把 Wechat WeCom Trigger 拖入画布
- **THEN** 「响应方式」默认为立即返回，Token 与 EncodingAESKey 均标记为必填，凭证可不选

#### Scenario: EncodingAESKey 长度错误
- **WHEN** 用户填写的 EncodingAESKey 不是 43 个字符
- **THEN** 回调请求到达时 Trigger 拒绝该请求并报错说明密钥无效，不触发工作流

### Requirement: 激活时校验回调配置
Wechat WeCom Trigger SHALL 在工作流激活时校验 Token 非空且不含空白字符、EncodingAESKey 为 43 个字符且 base64 解码后为 32 字节；不合规时 MUST 让激活失败，并在错误信息中说明具体原因与修正方法。

#### Scenario: EncodingAESKey 少一位
- **WHEN** 用户把 42 个字符的 EncodingAESKey 填入 Trigger 后激活工作流
- **THEN** 激活失败，错误信息说明 EncodingAESKey 应为 43 个字符、实际为 42 个字符，并提示从企业微信后台重新复制

#### Scenario: 配置合规
- **WHEN** Token 与 EncodingAESKey 都符合格式要求时激活工作流
- **THEN** 工作流激活成功

### Requirement: 回调 URL 验证
Trigger 收到 GET 请求时 SHALL 用 Token、timestamp、nonce 与 echostr 校验 msg_signature，校验通过后解密 echostr，并以纯文本原样返回明文；返回内容 MUST 不带引号、BOM 或换行，且不触发工作流。

#### Scenario: 验证通过
- **WHEN** 企业微信后台保存回调配置，发来签名正确的 GET 请求
- **THEN** Trigger 返回解密后的 echostr 明文，企业微信后台显示保存成功

#### Scenario: 签名错误
- **WHEN** GET 请求的 msg_signature 与计算结果不一致
- **THEN** Trigger 拒绝该请求，不返回明文

### Requirement: 回调验签与解密
Trigger 收到 POST 请求时 SHALL 用 Token、timestamp、nonce 与请求体中的 Encrypt 校验 msg_signature，校验通过后用 EncodingAESKey 解密得到消息明文；签名缺失、签名错误或解密失败时 MUST 拒绝请求且不触发工作流。

#### Scenario: 正常消息
- **WHEN** 成员向应用发送文本消息，企业微信推送签名正确的 POST 请求
- **THEN** Trigger 解密消息并触发工作流

#### Scenario: 伪造请求
- **WHEN** POST 请求的 msg_signature 不是对其 Encrypt 计算得到的签名
- **THEN** Trigger 拒绝请求，不触发工作流

#### Scenario: 缺少签名参数
- **WHEN** POST 请求缺少 msg_signature、timestamp 或 nonce
- **THEN** Trigger 拒绝请求，不触发工作流

### Requirement: 接收方校验
Trigger 选择了 `Wechat WeCom API` 凭证时，SHALL 校验解密明文末尾的 receiveid 与凭证中的 corpid 一致，不一致时 MUST 拒绝请求；未选择凭证时跳过该校验。

#### Scenario: receiveid 一致
- **WHEN** Trigger 选择了 corpid 为 `ww123` 的凭证，回调明文的 receiveid 为 `ww123`
- **THEN** Trigger 正常触发工作流

#### Scenario: receiveid 不一致
- **WHEN** Trigger 选择了 corpid 为 `ww123` 的凭证，回调明文的 receiveid 为 `ww456`
- **THEN** Trigger 拒绝请求，不触发工作流

### Requirement: 回调内容解析
Trigger SHALL 把解密后的 XML 转换为 JSON 并作为工作流输入，字段名统一转为小写；嵌套元素 MUST 递归转换为嵌套对象，重复出现的同名元素 MUST 转换为数组；CDATA 文本保持字符串，超出安全整数范围的数字（如 MsgId）MUST 以字符串保留，不得丢失精度。微信生成回调 XML 时不拆分用户文本中的 `]]>`，CDATA 中出现未拆分的 `]]>` 时，MUST 以紧跟闭合标签的 `]]>` 作为 CDATA 的结束，完整保留原文，不得截断或解析失败；用户文本本身含 `]]></标签名>` 或 `]]><![CDATA[` 这类与 XML 结构相同的片段时无法区分，不在此保证范围内。

#### Scenario: 普通文本消息
- **WHEN** 回调明文包含 ToUserName、FromUserName、CreateTime、MsgType、Content、MsgId、AgentID
- **THEN** 工作流输入包含 tousername、fromusername、createtime、msgtype、content、msgid、agentid 字段

#### Scenario: 嵌套事件
- **WHEN** 回调明文是包含 SendPicsInfo/PicList/item 多层结构、且有多个 item 的事件
- **THEN** 工作流输入中 sendpicsinfo.piclist.item 是数组，每个元素保留其内部全部字段

#### Scenario: 超长 MsgId
- **WHEN** 回调明文的 MsgId 为 `7225616052734251018`
- **THEN** 工作流输入中的 msgid 为字符串 `"7225616052734251018"`

#### Scenario: 文本含 CDATA 结束符
- **WHEN** 回调明文的 Content 为 `<![CDATA[a ]]> b < c]]>`，即原文 `a ]]> b < c` 中的 `]]>` 未被拆分
- **THEN** Trigger 正常触发工作流，工作流输入中的 content 为 `a ]]> b < c`

### Requirement: 立即返回模式
「响应方式」为立即返回时，Trigger SHALL 在验签解密成功后立即以 HTTP 200 和空响应体应答企业微信，再异步执行工作流；工作流的执行结果和耗时 MUST 不影响这次应答。

#### Scenario: 工作流耗时较长
- **WHEN** 响应方式为立即返回，工作流需要执行 30 秒
- **THEN** 企业微信在 5 秒内收到空响应，不发起重试，工作流只执行一次

### Requirement: 被动回复模式
「响应方式」为被动回复时，Trigger SHALL 不自行应答，而是等待工作流中的「被动回复」操作生成应答，并把它作为这次回调的响应返回。

#### Scenario: 正常被动回复
- **WHEN** 响应方式为被动回复，工作流在 2 秒内执行到「被动回复」操作
- **THEN** 企业微信收到该操作生成的加密 XML，成员在应用中看到回复

#### Scenario: Trigger 不提前应答
- **WHEN** 响应方式为被动回复，回调验签解密成功
- **THEN** Trigger 在「被动回复」操作执行前不向企业微信发送任何响应

### Requirement: 被动回复消息
Wechat WeCom 节点的「被动回复」资源 SHALL 支持回复文本、图片、语音、视频与图文消息，并使用上游 Trigger 的 Token 与 EncodingAESKey 生成加密 XML 应答；接收方与发送方默认取自回调数据，用户可覆盖。应答明文中，不含 `]]>` 的文本 SHALL 放在单段 CDATA 中，`<`、`>`、`&` 原样写入；含 `]]>` 的文本 MUST 改用实体转义（`&amp;`、`&lt;`、`&gt;`）且不使用 CDATA，因为微信只读取元素的第一段内容，拆成多段 CDATA 会被截断。

#### Scenario: 回复文本消息
- **WHEN** 用户在 Trigger 之后添加「回复文本消息」并填写"已收到"
- **THEN** 发起消息的成员在应用会话中看到"已收到"，节点输出中包含回复内容与成功标识

#### Scenario: 回复图文消息
- **WHEN** 用户选择「回复图文消息」并添加两篇文章
- **THEN** 应答明文中的 ArticleCount 为 2，Articles 依次包含这两篇文章

#### Scenario: 内容含 CDATA 结束符
- **WHEN** 回复的文本内容为 `a]]>b]]>c`
- **THEN** 应答明文中的 Content 不使用 CDATA，按 XML 解析后的文本为 `a]]>b]]>c`

### Requirement: 被动回复前置条件
「被动回复」操作 SHALL 只在由「响应方式」为被动回复的 Wechat WeCom Trigger 触发的工作流中执行；条件不满足时 MUST 报错说明原因。输入有多个 item 时，只有第一个 item MUST 生成应答。上游 Trigger 的 Token、EncodingAESKey 与「响应方式」中的表达式 MUST 先求值再使用；「响应方式」求值结果为空时按立即返回处理。

#### Scenario: 没有上游 Trigger
- **WHEN** 「被动回复」操作所在的工作流不是由 Wechat WeCom Trigger 触发
- **THEN** 节点报错说明该操作需要由 Wechat WeCom Trigger 触发

#### Scenario: Trigger 为立即返回
- **WHEN** 上游 Trigger 的响应方式为立即返回
- **THEN** 节点报错说明需将 Trigger 的响应方式设为被动回复

#### Scenario: 多个输入
- **WHEN** 「被动回复」操作收到 3 个 item
- **THEN** 只按第一个 item 生成一次应答

#### Scenario: 响应方式为表达式且求值为被动回复
- **WHEN** 上游 Trigger 的「响应方式」是一个表达式，求值结果为被动回复
- **THEN** 「被动回复」操作照常生成加密应答，不报错

#### Scenario: 响应方式为表达式且求值为立即返回
- **WHEN** 上游 Trigger 的「响应方式」是一个表达式，求值结果为立即返回或为空
- **THEN** 节点报错说明需将 Trigger 的响应方式设为被动回复

#### Scenario: EncodingAESKey 求值后无效
- **WHEN** 上游 Trigger 的 EncodingAESKey 求值后不是合法的密钥
- **THEN** 节点报错指出是哪个 Trigger 的 EncodingAESKey 无效，并提示填写与企业微信管理后台一致的值，不发送应答

### Requirement: 回调地址路径
Wechat WeCom Trigger 的 Webhook URL 路径 SHALL 以 `wechat-wecom` 结尾，URL 验证的 GET 请求与消息回调的 POST 请求使用同一地址。路径以 `wecom` 或 `wechat-work` 结尾的地址 MUST NOT 再由该 Trigger 接收。

#### Scenario: 查看回调地址
- **WHEN** 用户在 Wechat WeCom Trigger 的设置面板中查看 Webhook URL
- **THEN** 测试地址与生产地址的路径都以 `/wechat-wecom` 结尾

#### Scenario: 请求旧地址
- **WHEN** 工作流已激活，企业微信向路径以 `/wecom` 或 `/wechat-work` 结尾的旧地址发起回调
- **THEN** n8n 返回 404，工作流不被触发
