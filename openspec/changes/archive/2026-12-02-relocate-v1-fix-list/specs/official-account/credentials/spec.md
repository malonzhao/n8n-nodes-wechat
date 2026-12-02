# Spec Delta

## MODIFIED Requirements

### Requirement: 节点版本划分
Wechat OfficialAccount 节点 SHALL 同时提供 v1 与 v2，新添加到画布的节点使用 v2。已保存的 v1 节点 MUST 保持 v1，执行方式不变，具体是：
- 只按第 0 个输入 item 发起请求；
- 不按 errcode 判定失败；
- 输出结构与此前一致。

例外：经 OpenSpec 立项的共享层缺陷修复可以改变 v1 的请求与输出，只限按现有配置必然失败、参数不生效或结果必然为空的问题，并且 MUST 在公众号文档（`docs/official-account.md`）的「v1 的共享层缺陷修复」中逐项列出。

#### Scenario: 新建节点
- **WHEN** 用户把 Wechat OfficialAccount 节点拖入画布
- **THEN** 节点版本为 v2

#### Scenario: 打开旧工作流
- **WHEN** 用户打开升级前保存的工作流，其中 v1 节点收到 3 个输入 item
- **THEN** 节点仍为 v1，只发起一次请求

#### Scenario: v1 收到错误响应
- **WHEN** v1 节点请求的接口返回 `{"errcode":40003,"errmsg":"invalid openid"}`
- **THEN** 节点不报错，把该 JSON 作为输出，与升级前一致

#### Scenario: 经立项的共享层缺陷修复
- **WHEN** 立项修复了 v1 必然失败或参数不生效的共享层缺陷，例如「获取关注用户列表」的 next_openid 放错了位置、「回复音乐消息」把音乐信息写成了 `<Video>`
- **THEN** v1 的请求或输出按修复后的方式执行，公众号文档的「v1 的共享层缺陷修复」逐项列出这些例外，其余执行方式不变

#### Scenario: 查阅已有的修复
- **WHEN** 用户想知道升级社区包后 v1 节点有哪些请求或输出发生了变化
- **THEN** 公众号文档「v2 与 v1 的差异」下的「v1 的共享层缺陷修复」列出了全部经立项的修复，README 不再维护这份清单
