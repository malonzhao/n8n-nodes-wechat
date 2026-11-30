# Spec Delta

## MODIFIED Requirements

### Requirement: 音乐回复的元素

两个版本的主节点中，「回复音乐消息」SHALL 把标题、描述、音乐链接、高质量音乐链接与缩略图媒体文件ID 放在 `<Music>` 元素中应答。v1 被动回复的其他行为保持不变。

#### Scenario: v1 回复音乐

- **WHEN** v1 主节点执行「回复音乐消息」
- **THEN** 应答明文中包含 `<Music>` 元素，不再出现 `<Video>` 元素
