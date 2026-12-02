# Spec Delta

## ADDED Requirements

### Requirement: access_token 获取失败
gettoken 返回的 errcode 不为 0 时，节点 SHALL 执行失败，错误信息 MUST 包含企业微信返回的 errcode 与 errmsg。下列 errcode 的错误信息 MUST 附带排查提示，凭证测试在换取 access_token 这一步失败时 MUST 给出同样的提示；没有列出的 errcode 只展示 errcode 与 errmsg。这些提示 MUST 只用于换取 access_token 这一步。

| errcode | 提示要点 |
|---|---|
| 40013 | 核对凭证的 `企业ID(corpid)` |
| 40001 | 核对凭证的 `应用Secret(corpsecret)` |

#### Scenario: corpsecret 错误时的提示
- **WHEN** gettoken 返回 errcode 40001
- **THEN** 节点执行失败，错误信息包含 errcode 40001、企业微信返回的 errmsg，以及核对凭证 `应用Secret(corpsecret)` 的提示

#### Scenario: corpid 错误时的提示
- **WHEN** gettoken 返回 errcode 40013
- **THEN** 节点执行失败，错误信息包含 errcode 40013、企业微信返回的 errmsg，以及核对凭证 `企业ID(corpid)` 的提示

#### Scenario: 凭证测试给出同样的提示
- **WHEN** 用户填写错误的 corpsecret 并点击测试，gettoken 返回 errcode 40001
- **THEN** 界面提示测试失败，展示的内容与节点执行失败时的错误信息一致

#### Scenario: 没有登记提示的 errcode
- **WHEN** gettoken 返回一个没有登记提示的 errcode
- **THEN** 错误信息只包含该 errcode 与 errmsg
