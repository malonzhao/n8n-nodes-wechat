# official-account/draft Specification

## Purpose

约定公众号节点草稿管理各操作发出的请求，保证删除、新增和更新草稿时，请求结构与公众号接口的要求一致。

## Requirements

### Requirement: 删除草稿的请求方式
「删除草稿」SHALL 以 POST 方式发送，草稿的 media_id 放在请求体中。v1 与 v2 节点都 MUST 遵循这一点。

#### Scenario: 删除草稿
- **WHEN** 用户在 v1 或 v2 节点中执行「删除草稿」，媒体文件ID 填写为 `MEDIA_ID`
- **THEN** 节点以 POST 请求 `/cgi-bin/draft/delete`，请求体为 `{"media_id":"MEDIA_ID"}`

### Requirement: 更新草稿的文章结构
v2 节点的「更新草稿」SHALL 把文章内容作为单个对象放在请求体的 articles 中发送，同时携带 media_id 与 index。用户在表单中填写了不止一篇文章时，节点 MUST 在本地报错，说明「更新草稿」每次只能更新一篇，且不发出请求。

#### Scenario: 更新一篇文章
- **WHEN** 用户在 v2 节点中执行「更新草稿」，填写一篇标题为「新标题」的图文
- **THEN** 请求体中的 articles 是一个对象，其 title 为「新标题」，而不是数组

#### Scenario: 填写了多篇文章
- **WHEN** 用户在 v2 节点的「更新草稿」中填写了两篇文章
- **THEN** 节点报错，说明每次只能更新一篇文章，且没有发出请求

### Requirement: 新增草稿的封面裁剪信息
v2 节点的「新增草稿」与「更新草稿」SHALL 只发送坐标填写完整的封面裁剪项，即 x1、y1、x2、y2 都已填写的项。所有裁剪项都不完整时，MUST NOT 发送 cover_info。

#### Scenario: 未填写裁剪坐标
- **WHEN** 用户在 v2 节点中新增图片消息草稿，封面裁剪项保留默认的比例 1:1，坐标留空
- **THEN** 请求体中的这篇文章不包含 cover_info

#### Scenario: 填写了裁剪坐标
- **WHEN** 用户把 1:1 裁剪项的四个坐标填为 0、0、1、1
- **THEN** 请求体中的 cover_info.crop_percent_list 包含该裁剪项

#### Scenario: 更新草稿时未填写裁剪坐标
- **WHEN** 用户在 v2 节点中把一篇草稿更新为图片消息，封面裁剪项保留默认的比例 1:1，坐标留空
- **THEN** 请求体 articles 对象中不包含 cover_info

### Requirement: 草稿必填字段
「更新草稿」的媒体文件ID，以及「新增草稿」中图文消息的封面媒体文件ID(thumb_media_id)，SHALL 在表单中标记为必填。

#### Scenario: 未填写封面媒体文件ID
- **WHEN** 用户在「新增草稿」中添加一篇图文消息，但没有填写封面媒体文件ID
- **THEN** 表单提示该字段必填
