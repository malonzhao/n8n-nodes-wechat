# Spec Delta

## MODIFIED Requirements

### Requirement: 名称与参数说明
消息推送相关的资源、操作、参数说明与错误信息 SHALL 统一使用「消息推送」：资源显示为「消息推送（原群机器人）」，操作显示为「推送群消息」；除「原群机器人」这一处说明外，用户可见文字 MUST 不再出现「群机器人」。参数说明 MUST 与企业微信「消息推送配置说明」一致，至少注明：markdown_v2 不支持 `<@userid>` 与字体颜色，语音只支持 AMR 格式、不超过 2MB 且播放长度不超过 60 秒，模板卡片只支持 text_notice 与 news_notice。

#### Scenario: 选择资源
- **WHEN** 用户在 Wechat WeCom 节点中打开资源列表
- **THEN** 列表中显示「消息推送（原群机器人）」，选择后操作列表显示「推送群消息」

#### Scenario: 查看参数说明
- **WHEN** 用户选择 MarkdownV2 或模板卡片类型
- **THEN** 参数说明分别注明 markdown_v2 不支持 `<@userid>` 与字体颜色、模板卡片只支持 text_notice 与 news_notice
