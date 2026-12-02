## MODIFIED Requirements

### Requirement: 常见错误提示
v2 节点因以下 errcode 失败时，错误说明 SHALL 附带对应的排查提示：

| errcode | 提示 |
|---|---|
| 40164 | 配置 IP 白名单 |
| 48001 | 账号未认证或未获得该接口权限 |
| 43004 | 接收者未关注公众号 |
| 45015 | 客服消息超过 48 小时回复时限 |
| 45009 | 接口调用超过频率限制 |

「素材管理」的上传类 errcode 另按 `official-account/material` 的「上传失败的排查提示」附带提示。其他 errcode 只展示 errcode 与 errmsg。

#### Scenario: 接口未授权
- **WHEN** 未认证的订阅号调用需要认证的接口，接口返回 errcode 48001
- **THEN** 错误信息包含 48001，错误说明提示账号未认证或未获得该接口权限

#### Scenario: 超过客服消息时限
- **WHEN** 发送客服消息时接口返回 errcode 45015
- **THEN** 错误说明提示只能在用户最近一次互动后的 48 小时内发送客服消息

#### Scenario: 未登记的 errcode
- **WHEN** 「通用接口 - 调用接口」调用的接口返回 errcode 40005
- **THEN** 错误信息包含 40005 与 errmsg，没有附带「素材管理」的上传排查提示
