# Spec Delta

## MODIFIED Requirements

### Requirement: 消息推送凭证

系统 SHALL 提供 `Wechat Work Message Push API` 凭证，仅包含以密文形式录入的消息推送 key；字段说明 MUST 写明获取入口（内部群聊 → 右上角 ··· → 消息推送 → 点击对应消息推送 → Webhook 地址）与 36 位格式，并注明不是智能机器人的 BotID 或 Secret。用户填入完整 Webhook 地址或带首尾空白的 key 时，系统 MUST 自动提取 `key=` 之后的部分并去掉空白。使用该凭证的请求 MUST 只以 key 鉴权，不得调用 gettoken，也不得要求 corpid 或 corpsecret。

#### Scenario: 录入消息推送 key

- **WHEN** 用户新建 `Wechat Work Message Push API` 凭证
- **THEN** 表单只有「消息推送Key(key)」一个字段，以密码框显示，说明中包含获取入口与 36 位格式

#### Scenario: 粘贴完整 Webhook 地址

- **WHEN** 用户在 key 字段中填入 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`
- **THEN** 请求中的 key 参数为 `693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`

#### Scenario: key 不落入工作流

- **WHEN** 用户导出包含消息推送操作的工作流 JSON
- **THEN** 导出内容中不包含 key 明文
