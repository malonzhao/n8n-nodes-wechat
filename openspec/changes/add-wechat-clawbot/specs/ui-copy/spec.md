# Spec Delta

## MODIFIED Requirements

### Requirement: 全项目术语统一

同一概念在各组节点（公众号、企业微信、ClawBot）的显示名、操作名、选项名、说明与错误信息中 SHALL 只用一个词；管理后台与接口文档叫法不同时，以管理后台为准。统一用词如下：

- 媒体文件ID，不再用媒体ID、素材ID、MediaId；
- 留言，不再用评论；
- 用户，不再用粉丝；
- OpenID，不再用 OpenId；
- AppID，不再用 APPID、Appid；
- 已发布文章，不再用已发布的消息、已发布图文信息；
- 上传（素材），不再用新增；
- 模板消息，不再用消息模板；
- 卡券消息，不再用卡券信息；
- 链接，不再用 Url；
- ClawBot，不再用 Clawbot、clawbot、龙虾、微信机器人；
- 上下文令牌，不再用会话令牌、上下文 token。

#### Scenario: 留言管理

- **WHEN** 用户在公众号「留言管理」中展开操作列表
- **THEN** 所有操作名与说明都使用「留言」，例如「获取文章留言列表」「标记留言精选」，不出现「评论」

#### Scenario: 跨平台用词

- **WHEN** 用户分别在公众号「素材管理」与企业微信「素材管理」中查看上传临时素材的操作
- **THEN** 两者都叫「上传临时素材」，相关参数都叫媒体文件ID

#### Scenario: ClawBot 用词

- **WHEN** 用户查看 Wechat ClawBot 节点、Trigger 与凭证中的说明和错误信息
- **THEN** 产品名一律写作「ClawBot」，`context_token` 一律称为「上下文令牌」

### Requirement: 画布副标题

各主节点（Wechat OfficialAccount、Wechat Work、Wechat ClawBot）在画布上的副标题 SHALL 显示为「资源名: 操作名」，资源名与操作名与当前选中项在下拉框中的显示一致。取值没有对应的显示名时，MUST 回退显示原始取值，不显示空白或 undefined。

#### Scenario: 公众号节点

- **WHEN** 用户在公众号节点中选择资源「留言管理」与操作「获取文章留言列表」
- **THEN** 画布上节点下方显示「留言管理: 获取文章留言列表」

#### Scenario: 企业微信节点

- **WHEN** 用户在企业微信节点中选择资源「消息推送（原群机器人）」与操作「推送群消息」
- **THEN** 画布上节点下方显示「消息推送（原群机器人）: 推送群消息」

#### Scenario: ClawBot 节点

- **WHEN** 用户在 Wechat ClawBot 节点中选择资源「消息」与操作「发送文本消息」
- **THEN** 画布上节点下方显示「消息: 发送文本消息」
