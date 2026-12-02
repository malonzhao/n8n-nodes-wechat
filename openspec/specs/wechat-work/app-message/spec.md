# wechat-work/app-message Specification

## Purpose

让工作流以企业微信自建应用的身份向成员、部门或标签发送、撤回应用消息，并提供应用消息所需的临时素材上传、图片上传与素材下载能力。

## Requirements

### Requirement: 应用消息接收范围
「发送应用消息」SHALL 支持按成员 UserID、部门 ID、标签 ID 指定接收范围，三者可组合；成员中填写 `@all` 时 MUST 发送给应用可见范围内的全部成员；三者都为空时 MUST 在本地报错且不发起请求。

#### Scenario: 发送给多个成员
- **WHEN** 用户在成员中填写 `zhangsan` 与 `lisi`
- **THEN** 请求中的 touser 为 `zhangsan|lisi`

#### Scenario: 全部成员
- **WHEN** 用户在成员中填写 `@all`
- **THEN** 请求中的 touser 为 `@all`

#### Scenario: 未指定接收范围
- **WHEN** 成员、部门、标签都未填写
- **THEN** 节点报错说明至少需要指定一种接收范围，且不调用企业微信接口

### Requirement: 应用 AgentId
「发送应用消息」SHALL 使用 `Wechat Work API` 凭证中配置的 AgentId 作为发送应用；凭证未配置 AgentId 时 MUST 在本地报错并提示在凭证中补充。

#### Scenario: 凭证已配置 AgentId
- **WHEN** 凭证的 AgentId 为 `1000002`
- **THEN** 请求中的 agentid 为 1000002

#### Scenario: 凭证缺少 AgentId
- **WHEN** 凭证未填写 AgentId，用户执行「发送应用消息」
- **THEN** 节点报错提示需要在凭证中填写 AgentId，且不调用企业微信接口

### Requirement: 应用消息类型
「发送应用消息」SHALL 支持文本、Markdown、图片、语音、视频、文件、文本卡片、图文与模板卡片消息；图片、语音、视频、文件消息以 media_id 指定素材，图文消息包含 1 到 8 篇文章，模板卡片以 JSON 对象填写。

#### Scenario: 文本卡片
- **WHEN** 用户选择文本卡片并填写标题、描述、跳转链接与按钮文字
- **THEN** 请求的 msgtype 为 `textcard`，textcard 中包含这四个字段

#### Scenario: 视频消息
- **WHEN** 用户选择视频并填写 media_id、标题与描述
- **THEN** 请求中的 video 包含 media_id、title、description

#### Scenario: 模板卡片 JSON 非法
- **WHEN** 用户填写的模板卡片内容不是合法 JSON 对象
- **THEN** 节点报错且不调用企业微信接口

### Requirement: 应用消息发送选项
「发送应用消息」SHALL 提供可选的保密消息、ID 转译、重复消息检查及其检查间隔选项；用户未设置的选项 MUST 不出现在请求中，由企业微信使用默认值。

#### Scenario: 开启保密消息
- **WHEN** 用户开启保密消息
- **THEN** 请求中的 safe 为 1

#### Scenario: 开启重复消息检查
- **WHEN** 用户开启重复消息检查并设置间隔 600 秒
- **THEN** 请求中 enable_duplicate_check 为 1，duplicate_check_interval 为 600

### Requirement: 部分接收人无效
企业微信接受了发送请求但返回无效或未授权的接收人列表时，节点 SHALL 视为成功，并在输出中原样保留 invaliduser、invalidparty、invalidtag、unlicenseduser 与 msgid 字段。

#### Scenario: 部分 UserID 不存在
- **WHEN** 接收人包含一个不存在的 UserID，企业微信返回 errcode 0 且 invaliduser 为该 UserID
- **THEN** 节点执行成功，输出中的 invaliduser 为该 UserID，msgid 可用于后续撤回

### Requirement: 撤回应用消息
系统 SHALL 提供「撤回应用消息」操作，按 msgid 撤回 24 小时内发送的应用消息。

#### Scenario: 撤回成功
- **WHEN** 用户填写一条 1 小时前发送的消息的 msgid 并执行撤回
- **THEN** 企业微信返回 errcode 0，成员端该消息被撤回

#### Scenario: 超过撤回时限
- **WHEN** 用户撤回一条 2 天前发送的消息
- **THEN** 节点按接口错误报错，包含企业微信返回的 errcode 与 errmsg

### Requirement: 上传临时素材
「素材管理」SHALL 提供「上传临时素材」操作，用户选择图片、语音、视频或文件类型，并指定输入 item 中的二进制字段；上传成功后 MUST 输出企业微信返回的 type、media_id 与 created_at。

#### Scenario: 上传文件
- **WHEN** 用户选择文件类型并指定二进制字段 `data`
- **THEN** 节点以 multipart 上传该文件，输出中的 media_id 可直接用于发送文件消息

#### Scenario: 二进制无扩展名
- **WHEN** 二进制数据的文件名没有扩展名，但有可识别的 MIME 类型
- **THEN** 上传时的文件名会根据 MIME 类型补上扩展名

#### Scenario: JPEG 图片补全为 jpg
- **WHEN** 二进制数据的文件名为 `photo`，MIME 类型为 `image/jpeg`
- **THEN** 上传时的文件名为 `photo.jpg`，不是 `photo.jpeg`

#### Scenario: 无法识别的 MIME 类型
- **WHEN** 二进制数据的文件名为 `photo`，MIME 类型为 `application/x-unknown`
- **THEN** 上传时的文件名仍为 `photo`，不补扩展名

#### Scenario: MP3 补全为 mp3
- **WHEN** 用户选择文件类型，二进制数据的文件名为 `voice`、MIME 类型为 `audio/mpeg`，且没有扩展名
- **THEN** 上传时的文件名为 `voice.mp3`，不是 `voice.mpga`，接收方看到的文件名为 `voice.mp3`

#### Scenario: n8n 推断出的 mpga
- **WHEN** 二进制数据由 n8n 生成，文件名为 `speech`、MIME 类型为 `audio/mpeg`，扩展名为 n8n 按 MIME 推断出的 `mpga`
- **THEN** 上传时的文件名为 `speech.mp3`

#### Scenario: 文件名已以 .mpga 结尾
- **WHEN** 二进制数据的文件名为 `clip.mpga`，扩展名为 `mpga`
- **THEN** 上传时的文件名仍为 `clip.mpga`

### Requirement: 上传图片
「素材管理」SHALL 提供「上传图片」操作，把二进制字段中的图片上传为永久图片，并输出企业微信返回的图片 URL。

#### Scenario: 上传图片获取 URL
- **WHEN** 用户指定二进制字段 `data` 中的一张 JPG 图片执行上传图片
- **THEN** 节点输出中包含该图片的永久 url

### Requirement: 获取临时素材
「素材管理」SHALL 提供「获取临时素材」操作，按 media_id 下载素材，并以二进制数据输出，保留企业微信返回的文件名与 MIME 类型；企业微信返回 JSON 错误时 MUST 按接口错误处理。

#### Scenario: 下载成功
- **WHEN** 用户填写一个有效的图片 media_id
- **THEN** 节点输出一个二进制字段 `data`，其文件名和 MIME 类型与企业微信响应头一致

#### Scenario: media_id 已过期
- **WHEN** 用户填写一个已超过 3 天有效期的 media_id，企业微信返回 errcode 不为 0 的 JSON
- **THEN** 节点按接口错误报错，而不是输出一个内容为 JSON 的二进制文件

### Requirement: 素材上传失败的排查提示
「素材管理」的操作因以下 errcode 失败时，错误说明 SHALL 附带对应的排查提示。提示按企业微信官方错误码的含义编写，MUST NOT 套用公众号同名 errcode 的含义。

| errcode | 提示要点 |
|---|---|
| 40004 | 文件类型不满足要求 |
| 40005 | 素材类型只能为 image、voice、video、file |
| 40006 | 文件须大于 5 字节且不超过上限 |
| 40009 | 图片超限，上传图片为 5B 到 2MB |
| 40011 | 视频不超过 10MB |
| 40123 | 图片已损坏或无效 |
| 41090 | 视频须为有效的 MP4 |
| 44001 | 二进制数据为空 |
| 45001 | 文件超过大小上限 |
| 45007 | 语音不超过 60 秒 |
| 301016 | 语音不符合要求 |
| 301017 | 语音只支持 AMR，MP3 改用文件类型 |

#### Scenario: MP3 以语音类型上传
- **WHEN** 用户在「上传临时素材」中选择语音类型上传一个 MP3 文件，接口返回 errcode 301017
- **THEN** 错误信息包含 301017 与 errmsg，错误说明提示语音只支持 AMR，MP3 可改用文件类型上传

#### Scenario: 同一 errcode 不套用公众号的含义
- **WHEN** 「素材管理」的操作返回 errcode 40137（企业微信表示应用服务到期）
- **THEN** 错误信息包含 40137 与 errmsg，错误说明中没有公众号「不支持的图片格式」的提示

#### Scenario: 批量上传时个别文件失败
- **WHEN** 节点开启「出错时继续」，3 个 item 依次「上传图片」，第 2 个返回 errcode 40009
- **THEN** 第 1、3 个输出图片 url，第 2 个输出的 `error` 包含 40009，`description` 为对应的排查提示

### Requirement: 素材上传前校验二进制字段
「上传临时素材」「上传图片」SHALL 在发出任何请求前，确认输入 item 中有「二进制字段」所指定的二进制数据。没有时 MUST 报错，错误信息包含参数显示名「二进制字段」与填写的字段名，错误说明指引用户在输入面板中核对字段名。该 item MUST NOT 发出任何请求，包括获取 access_token。

#### Scenario: 输入 item 没有二进制数据
- **WHEN** 输入 item 只有 JSON，用户执行「上传图片」，「二进制字段」为 `data`
- **THEN** 节点报错，错误信息指明「二进制字段」与 `data`，没有发出任何请求

#### Scenario: 批量上传时个别 item 缺少二进制数据
- **WHEN** 节点开启「出错时继续」，3 个 item 中第 2 个没有二进制数据，执行「上传临时素材」
- **THEN** 第 1、3 个正常上传并输出结果，第 2 个输出指明「二进制字段」的错误，节点只发出 2 次上传请求
