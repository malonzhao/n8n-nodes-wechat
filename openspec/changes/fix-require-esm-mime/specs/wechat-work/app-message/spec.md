# Spec Delta

## MODIFIED Requirements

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
