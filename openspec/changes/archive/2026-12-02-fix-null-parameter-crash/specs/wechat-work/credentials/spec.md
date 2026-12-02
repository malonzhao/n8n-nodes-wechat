## ADDED Requirements

### Requirement: 参数值为 null
Wechat Work 节点的接口类操作解析参数时 SHALL 接受值为 null 的参数，MUST NOT 因此报错。值为 null 的参数 MUST 原样交给请求，不按空的可选字段剔除，接口因此返回 errcode 时按「接口错误判定」处理。

#### Scenario: 可选参数为 null
- **WHEN** 「获取客户详情」的「分页游标(cursor)」由表达式填写，求值结果为 null，「客户ID(external_userid)」正常
- **THEN** 节点照常发出请求并输出接口返回的结果，不报 `Cannot convert undefined or null to object`

#### Scenario: 必填参数为 null
- **WHEN** 「撤回应用消息」的「消息ID(msgid)」引用了输入 item 中值为 null 的字段，求值结果为 null
- **THEN** 节点照常发出请求；接口返回 errcode 不为 0 时，节点按接口错误报错，错误信息包含 errcode 与 errmsg
