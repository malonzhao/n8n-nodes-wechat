# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 评论列表的获取数量`
- TO: `### Requirement: 留言列表的获取数量`

## MODIFIED Requirements

### Requirement: 留言列表的获取数量

「获取文章留言列表」的获取数目 SHALL 默认为 49，取值范围为 1 到 49，因为接口会拒绝 50 及以上的值。v1 与 v2 节点都 MUST 采用这一默认值与范围。

#### Scenario: 使用默认数量

- **WHEN** 用户添加「获取文章留言列表」后，不修改获取数目，直接执行
- **THEN** 请求中的 count 为 49，接口正常返回留言列表

#### Scenario: 超出上限

- **WHEN** 用户把获取数目填为 50
- **THEN** 表单不接受该值，提示取值范围为 1 到 49

### Requirement: 留言接口的数值字段

v2 节点的留言管理各操作 SHALL 把以下字段以数值发送：msg_data_id、index、user_comment_id、begin、count。字段值不是整数时，MUST 在本地报错并指出字段名，且不发出请求。

#### Scenario: 标记评论精选

- **WHEN** 用户在 v2 节点中执行「标记留言精选」，消息数据ID 填写为 `"2247483647"`，留言ID 填写为 `"1"`
- **THEN** 请求体中的 msg_data_id 为数值 2247483647，user_comment_id 为数值 1

#### Scenario: ID 不是数字

- **WHEN** 用户把留言ID 填写为 `abc`
- **THEN** 节点报错并指出 user_comment_id 必须是整数，且没有发出请求
