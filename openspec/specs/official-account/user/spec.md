# official-account/user Specification

## Purpose

约定公众号节点用户管理各操作发出的请求，包括关注用户列表的起始 OpenID，以及用户与标签接口中数值字段的类型。

## Requirements

### Requirement: 关注用户列表的起始 OpenID
「获取关注用户列表」SHALL 以 GET 方式发送，起始用户OpenID 放在查询参数 next_openid 中；未填写时不携带该参数，从头开始拉取。v1 与 v2 节点都 MUST 遵循这一点。

#### Scenario: 从指定用户开始拉取
- **WHEN** 用户执行「获取关注用户列表」，起始用户OpenID 填写为 `oA`
- **THEN** 节点以 GET 请求 `/cgi-bin/user/get`，查询参数中带 `next_openid=oA`，返回 `oA` 之后的关注用户

#### Scenario: 从头开始拉取
- **WHEN** 起始用户OpenID 留空
- **THEN** v2 节点请求的查询参数中不包含 next_openid；v1 节点不剔除空值，查询参数中带空的 next_openid，接口同样从头开始拉取

### Requirement: 黑名单列表的起始 OpenID
v2 节点的「获取公众号的黑名单列表」SHALL 始终在请求体中携带 begin_openid：起始OpenID 留空时 MUST 以空串发送，不得因剔除空字段而发出空的请求体，因为接口对空的请求体返回 44002。v1 节点本就按原值发送空串，行为不变。

#### Scenario: 起始OpenID 留空
- **WHEN** 用户在 v2 节点中执行「获取公众号的黑名单列表」，起始OpenID 留空
- **THEN** 请求体为 `{"begin_openid":""}`，接口正常返回黑名单列表

#### Scenario: 指定起始OpenID
- **WHEN** 起始OpenID 填写为 `oA`
- **THEN** 请求体为 `{"begin_openid":"oA"}`

### Requirement: 标签 ID 的类型
v2 节点的以下操作 SHALL 把标签 ID 以数值发送：获取标签下用户列表、批量为用户添加标签、批量为用户取消标签、编辑标签、删除标签。标签 ID 不是整数时，MUST 在本地报错，且不发出请求。

「获取标签下用户列表」的标签 ID 在表单中 MUST 标记为必填。

#### Scenario: 获取标签下用户
- **WHEN** 用户在 v2 节点中执行「获取标签下用户列表」，标签 ID 填写为 `"134"`
- **THEN** 请求体中的 tagid 为数值 134

#### Scenario: 标签 ID 不是数字
- **WHEN** 用户把标签 ID 填写为 `abc`
- **THEN** 节点报错，说明标签 ID 必须是整数，且没有发出请求
