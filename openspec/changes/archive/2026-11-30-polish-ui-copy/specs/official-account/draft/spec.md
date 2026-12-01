# Spec Delta

## MODIFIED Requirements

### Requirement: 删除草稿的请求方式

「删除草稿」SHALL 以 POST 方式发送，草稿的 media_id 放在请求体中。v1 与 v2 节点都 MUST 遵循这一点。

#### Scenario: 删除草稿

- **WHEN** 用户在 v1 或 v2 节点中执行「删除草稿」，媒体文件ID 填写为 `MEDIA_ID`
- **THEN** 节点以 POST 请求 `/cgi-bin/draft/delete`，请求体为 `{"media_id":"MEDIA_ID"}`

### Requirement: 草稿必填字段

「更新草稿」的媒体文件ID，以及「新增草稿」中图文消息的封面媒体文件ID(thumb_media_id)，SHALL 在表单中标记为必填。

#### Scenario: 未填写封面媒体文件ID

- **WHEN** 用户在「新增草稿」中添加一篇图文消息，但没有填写封面媒体文件ID
- **THEN** 表单提示该字段必填
