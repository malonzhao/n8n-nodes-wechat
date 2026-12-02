## ADDED Requirements

### Requirement: 参数值为 null
v1 与 v2 节点解析参数时 SHALL 接受值为 null 的参数，包括 collection、fixedCollection 中的子字段，MUST NOT 因此报错。v2 节点 MUST 把值为 null 的参数原样交给请求，不按空的可选字段剔除，接口因此返回 errcode 时按「接口错误判定」处理。v1 节点同样生效，属于经立项的共享层缺陷修复。

#### Scenario: 可选参数为 null
- **WHEN** v2 节点「获取关注用户列表」的「起始用户OpenID(next_openid)」由表达式填写，求值结果为 null
- **THEN** 节点照常发出请求并输出接口返回的结果，不报 `Cannot convert undefined or null to object`

#### Scenario: 必填参数为 null
- **WHEN** v2 节点「删除永久素材」的「媒体文件ID(media_id)」引用了输入 item 中值为 null 的字段，求值结果为 null
- **THEN** 节点照常发出请求；接口返回 errcode 不为 0 时，节点按接口错误报错，错误信息包含 errcode 与 errmsg

#### Scenario: 子字段为 null
- **WHEN** v2 节点「上传永久素材」的「描述(description)」中「标题(title)」求值结果为 null，其余参数正常
- **THEN** 节点照常上传文件并输出接口返回的结果

#### Scenario: v1 接口类操作
- **WHEN** 已保存的 v1 节点「获取关注用户列表」的「起始用户OpenID(next_openid)」求值结果为 null
- **THEN** 节点照常发出请求，与其他 v1 请求一样把接口返回的 JSON 原样输出

#### Scenario: v1 被动回复
- **WHEN** 已保存的 v1 节点「回复文本消息」的「文本内容(Content)」求值结果为 null
- **THEN** 节点照常生成应答 XML 并应答回调，其中 Content 为空元素
