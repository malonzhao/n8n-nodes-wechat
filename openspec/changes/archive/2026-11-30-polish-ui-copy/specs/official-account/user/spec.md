# Spec Delta

## MODIFIED Requirements

### Requirement: 标签 ID 的类型

v2 节点的以下操作 SHALL 把标签 ID 以数值发送：获取标签下用户列表、批量为用户添加标签、批量为用户取消标签、编辑标签、删除标签。标签 ID 不是整数时，MUST 在本地报错，且不发出请求。

「获取标签下用户列表」的标签 ID 在表单中 MUST 标记为必填。

#### Scenario: 获取标签下粉丝

- **WHEN** 用户在 v2 节点中执行「获取标签下用户列表」，标签 ID 填写为 `"134"`
- **THEN** 请求体中的 tagid 为数值 134

#### Scenario: 标签 ID 不是数字

- **WHEN** 用户把标签 ID 填写为 `abc`
- **THEN** 节点报错，说明标签 ID 必须是整数，且没有发出请求
