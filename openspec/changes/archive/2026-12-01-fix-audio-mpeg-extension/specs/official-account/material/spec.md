# Spec Delta

## ADDED Requirements

### Requirement: 上传文件的扩展名

「上传临时素材」「新增永久素材」「上传图文消息图片」上传二进制数据时，SHALL 用二进制数据的扩展名补全上传文件名；二进制数据没有扩展名时按 MIME 类型推断，无法推断时不补。要补的扩展名为 `mpga`（`audio/mpeg` 的推断结果，公众号不接受）时 MUST 改用 `mp3`，文件名本身以 `.mpga` 结尾时保持不变。v1 与 v2 节点 MUST 行为一致。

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
