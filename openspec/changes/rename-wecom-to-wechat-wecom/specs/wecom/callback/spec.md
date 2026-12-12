# Spec Delta

## MODIFIED Requirements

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

### Requirement: 接收方校验
Trigger 选择了 `Wechat WeCom API` 凭证时，SHALL 校验解密明文末尾的 receiveid 与凭证中的 corpid 一致，不一致时 MUST 拒绝请求；未选择凭证时跳过该校验。

#### Scenario: receiveid 一致
- **WHEN** Trigger 选择了 corpid 为 `ww123` 的凭证，回调明文的 receiveid 为 `ww123`
- **THEN** Trigger 正常触发工作流

#### Scenario: receiveid 不一致
- **WHEN** Trigger 选择了 corpid 为 `ww123` 的凭证，回调明文的 receiveid 为 `ww456`
- **THEN** Trigger 拒绝请求，不触发工作流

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
