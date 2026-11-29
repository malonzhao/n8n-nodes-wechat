# wechat-work/message-push Specification

## Purpose

让工作流通过企业微信内部群聊中「消息推送」（原「群机器人」，企业微信 v4.1.41 起更名）的 Webhook key 向该群推送文本、Markdown、图片、图文、文件、语音和模板卡片消息，无需企业应用的 corpid 与 secret。智能机器人不在本能力范围内。

## Requirements

### Requirement: 名称与参数说明
消息推送相关的资源、操作、参数说明与错误信息 SHALL 统一使用「消息推送」：资源显示为「消息推送（原群机器人）」，操作显示为「推送群消息」；除「原群机器人」这一处说明外，用户可见文字 MUST 不再出现「群机器人」。参数说明 MUST 与企业微信「消息推送配置说明」一致，至少注明：markdown_v2 不支持 `<@userid>` 与字体颜色，语音只支持 AMR 格式、不超过 2MB 且播放长度不超过 60 秒，模板卡片只支持 text_notice 与 news_notice。

#### Scenario: 选择资源
- **WHEN** 用户在 Wechat Work 节点中打开资源列表
- **THEN** 列表中显示「消息推送（原群机器人）」，选择后操作列表显示「推送群消息」

#### Scenario: 查看参数说明
- **WHEN** 用户选择 MarkdownV2 或模板卡片类型
- **THEN** 参数说明分别注明 markdown_v2 不支持 `<@userid>` 与字体颜色、模板卡片只支持 text_notice 与 news_notice

### Requirement: 发送文本消息
系统 SHALL 支持发送文本消息，用户可填写消息内容，并可选填需要 @ 的成员 UserID 列表与手机号列表；列表中填写 `@all` 时 MUST 提醒群内所有人。未填写的提醒列表 MUST 不出现在请求中。

#### Scenario: 普通文本
- **WHEN** 用户选择文本类型并填写内容"构建完成"
- **THEN** 群内收到内容为"构建完成"的文本消息，节点输出企业微信的响应

#### Scenario: 提醒指定成员
- **WHEN** 用户在 @ 成员列表中填写 `zhangsan` 和 `@all`
- **THEN** 请求中的 mentioned_list 为 `["zhangsan", "@all"]`

#### Scenario: 未填写提醒列表
- **WHEN** 用户只填写内容，不填写任何提醒列表
- **THEN** 请求中不包含 mentioned_list 与 mentioned_mobile_list

### Requirement: 发送 Markdown 消息
系统 SHALL 支持发送 Markdown 与 MarkdownV2 两种消息，两者 MUST 作为不同的消息类型供用户选择，并按所选类型构造请求。

#### Scenario: Markdown
- **WHEN** 用户选择 Markdown 类型并填写内容
- **THEN** 请求的 msgtype 为 `markdown`，内容位于 markdown.content

#### Scenario: MarkdownV2
- **WHEN** 用户选择 MarkdownV2 类型并填写内容
- **THEN** 请求的 msgtype 为 `markdown_v2`，内容位于 markdown_v2.content

### Requirement: 发送图片消息
系统 SHALL 支持从输入 item 的指定二进制字段读取图片，自动计算其 base64 编码与 md5 后发送；图片超过 2MB 时 MUST 在本地报错且不发起请求。

#### Scenario: 发送二进制图片
- **WHEN** 输入 item 的 `data` 字段是一张 500KB 的 PNG，用户选择图片类型并指定字段 `data`
- **THEN** 请求中的 image.base64 为该图片的 base64 编码，image.md5 为该图片原始内容的 md5

#### Scenario: 图片过大
- **WHEN** 指定的二进制字段是一张 3MB 的图片
- **THEN** 节点报错说明图片不能超过 2MB，且不调用企业微信接口

#### Scenario: 字段不存在
- **WHEN** 输入 item 中不存在用户指定的二进制字段
- **THEN** 节点报错并指出缺失的字段名

### Requirement: 发送图文消息
系统 SHALL 支持发送包含 1 到 8 篇文章的图文消息，每篇文章包含标题、跳转链接以及可选的描述和图片链接；文章数量超出范围时 MUST 在本地报错。

#### Scenario: 两篇文章
- **WHEN** 用户添加两篇文章并填写标题和链接
- **THEN** 请求中的 news.articles 依次包含这两篇文章

#### Scenario: 超过 8 篇
- **WHEN** 用户添加了 9 篇文章
- **THEN** 节点报错说明最多 8 篇，且不调用企业微信接口

### Requirement: 发送文件与语音消息
系统 SHALL 支持发送文件消息和语音消息，用户可以直接填写 media_id，也可以指定二进制字段；选择二进制字段时 MUST 先通过消息推送的上传接口上传文件，再用返回的 media_id 发送。「媒体文件ID」的说明 MUST 注明只能使用同一个消息推送上传得到的 media_id，不能使用「素材管理」上传得到的 media_id。

#### Scenario: 直接使用 media_id
- **WHEN** 用户选择文件类型并填写已有的 media_id
- **THEN** 系统只调用一次发送接口，请求中的 file.media_id 为用户填写的值

#### Scenario: 从二进制自动上传
- **WHEN** 用户选择语音类型并指定二进制字段 `data`
- **THEN** 系统先以 voice 类型上传该文件，再用返回的 media_id 发送语音消息，节点输出中包含该 media_id

#### Scenario: 上传失败
- **WHEN** 自动上传返回 errcode 不为 0
- **THEN** 节点报错并包含上传接口返回的 errcode 与 errmsg，且不调用发送接口

### Requirement: 发送模板卡片消息
系统 SHALL 支持以 JSON 形式填写模板卡片内容并原样作为 template_card 发送；内容不是合法 JSON 对象时 MUST 在本地报错。

#### Scenario: 合法 JSON
- **WHEN** 用户填写包含 card_type 等字段的 JSON 对象
- **THEN** 请求中的 template_card 与用户填写的对象一致

#### Scenario: 非法 JSON
- **WHEN** 用户填写的内容无法解析为 JSON 对象
- **THEN** 节点报错说明模板卡片内容不是合法 JSON，且不调用企业微信接口

### Requirement: key 无效提示
消息推送接口返回 errcode 93000 时，系统 SHALL 报错，错误信息 MUST 提示核对 key：应为内部群聊「消息推送」Webhook 地址中 `key=` 之后的 36 位字符，不是智能机器人的 BotID、Secret、Token 或 EncodingAESKey，且该消息推送未被移出群聊或停用。该提示 MUST 只在使用消息推送凭证的请求中出现。

#### Scenario: key 错误
- **WHEN** 凭证中的 key 不对应任何消息推送，发送接口返回 errcode 93000
- **THEN** 节点报错，错误信息包含 93000 以及上述核对提示

### Requirement: 频率超限提示
消息推送接口返回 errcode 45009 时，系统 SHALL 报错，错误信息 MUST 说明每个消息推送每分钟最多发送 20 条消息；系统 MUST 不在节点内自动排队或延迟发送。

#### Scenario: 超出频率
- **WHEN** 一分钟内发送第 21 条消息，企业微信返回 errcode 45009
- **THEN** 节点报错，错误信息包含 45009 以及每分钟 20 条的限制说明
