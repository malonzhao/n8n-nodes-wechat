# Spec Delta

## MODIFIED Requirements

### Requirement: access_token 获取失败
获取 access_token 时接口返回的 errcode 不为 0，节点 SHALL 执行失败，错误信息 MUST 包含公众号返回的 errcode 与 errmsg。下列 errcode 的错误信息 MUST 附带排查提示；凭证测试在获取 access_token 这一步失败时 MUST 给出同样的提示：

| errcode | 提示要点 |
|---|---|
| 40013 | 核对凭证的 `开发者ID(appid)` |
| 40125 | 核对凭证的 `开发者密码(secret)` |
| 40164 | 把 n8n 服务器的出口 IP 加入 IP 白名单 |

没有列出的 errcode 只展示 errcode 与 errmsg。这些提示 MUST 只用于获取 access_token 这一步，业务接口返回相同 errcode 时不得套用。

#### Scenario: AppSecret 错误
- **WHEN** 凭证中的 AppSecret 错误，获取 access_token 时返回的 errcode 不为 0
- **THEN** 节点执行失败，错误信息包含该 errcode 与公众号返回的 errmsg

#### Scenario: AppSecret 错误时的提示
- **WHEN** 获取 access_token 时返回 `{"errcode":40125,"errmsg":"invalid appsecret"}`
- **THEN** 错误信息在 errcode 与 errmsg 之外，提示核对凭证的 `开发者密码(secret)`

#### Scenario: AppID 错误时的提示
- **WHEN** 获取 access_token 时返回 errcode 40013
- **THEN** 错误信息在 errcode 与 errmsg 之外，提示核对凭证的 `开发者ID(appid)`

#### Scenario: 凭证测试给出同样的提示
- **WHEN** 用户填写错误的 AppSecret 并点击测试，获取 access_token 时返回 errcode 40125
- **THEN** 界面提示测试失败，展示的内容与节点执行失败时的错误信息一致，包含 errcode、errmsg 与核对 `开发者密码(secret)` 的提示

#### Scenario: 没有登记提示的 errcode
- **WHEN** 获取 access_token 时返回一个没有登记提示的 errcode
- **THEN** 错误信息只包含该 errcode 与 errmsg

#### Scenario: 业务接口返回相同的 errcode
- **WHEN** access_token 获取成功，业务接口返回 errcode 40013
- **THEN** 节点按接口错误报错，错误信息不出现核对凭证 `开发者ID(appid)` 的提示
