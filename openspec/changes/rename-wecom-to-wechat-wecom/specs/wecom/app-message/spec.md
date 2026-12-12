# Spec Delta

## MODIFIED Requirements

### Requirement: 应用 AgentId
「发送应用消息」SHALL 使用 `Wechat WeCom API` 凭证中配置的 AgentId 作为发送应用；凭证未配置 AgentId 时 MUST 在本地报错并提示在凭证中补充。

#### Scenario: 凭证已配置 AgentId
- **WHEN** 凭证的 AgentId 为 `1000002`
- **THEN** 请求中的 agentid 为 1000002

#### Scenario: 凭证缺少 AgentId
- **WHEN** 凭证未填写 AgentId，用户执行「发送应用消息」
- **THEN** 节点报错提示需要在凭证中填写 AgentId，且不调用企业微信接口
