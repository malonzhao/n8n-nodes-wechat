# Spec Delta

## MODIFIED Requirements

### Requirement: 被动回复前置条件
「被动回复」操作 SHALL 只在由「响应方式」为被动回复的 Wechat Work Trigger 触发的工作流中执行；条件不满足时 MUST 报错说明原因。输入有多个 item 时，只有第一个 item MUST 生成应答。上游 Trigger 的 Token、EncodingAESKey 与「响应方式」中的表达式 MUST 先求值再使用；「响应方式」求值结果为空时按立即返回处理。

#### Scenario: 没有上游 Trigger
- **WHEN** 「被动回复」操作所在的工作流不是由 Wechat Work Trigger 触发
- **THEN** 节点报错说明该操作需要由 Wechat Work Trigger 触发

#### Scenario: Trigger 为立即返回
- **WHEN** 上游 Trigger 的响应方式为立即返回
- **THEN** 节点报错说明需将 Trigger 的响应方式设为被动回复

#### Scenario: 多个输入
- **WHEN** 「被动回复」操作收到 3 个 item
- **THEN** 只按第一个 item 生成一次应答

#### Scenario: 响应方式为表达式且求值为被动回复
- **WHEN** 上游 Trigger 的「响应方式」是一个表达式，求值结果为被动回复
- **THEN** 「被动回复」操作照常生成加密应答，不报错

#### Scenario: 响应方式为表达式且求值为立即返回
- **WHEN** 上游 Trigger 的「响应方式」是一个表达式，求值结果为立即返回或为空
- **THEN** 节点报错说明需将 Trigger 的响应方式设为被动回复

#### Scenario: EncodingAESKey 求值后无效
- **WHEN** 上游 Trigger 的 EncodingAESKey 求值后不是合法的密钥
- **THEN** 节点报错指出是哪个 Trigger 的 EncodingAESKey 无效，并提示填写与企业微信管理后台一致的值，不发送应答
