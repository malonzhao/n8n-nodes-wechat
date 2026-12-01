# official-account/material Specification

## Purpose

约定公众号节点素材管理中临时素材的上传类型，以及按媒体ID 操作素材时的必填字段。素材下载的输出方式沿用 official-account/credentials 中的「文件响应输出」。

## Requirements

### Requirement: 临时素材的上传类型
「上传临时素材」的类型选项 SHALL 包含图片、语音、视频与缩略图（选项值为 thumb），v1 与 v2 节点都 MUST 提供缩略图选项。已有的 news 选项保留，hint MUST 注明临时素材接口不支持该类型。

#### Scenario: 上传缩略图
- **WHEN** 用户在「上传临时素材」中选择类型「缩略图」，并上传一张 jpg 图片
- **THEN** 请求的查询参数中 type 为 `thumb`，接口返回 thumb_media_id

### Requirement: 素材操作的必填字段
「获取永久素材」「删除永久素材」「获取临时素材」「获取高清语音素材」的媒体文件ID SHALL 在表单中标记为必填。

#### Scenario: 未填写媒体ID
- **WHEN** 用户添加「获取临时素材」后没有填写媒体文件ID
- **THEN** 表单提示媒体文件ID 必填
