# Spec Delta

## MODIFIED Requirements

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

### Requirement: 被动回复消息
Wechat Work 节点的「被动回复」资源 SHALL 支持回复文本、图片、语音、视频与图文消息，并使用上游 Trigger 的 Token 与 EncodingAESKey 生成加密 XML 应答；接收方与发送方默认取自回调数据，用户可覆盖。应答明文中，不含 `]]>` 的文本 SHALL 放在单段 CDATA 中，`<`、`>`、`&` 原样写入；含 `]]>` 的文本 MUST 改用实体转义（`&amp;`、`&lt;`、`&gt;`）且不使用 CDATA，因为微信只读取元素的第一段内容，拆成多段 CDATA 会被截断。

#### Scenario: 回复文本
- **WHEN** 用户在 Trigger 之后添加「被动回复 - 文本」并填写"已收到"
- **THEN** 发起消息的成员在应用会话中看到"已收到"，节点输出中包含回复内容与成功标识

#### Scenario: 回复图文
- **WHEN** 用户选择图文回复并添加两篇文章
- **THEN** 应答明文中的 ArticleCount 为 2，Articles 依次包含这两篇文章

#### Scenario: 内容含 CDATA 结束符
- **WHEN** 回复的文本内容为 `a]]>b]]>c`
- **THEN** 应答明文中的 Content 不使用 CDATA，按 XML 解析后的文本为 `a]]>b]]>c`
