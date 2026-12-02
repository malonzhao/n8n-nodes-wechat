# clawbot/media Specification

## Purpose

定义 ClawBot 媒体内容的收发：Wechat ClawBot Trigger 如何把用户发来的图片、语音、文件、视频下载解密为二进制数据，以及「发送媒体消息」操作如何把工作流中的二进制数据加密上传后发给用户。

## Requirements

### Requirement: 下载媒体开关
Wechat ClawBot Trigger SHALL 提供开关「下载媒体」，默认关闭；开启后才显示「二进制字段」（默认 `data`）与「文件大小上限」两个参数。关闭时 Trigger MUST NOT 请求媒体 CDN，输出与未提供该开关时相同。开启时，Trigger MUST 下载并解密消息 `item_list` 中第一个图片、语音、文件或视频内容项，再触发工作流，并把内容放进「二进制字段」指定的二进制字段。

#### Scenario: 默认关闭
- **WHEN** 「下载媒体」未开启，用户发送一张图片
- **THEN** 工作流被触发，输出只有原始消息，没有二进制数据，Trigger 没有请求 CDN

#### Scenario: 从属参数
- **WHEN** 用户在 Trigger 中开启「下载媒体」
- **THEN** 表单显示「二进制字段」与「文件大小上限」；关闭后这两个参数不再显示

#### Scenario: 下载图片
- **WHEN** 「下载媒体」开启，用户发送一张图片
- **THEN** 输出 item 的 `json` 为原始消息，二进制字段 `data` 为解密后的图片

#### Scenario: 自定义二进制字段
- **WHEN** 「二进制字段」填为 `attachment`，用户发送一个文件
- **THEN** 解密后的文件在二进制字段 `attachment` 中

#### Scenario: 文本消息
- **WHEN** 「下载媒体」开启，用户发送一条不引用任何消息的文本
- **THEN** 输出没有二进制数据，Trigger 没有请求 CDN

#### Scenario: 引用媒体的文本
- **WHEN** 「下载媒体」开启，用户引用之前发过的一张图片并发送文本「这张图里是什么」
- **THEN** 输出没有二进制数据，`json` 中没有 `media_download_error`，Trigger 没有请求 CDN；`ref_msg` 按接口返回原样输出

#### Scenario: 被过滤的消息
- **WHEN** 「下载媒体」开启，「消息类型」只选择文本，用户发送一张图片
- **THEN** 工作流不被触发，Trigger 没有请求 CDN

### Requirement: 媒体解密
Trigger SHALL 用 AES-128-ECB（PKCS#7 填充）解密下载到的内容。密钥取自媒体引用的 `aes_key`，MUST 同时接受「16 字节密钥的 base64」与「32 位十六进制密钥字符串的 base64」两种形式。图片 MUST 优先使用 `image_item.aeskey`（十六进制）；图片没有任何密钥时，下载到的内容直接作为图片输出。

#### Scenario: 十六进制字符串形式的密钥
- **WHEN** 文件消息的 `aes_key` 是 32 位十六进制字符串的 base64
- **THEN** 二进制字段的内容与用户发送的原文件逐字节一致

#### Scenario: 原始字节形式的密钥
- **WHEN** 图片消息只有 `media.aes_key`，其值是 16 字节密钥的 base64
- **THEN** 二进制字段的内容与原图逐字节一致

#### Scenario: 图片密钥优先级
- **WHEN** 图片消息同时带有 `image_item.aeskey` 与 `media.aes_key`
- **THEN** Trigger 使用 `image_item.aeskey` 解密

#### Scenario: 未加密的图片
- **WHEN** 图片消息没有 `image_item.aeskey`，也没有 `media.aes_key`
- **THEN** 二进制字段的内容就是从 CDN 下载到的内容

### Requirement: 二进制数据的文件名与类型
下载得到的二进制数据 SHALL 带有文件名与 MIME 类型：文件消息使用 `file_item.file_name`，类型按文件名与内容识别；图片的类型按内容识别，文件名为 `image` 加对应的扩展名；视频为 `video.mp4`、`video/mp4`；语音保持微信下发的原始 SILK 编码，不做转码，为 `voice.silk`、`audio/silk`。

#### Scenario: 文件消息
- **WHEN** 用户发送名为「报价单.pdf」的文件
- **THEN** 二进制数据的文件名为「报价单.pdf」，MIME 类型为 `application/pdf`

#### Scenario: 图片消息
- **WHEN** 用户发送一张 JPEG 图片
- **THEN** 二进制数据的 MIME 类型为 `image/jpeg`，文件名为 `image.jpg`

#### Scenario: 语音消息
- **WHEN** 用户发送一条语音
- **THEN** 二进制数据的 MIME 类型为 `audio/silk`，内容是解密后的 SILK 数据，`voice_item.text` 中的转写文本仍在 `json` 中

### Requirement: 文件大小上限
「文件大小上限」SHALL 以 MB 为单位，默认 100，最小为 1；取值小于 1 时 Trigger MUST 激活失败并指明「文件大小上限」。消息声明的大小超过上限时 Trigger MUST NOT 发起下载；下载过程中已接收的数据超过上限时 MUST 立即中断下载，不把整个文件读入内存。两种情况都不输出该媒体的二进制数据，并按「下载失败不丢消息」处理。

#### Scenario: 声明大小超限
- **WHEN** 上限为 10 MB，用户发送一个声明大小为 30 MB 的文件
- **THEN** Trigger 不请求 CDN，工作流被触发，输出带有说明文件超过上限的失败原因

#### Scenario: 未声明大小
- **WHEN** 上限为 10 MB，消息没有声明大小，CDN 返回的内容超过 10 MB
- **THEN** 下载在接收的数据超过上限时被中断，工作流被触发，输出带有说明文件超过上限的失败原因

#### Scenario: 未超限
- **WHEN** 上限为 100 MB，用户发送一个 5 MB 的视频
- **THEN** 输出带有该视频的二进制数据

### Requirement: 下载失败不丢消息
媒体下载失败、解密失败、缺少下载地址或密钥、超过大小上限、超过下载时限时，Trigger SHALL 仍然为该消息触发工作流：`json` 为原始消息并增加字段 `media_download_error` 说明原因，不带二进制数据。失败 MUST 写入 n8n 日志，MUST NOT 使后续消息停止收取。下载成功时 `json` MUST NOT 包含该字段。

#### Scenario: CDN 返回错误
- **WHEN** 「下载媒体」开启，CDN 对下载请求返回 HTTP 404
- **THEN** 工作流被触发，`json.media_download_error` 说明下载失败与状态码，输出没有二进制数据

#### Scenario: 缺少密钥
- **WHEN** 语音消息没有 `media.aes_key`
- **THEN** 工作流被触发，`json.media_download_error` 说明缺少解密密钥

#### Scenario: 失败后继续收取
- **WHEN** 一次长轮询返回两条图片消息，第一条下载失败
- **THEN** 工作流按顺序被触发两次，第一次带失败原因，第二次带图片的二进制数据

### Requirement: 下载被打断时不丢消息也不重复
一次长轮询返回的消息 SHALL 按顺序逐条处理：不需要下载的立即触发，需要下载的在下载结束后触发，排在它后面的消息等它结束。该次返回的游标 MUST 在这一批的媒体全部处理完之后才保存。下载被工作流停用、n8n 停止或崩溃打断时，这批消息在下次收取时重新下发，其中已经触发过的消息 MUST NOT 再次触发。

#### Scenario: 媒体前面的消息不等待
- **WHEN** 一次长轮询依次返回一条文本与一条视频，「下载媒体」开启
- **THEN** 文本立即触发工作流，不等视频下载；视频下载完成后再触发一次，带视频的二进制数据

#### Scenario: 媒体后面的消息保持顺序
- **WHEN** 一次长轮询依次返回一条视频与一条文本
- **THEN** 视频下载完成并触发工作流之后，文本才触发

#### Scenario: 下载中停用后重新激活
- **WHEN** 一次长轮询依次返回一条文本与一条图片，文本已经触发、图片正在下载时用户停用工作流，随后重新激活
- **THEN** 停用时图片没有触发工作流；重新激活后图片被重新收取并触发一次，文本没有再次触发

### Requirement: 下载时限
Trigger SHALL 中断连续 30 秒没有收到数据的下载，以及总时长超过 5 分钟的下载，并按「下载失败不丢消息」处理。持续收到数据且总时长未超过 5 分钟的下载 MUST NOT 因为耗时较长而被中断。

#### Scenario: 连接停滞
- **WHEN** 下载开始后 CDN 连续 30 秒没有发来任何数据
- **THEN** 下载被中断，工作流被触发，`json.media_download_error` 说明下载超时

#### Scenario: 持续传输的大文件
- **WHEN** 一个文件的下载持续 2 分钟，期间一直有数据到达
- **THEN** 下载正常完成，输出带有该文件的二进制数据

### Requirement: 停用时中断下载
工作流停用时，Trigger SHALL 立即取消正在进行的媒体下载。

#### Scenario: 下载中停用
- **WHEN** Trigger 正在下载一个大文件时用户停用工作流
- **THEN** 下载请求被取消，停用在数秒内完成

### Requirement: CDN 请求
媒体的下载与上传 SHALL 优先使用服务端返回的完整地址（`full_url`、`upload_full_url`）；没有时用默认 CDN 地址与返回的加密参数构造。发往 CDN 的请求 MUST NOT 携带 bot_token 与 iLink 请求头，且 MUST 只使用 HTTPS 地址；地址不是 HTTPS 时视为失败，不发出请求。CDN 请求 MUST NOT 跟随重定向，收到 3xx 时按 CDN 返回错误处理。

#### Scenario: 使用完整地址
- **WHEN** 媒体引用带有 `full_url`
- **THEN** 下载请求发往该地址

#### Scenario: 回退到默认 CDN
- **WHEN** 媒体引用只有 `encrypt_query_param`
- **THEN** 下载请求发往默认 CDN 地址的下载路径，查询参数为 URL 编码后的 `encrypt_query_param`

#### Scenario: 不携带令牌
- **WHEN** Trigger 下载媒体，或「发送媒体消息」上传文件
- **THEN** 发往 CDN 的请求头中没有 `Authorization`

#### Scenario: 非 HTTPS 地址
- **WHEN** 媒体引用的 `full_url` 以 `http://` 开头
- **THEN** Trigger 不发出下载请求，输出带有失败原因

#### Scenario: CDN 返回重定向
- **WHEN** CDN 对下载请求返回 HTTP 302
- **THEN** Trigger 不请求重定向后的地址，`json.media_download_error` 说明下载失败与状态码

### Requirement: 发送媒体消息
「消息」资源的「发送媒体消息」操作 SHALL 读取「二进制字段」（默认 `data`）指定的二进制数据，以随机生成的密钥用 AES-128-ECB 加密后上传 CDN，再以 bot 身份发出一条引用该文件的媒体消息，并为每个输入 item 输出发送接口的原始响应。接收方、上下文令牌与运行ID 的取值规则与「发送文本消息」相同。二进制字段不存在时 MUST 报错并指明「二进制字段」，不发出任何请求。

#### Scenario: 发送图片
- **WHEN** 输入 item 的二进制字段 `data` 是一张 PNG 图片，用户执行「发送媒体消息」
- **THEN** 节点依次申请上传地址、上传密文、发送消息；发送请求的 `item_list` 只有一个 `type` 为 2 的项，其 `image_item.media` 带有 CDN 返回的下载参数与密钥，微信中收到该图片

#### Scenario: 申请上传地址的请求
- **WHEN** 用户发送一个 1000 字节的文件
- **THEN** 申请上传地址的请求带有 `rawsize` 1000、明文的 MD5、`filesize` 1008、`no_need_thumb` 为 true 与十六进制的 `aeskey`

#### Scenario: 回复 Trigger 消息
- **WHEN** 工作流为 Wechat ClawBot Trigger 接「发送媒体消息」，接收方与上下文令牌都留空
- **THEN** 媒体消息发给触发本次执行的那条消息的发送者，并携带该消息的上下文令牌

#### Scenario: 二进制字段不存在
- **WHEN** 输入 item 没有名为 `data` 的二进制字段
- **THEN** 节点报错并指明「二进制字段」，没有发出请求

#### Scenario: 多个输入
- **WHEN** 上游传入 2 个带图片的 item
- **THEN** 节点按顺序发送 2 条图片消息并输出 2 个 item，每个输出关联到对应的输入 item

#### Scenario: 取消执行
- **WHEN** 文件正在上传时用户取消执行
- **THEN** 上传请求被中止，节点没有调用发送接口

### Requirement: 媒体类型判定
「发送媒体消息」SHALL 提供选项「媒体类型」，可选自动判断、图片、视频、文件，默认自动判断。自动判断时按二进制数据的 MIME 类型决定：`image/*` 作为图片，`video/*` 作为视频，其他作为文件。作为文件发送时，文件名 MUST 取选项 `文件名(file_name)`，留空时取二进制数据自带的文件名。

#### Scenario: 自动判断为视频
- **WHEN** 二进制数据的 MIME 类型为 `video/mp4`，「媒体类型」为自动判断
- **THEN** 发送请求的内容项 `type` 为 5

#### Scenario: 图片按文件发送
- **WHEN** 二进制数据是一张图片，「媒体类型」选择文件
- **THEN** 发送请求的内容项 `type` 为 4，`file_item.file_name` 为该图片的文件名，`file_item.len` 为明文字节数的十进制字符串

#### Scenario: 指定文件名
- **WHEN** 用户在选项中把 `文件名(file_name)` 填为「月报.xlsx」
- **THEN** `file_item.file_name` 为「月报.xlsx」

### Requirement: 上传失败处理
申请上传地址的响应中既没有完整上传地址也没有上传参数时，或 CDN 上传未成功时，「发送媒体消息」SHALL 按接口错误报错，且 MUST NOT 调用发送接口。CDN 上传以 HTTP 200 且响应头带有下载参数为成功；HTTP 4xx MUST 立即失败；其他失败（包括超过上传时限）最多共尝试 3 次。

#### Scenario: CDN 拒绝
- **WHEN** CDN 对上传请求返回 HTTP 400
- **THEN** 节点报错，错误信息包含状态码与 CDN 返回的错误说明，上传只尝试了 1 次，没有调用发送接口

#### Scenario: 重试后成功
- **WHEN** CDN 第一次返回 HTTP 500，第二次返回 HTTP 200 并带有下载参数
- **THEN** 节点继续发送媒体消息并正常输出

#### Scenario: 重试耗尽
- **WHEN** CDN 连续 3 次返回 HTTP 500
- **THEN** 节点报错，没有调用发送接口

#### Scenario: 出错时继续
- **WHEN** 节点开启「出错时继续」，2 个 item 中第 1 个上传失败
- **THEN** 节点输出第 1 个 item 的错误信息，并继续发送第 2 个 item
