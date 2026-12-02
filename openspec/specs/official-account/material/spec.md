# official-account/material Specification

## Purpose

约定公众号节点素材管理中临时素材的上传类型，以及按媒体文件ID 操作素材时的必填字段。素材下载的输出方式沿用 official-account/credentials 中的「文件响应输出」。

## Requirements

### Requirement: 临时素材的上传类型
「上传临时素材」的类型选项 SHALL 包含图片、语音、视频与缩略图（选项值为 thumb），v1 与 v2 节点都 MUST 提供缩略图选项。已有的 news 选项保留，hint MUST 注明临时素材接口不支持该类型。

#### Scenario: 上传缩略图
- **WHEN** 用户在「上传临时素材」中选择类型「缩略图」，并上传一张 jpg 图片
- **THEN** 请求的查询参数中 type 为 `thumb`，接口返回 thumb_media_id

### Requirement: 素材操作的必填字段
「获取永久素材」「删除永久素材」「获取临时素材」「获取高清语音素材」的媒体文件ID SHALL 在表单中标记为必填。

#### Scenario: 未填写媒体文件ID
- **WHEN** 用户添加「获取临时素材」后没有填写媒体文件ID
- **THEN** 表单提示媒体文件ID 必填

### Requirement: 上传文件的扩展名
「上传临时素材」「上传永久素材」「上传图文消息图片」上传二进制数据时，SHALL 用二进制数据的扩展名补全上传文件名；二进制数据没有扩展名时按 MIME 类型推断，无法推断时不补。要补的扩展名为 `mpga`（`audio/mpeg` 的推断结果，公众号不接受）时 MUST 改用 `mp3`，文件名本身以 `.mpga` 结尾时保持不变。v1 与 v2 节点 MUST 行为一致。

#### Scenario: MP3 以语音类型上传
- **WHEN** 用户在 v2 节点「上传临时素材」中选择语音，二进制数据的文件名为 `voice`、MIME 类型为 `audio/mpeg`，且没有扩展名
- **THEN** 上传时的文件名为 `voice.mp3`，接口返回 media_id，不再返回 errcode 40005

#### Scenario: n8n 推断出的 mpga
- **WHEN** 二进制数据由 n8n 生成，文件名为 `speech`、MIME 类型为 `audio/mpeg`，扩展名为 n8n 按 MIME 推断出的 `mpga`
- **THEN** 上传时的文件名为 `speech.mp3`

#### Scenario: 文件名已以 .mpga 结尾
- **WHEN** 二进制数据的文件名为 `clip.mpga`，扩展名为 `mpga`
- **THEN** 上传时的文件名仍为 `clip.mpga`

#### Scenario: v1 节点同样生效
- **WHEN** 已保存的 v1 节点以语音类型上传文件名为 `voice`、MIME 类型为 `audio/mpeg`、没有扩展名的二进制数据
- **THEN** 上传时的文件名为 `voice.mp3`，接口返回 media_id

#### Scenario: 其他类型照常补全
- **WHEN** 二进制数据的文件名为 `photo`、MIME 类型为 `image/jpeg`，且没有扩展名
- **THEN** 上传时的文件名为 `photo.jpg`

#### Scenario: 无法识别的 MIME 类型
- **WHEN** 二进制数据的文件名为 `photo`、MIME 类型为 `application/x-unknown`，且没有扩展名
- **THEN** 上传时的文件名仍为 `photo`，不补扩展名

### Requirement: 上传失败的排查提示
v2 节点「素材管理」的操作因以下 errcode 失败时，错误说明 SHALL 附带对应的排查提示，错误信息仍包含 errcode 与 errmsg。提示中的格式与大小限制 MUST 与官方文档一致，官方文档前后矛盾的限制不写具体数值。

| errcode | 提示要点 |
|---|---|
| 40004 | 素材类型取值不被接口支持，临时素材不支持图文 |
| 40005 | 文件格式不在所选素材类型支持的范围内 |
| 40006、45001 | 文件超过所选素材类型的大小上限 |
| 40009 | 图片过大，上传图文消息图片须小于 1MB |
| 40010 | 语音不超过 2MB |
| 40011 | 视频不超过 10MB |
| 40012 | 缩略图不超过 64KB |
| 40113 | 文件类型不受支持，核对格式与扩展名 |
| 40137 | 不是有效图片或图片格式不受支持 |
| 41005、44001 | 二进制数据为空 |
| 45007 | 语音播放长度不超过 60 秒 |

#### Scenario: 上传图文消息图片时文件不是图片
- **WHEN** 用户在 v2 节点「上传图文消息图片」中上传一个文本文件，接口返回 errcode 40137
- **THEN** 错误信息包含 40137 与 errmsg，错误说明提示文件不是有效图片，并说明该操作只支持 jpg、png

#### Scenario: 上传永久素材时文件类型不受支持
- **WHEN** 用户在 v2 节点「上传永久素材」中上传文件，接口返回 errcode 40113
- **THEN** 错误说明提示核对文件格式，以及文件名扩展名与内容是否一致

#### Scenario: 批量上传时个别文件失败
- **WHEN** v2 节点开启「出错时继续」，3 个 item 依次「上传图文消息图片」，第 2 个返回 errcode 40137
- **THEN** 第 1、3 个输出图片 url，第 2 个输出的 `error` 包含 40137，`description` 为对应的排查提示

#### Scenario: v1 节点不附带提示
- **WHEN** 已保存的 v1 节点上传文件，接口返回 errcode 40137
- **THEN** 节点与此前一样把接口返回的 JSON 原样输出，不报错，也不附带提示

### Requirement: 上传前校验二进制字段
v2 节点的「上传临时素材」「上传永久素材」「上传图文消息图片」SHALL 在发出任何请求前，确认输入 item 中有「二进制字段」所指定的二进制数据。没有时 MUST 报错，错误信息包含参数显示名「二进制字段」与填写的字段名，错误说明指引用户在输入面板中核对字段名。该 item MUST NOT 发出任何请求，包括获取 access_token。v1 节点的行为不变。

#### Scenario: 输入 item 没有二进制数据
- **WHEN** 输入 item 只有 JSON，用户在 v2 节点执行「上传图文消息图片」，「二进制字段」为 `data`
- **THEN** 节点报错，错误信息指明「二进制字段」与 `data`，没有发出任何请求

#### Scenario: 字段名与二进制数据不一致
- **WHEN** 输入 item 的二进制数据在 `file` 中，「上传临时素材」的「二进制字段」仍为 `data`
- **THEN** 节点报错并指明 `data`，没有发出任何请求

#### Scenario: 批量上传时个别 item 缺少二进制数据
- **WHEN** v2 节点开启「出错时继续」，3 个 item 中第 2 个没有二进制数据
- **THEN** 第 1、3 个正常上传并输出结果，第 2 个输出指明「二进制字段」的错误，节点只发出 2 次上传请求

#### Scenario: v1 节点保持原有报错
- **WHEN** 已保存的 v1 节点上传时，第 0 个输入 item 没有二进制数据
- **THEN** 节点的报错与此前相同
