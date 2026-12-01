# official-account/callback Specification

## Purpose

让工作流通过 Wechat OfficialAccount Trigger 接收公众号推送的消息与事件，覆盖以下几个环节：
- URL 验证、验签解密与 AppID 核对；
- 把回调内容转换为结构化数据；
- 按配置立即应答，或以主节点「被动回复」操作生成的消息应答。

## Requirements

### Requirement: Trigger 版本划分
Wechat OfficialAccount Trigger SHALL 同时提供 v1 与 v2，新添加到画布的 Trigger 使用 v2，两个版本的 webhook path 相同。

已保存的 v1 Trigger MUST 保持 v1，执行方式不变：
- POST 回调等待工作流应答；
- 输出结构与此前一致。

#### Scenario: 新建 Trigger
- **WHEN** 用户把 Wechat OfficialAccount Trigger 拖入画布
- **THEN** Trigger 版本为 v2，「响应方式」默认为立即返回

#### Scenario: 打开旧工作流
- **WHEN** 用户打开升级前保存、使用 v1 Trigger 的工作流
- **THEN** Trigger 仍为 v1，表单中没有「响应方式」，回调的处理与输出和升级前一致

### Requirement: Trigger 配置项
v2 Trigger SHALL 提供以下配置项：
- 必填的 Token；
- 「消息加解密方式」：明文模式、兼容模式、安全模式三选一，默认明文模式；
- 只在兼容模式与安全模式下显示、且必填的 EncodingAESKey；
- 「响应方式」：立即返回或被动回复，默认立即返回；
- 必填的 `Wechat OfficialAccount API` 凭证。

两个版本的说明文字 MUST 描述公众号的消息与事件回调，不得沿用无关描述。

#### Scenario: 默认配置
- **WHEN** 用户把 v2 Trigger 拖入画布
- **THEN** 加解密方式为明文模式，响应方式为立即返回，表单不显示 EncodingAESKey

#### Scenario: 选择安全模式
- **WHEN** 用户把加解密方式改为安全模式
- **THEN** 表单显示必填的 EncodingAESKey

### Requirement: 激活时校验回调配置
v2 Trigger SHALL 在工作流激活时校验：
- Token 是 3–32 位英文字母或数字；
- 兼容模式与安全模式下，EncodingAESKey 为 43 个字符，且 base64 解码后为 32 字节。

不合规时 MUST 让激活失败，并在错误信息中说明具体原因与修正方法。明文模式不校验 EncodingAESKey。

#### Scenario: Token 含空格
- **WHEN** 用户把 `abc 123` 填为 Token 后激活工作流
- **THEN** 激活失败，错误信息说明 Token 只能是 3–32 位英文或数字

#### Scenario: EncodingAESKey 少一位
- **WHEN** 加解密方式为安全模式，用户填写了 42 个字符的 EncodingAESKey 后激活工作流
- **THEN** 激活失败，错误信息说明 EncodingAESKey 应为 43 个字符，并提示从公众号后台重新复制

#### Scenario: 明文模式
- **WHEN** 加解密方式为明文模式，Token 合规，EncodingAESKey 为空
- **THEN** 工作流激活成功

### Requirement: 回调 URL 验证
v2 Trigger 收到 GET 请求时，SHALL 用 Token、timestamp 与 nonce 校验 signature，通过后以纯文本原样返回 echostr，且不触发工作流。签名缺失或错误时，MUST 返回 403，不返回 echostr。

#### Scenario: 验证通过
- **WHEN** 公众号后台保存服务器配置，发来签名正确的 GET 请求
- **THEN** Trigger 以纯文本返回 echostr，后台显示配置成功

#### Scenario: 签名错误
- **WHEN** GET 请求的 signature 与计算结果不一致
- **THEN** Trigger 返回 403，不返回 echostr，不触发工作流

### Requirement: 明文模式验签
加解密方式为明文模式时，v2 Trigger 收到 POST 请求 SHALL 用 Token、timestamp 与 nonce 校验 signature。签名参数缺失或签名错误时，MUST 返回 403 并写日志说明原因，不触发工作流。

#### Scenario: 正常消息
- **WHEN** 粉丝发送文本消息，公众号推送签名正确的明文 POST 请求
- **THEN** Trigger 触发工作流

#### Scenario: 缺少签名参数
- **WHEN** POST 请求缺少 signature、timestamp 或 nonce
- **THEN** Trigger 返回 403，不触发工作流

### Requirement: 加密模式验签与解密
加解密方式为兼容模式或安全模式时，v2 Trigger 收到 POST 请求 SHALL 依次完成以下步骤：
1. 用 Token、timestamp、nonce 与请求体中的 Encrypt 校验 msg_signature；
2. 用 EncodingAESKey 解密；
3. 核对明文末尾的 AppID 与凭证中的 AppID 一致；
4. 以解密后的内容作为工作流输入。

处理时 MUST NOT 依赖 signature。签名缺失或错误、AppID 不一致时，MUST 返回 403；解密失败时，MUST 报错说明 EncodingAESKey 可能不一致。这几种情况都不触发工作流。

#### Scenario: 安全模式正常消息
- **WHEN** 后台为安全模式，粉丝发送文本消息，推送的 msg_signature 正确
- **THEN** Trigger 解密消息并触发工作流

#### Scenario: 不依赖 signature
- **WHEN** 安全模式的 POST 请求中 msg_signature 正确，但没有 signature 参数
- **THEN** Trigger 正常触发工作流

#### Scenario: 伪造请求
- **WHEN** POST 请求的 msg_signature 不是对其 Encrypt 计算得到的签名
- **THEN** Trigger 返回 403，不触发工作流

#### Scenario: AppID 不一致
- **WHEN** 凭证的 AppID 为 `wx123`，解密明文末尾的 AppID 为 `wx456`
- **THEN** Trigger 返回 403，日志说明 AppID 不一致，不触发工作流

#### Scenario: 兼容模式以密文为准
- **WHEN** 后台为兼容模式，请求体同时包含明文字段与 Encrypt
- **THEN** 工作流输入来自解密后的 Encrypt 内容

### Requirement: 加解密方式不一致时拒绝
v2 Trigger SHALL 在以下两种情况下返回 403，并在日志中写明公众号后台的实际模式以及应改成的节点配置，不触发工作流：
- 配置为明文模式，但请求带有 `encrypt_type=aes`；
- 配置为兼容模式或安全模式，但请求没有 `encrypt_type=aes`。

#### Scenario: 后台已开启安全模式
- **WHEN** 节点配置为明文模式，收到带 `encrypt_type=aes` 的请求
- **THEN** Trigger 返回 403，日志提示后台已开启兼容或安全模式，需要把节点的加解密方式改为对应模式

#### Scenario: 后台仍是明文模式
- **WHEN** 节点配置为安全模式，收到不带 `encrypt_type` 的请求
- **THEN** Trigger 返回 403，日志提示后台是明文模式

### Requirement: 只接受 XML 数据格式
v2 Trigger SHALL 只处理 XML 格式的回调。请求体为 JSON 时 MUST 返回 403，日志提示把公众号后台消息推送的数据格式改为 XML，且不触发工作流。

#### Scenario: 后台数据格式为 JSON
- **WHEN** 公众号后台的数据格式设为 JSON，推送的请求体是 JSON
- **THEN** Trigger 返回 403，日志提示改为 XML，不触发工作流

### Requirement: 回调内容解析
v2 Trigger SHALL 把回调 XML 转换为 JSON 作为工作流输入，三种加解密方式的输出结构 MUST 相同，规则如下：
- 字段名统一转为小写；
- 嵌套元素递归转换为嵌套对象，重复出现的同名元素转换为数组；
- CDATA 文本原样保留为字符串，不得压缩其中的空白或换行；
- 微信推送粉丝文本时不拆分其中的 `]]>`。CDATA 中出现未拆分的 `]]>` 时，MUST 以紧跟闭合标签的 `]]>` 作为 CDATA 的结束，完整保留原文，不得截断或解析失败；粉丝文本本身含 `]]></标签名>` 或 `]]><![CDATA[` 这类与 XML 结构相同的片段时无法区分，不在此保证范围内。已知限制：明文模式与兼容模式下，如果 `]]>` 之后还有 `<` 或 `&`，n8n 会在调用节点之前因无法解析请求体而返回 422，节点收不到这条消息；安全模式不受影响；
- 安全整数范围内的整数转为数值，超出范围的数字（如 MsgId）以字符串保留。

#### Scenario: 普通文本消息
- **WHEN** 回调包含 ToUserName、FromUserName、CreateTime、MsgType、Content、MsgId
- **THEN** 工作流输入包含 tousername、fromusername、createtime、msgtype、content、msgid 字段，其中 createtime 为数值

#### Scenario: 多行文本
- **WHEN** 粉丝发送的文本为"第一行"、空一行、再"第二行"
- **THEN** 工作流输入中的 content 保留原有的换行与空行

#### Scenario: 嵌套事件
- **WHEN** 回调是包含 SendPicsInfo/PicList/item 结构、且有多个 item 的拍照发图事件
- **THEN** 工作流输入中 sendpicsinfo.piclist.item 是数组，每个元素保留其内部的全部字段

#### Scenario: 超长 MsgId
- **WHEN** 回调的 MsgId 为 `7225616052734251018`
- **THEN** 工作流输入中的 msgid 为字符串 `"7225616052734251018"`

#### Scenario: 安全模式下粉丝文本含 CDATA 结束符
- **WHEN** 加解密方式为安全模式，粉丝发送 `a ]]> b < c`，解密后的 Content 为 `<![CDATA[a ]]> b < c]]>`
- **THEN** Trigger 正常触发工作流，工作流输入中的 content 为 `a ]]> b < c`

#### Scenario: 明文模式下粉丝文本含 CDATA 结束符
- **WHEN** 加解密方式为明文模式，粉丝发送 `asjx]]>jjhs`，`]]>` 之后没有 `<` 或 `&`
- **THEN** Trigger 正常触发工作流，工作流输入中的 content 为 `asjx]]>jjhs`

#### Scenario: 不同模式结构相同
- **WHEN** 同一条消息分别以明文模式和安全模式推送
- **THEN** 两次的工作流输入完全相同

### Requirement: 立即返回模式
「响应方式」为立即返回时，v2 Trigger SHALL 在校验通过后，立即以 HTTP 200 和空响应体应答微信，再执行工作流。工作流的执行结果和耗时 MUST 不影响这次应答。

#### Scenario: 工作流耗时较长
- **WHEN** 响应方式为立即返回，工作流需要执行 30 秒
- **THEN** 微信在 5 秒内收到空响应，不会重试，工作流只执行一次

### Requirement: 被动回复模式
「响应方式」为被动回复时，v2 Trigger SHALL 不自行应答，而是等待工作流中的「被动回复」操作生成应答，并把它作为这次回调的响应返回。

#### Scenario: 正常被动回复
- **WHEN** 响应方式为被动回复，工作流在 2 秒内执行到「被动回复」操作
- **THEN** 微信收到该操作生成的应答，粉丝在公众号会话中看到回复

### Requirement: 被动回复消息
主节点 v2 的「被动回复」资源 SHALL 支持回复以下六种消息：文本、图片、语音、视频、音乐、图文。具体约定如下：
- 接收方与发送方默认取自回调数据，用户可以覆盖；
- 上游 Trigger 为明文模式时，以明文 XML 应答；为兼容模式或安全模式时，以主节点所选凭证中的 AppID 生成加密 XML 应答；
- 内容中的 `<`、`>`、`&`、`]]>` MUST 原样送达粉丝。微信只读取元素的第一段内容，拆成多段 CDATA 会被截断，因此不含 `]]>` 的文本放在单段 CDATA 中，含 `]]>` 的文本 MUST 改用实体转义（`&amp;`、`&lt;`、`&gt;`）且不使用 CDATA；
- 节点输出回复内容，以及 `success`、`responded` 两个标识。

#### Scenario: 回复文本
- **WHEN** 上游 Trigger 为明文模式，用户添加「回复文本消息」并填写"已收到"
- **THEN** 粉丝看到"已收到"，节点输出中包含回复内容，且 success 与 responded 均为 true

#### Scenario: 安全模式回复
- **WHEN** 上游 Trigger 为安全模式
- **THEN** 应答体包含 Encrypt、MsgSignature、TimeStamp、Nonce；解密后得到回复明文，明文末尾的 AppID 与主节点凭证中的一致

#### Scenario: 内容含 CDATA 结束符
- **WHEN** 回复的文本内容为 `a < b ]]> c`，后面还有第二行
- **THEN** 应答 XML 合法，Content 不拆成多段 CDATA，粉丝看到的两行文本与填写的完全一致

#### Scenario: 内容含特殊字符
- **WHEN** 回复的文本内容为 `a < b & c > d`
- **THEN** 粉丝看到的文本为 `a < b & c > d`，不出现 `&lt;`、`&amp;`、`&gt;` 等转义形式

#### Scenario: 回复图文
- **WHEN** 用户选择「回复图文消息」并添加两篇文章
- **THEN** 应答中的 ArticleCount 为 2，Articles 依次包含这两篇文章

### Requirement: 被动回复前置条件
主节点 v2 的「被动回复」操作 SHALL 只在上游有唯一一个 Wechat OfficialAccount Trigger 的工作流中执行。上游 Trigger 按节点类型识别，与节点名称无关；Trigger 参数中的表达式会先求值再使用。

条件不满足时，MUST 报错说明原因：
- 没有上游 Trigger；
- 有多个上游 Trigger；
- 上游 Trigger 为 v2 且「响应方式」为立即返回。

上游是 v1 Trigger 时，视为被动回复。输入有多个 item 时，只有第一个 item 生成应答。

#### Scenario: Trigger 已改名
- **WHEN** 用户把上游 Trigger 改名为「公众号消息」
- **THEN** 「被动回复」仍能找到该 Trigger 并正常应答

#### Scenario: 没有上游 Trigger
- **WHEN** 「被动回复」操作所在的工作流不是由 Wechat OfficialAccount Trigger 触发
- **THEN** 节点报错，说明该操作需要由 Wechat OfficialAccount Trigger 触发

#### Scenario: 上游有多个 Trigger
- **WHEN** 「被动回复」的上游有两个 Wechat OfficialAccount Trigger
- **THEN** 节点报错，列出这两个 Trigger 的名称，并提示把「被动回复」拆到各自的分支中

#### Scenario: Trigger 为立即返回
- **WHEN** 上游 v2 Trigger 的响应方式为立即返回
- **THEN** 节点报错，说明需要把 Trigger 的响应方式设为被动回复

#### Scenario: 上游为 v1 Trigger
- **WHEN** 主节点 v2 的「被动回复」上游是 v1 Trigger
- **THEN** 节点按被动回复正常应答

#### Scenario: 多个输入
- **WHEN** 「被动回复」操作收到 3 个 item
- **THEN** 只按第一个 item 生成一次应答，其余 item 的输出标明未发送

### Requirement: 音乐回复的元素
两个版本的主节点中，「回复音乐消息」SHALL 把标题、描述、音乐链接、高质量音乐链接与缩略图媒体文件ID 放在 `<Music>` 元素中应答。v1 被动回复的其他行为保持不变。

#### Scenario: v1 回复音乐
- **WHEN** v1 主节点执行「回复音乐消息」
- **THEN** 应答明文中包含 `<Music>` 元素，不再出现 `<Video>` 元素
