# Spec Delta

## MODIFIED Requirements

### Requirement: 被动回复消息

Wechat Work 节点的「被动回复」资源 SHALL 支持回复文本、图片、语音、视频与图文消息，并使用上游 Trigger 的 Token 与 EncodingAESKey 生成加密 XML 应答；接收方与发送方默认取自回调数据，用户可覆盖。应答明文中，不含 `]]>` 的文本 SHALL 放在单段 CDATA 中，`<`、`>`、`&` 原样写入；含 `]]>` 的文本 MUST 改用实体转义（`&amp;`、`&lt;`、`&gt;`）且不使用 CDATA，因为微信只读取元素的第一段内容，拆成多段 CDATA 会被截断。

#### Scenario: 回复文本消息

- **WHEN** 用户在 Trigger 之后添加「回复文本消息」并填写"已收到"
- **THEN** 发起消息的成员在应用会话中看到"已收到"，节点输出中包含回复内容与成功标识

#### Scenario: 回复图文消息

- **WHEN** 用户选择「回复图文消息」并添加两篇文章
- **THEN** 应答明文中的 ArticleCount 为 2，Articles 依次包含这两篇文章

#### Scenario: 内容含 CDATA 结束符

- **WHEN** 回复的文本内容为 `a]]>b]]>c`
- **THEN** 应答明文中的 Content 不使用 CDATA，按 XML 解析后的文本为 `a]]>b]]>c`
