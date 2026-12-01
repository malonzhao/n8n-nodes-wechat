# Spec Delta

## MODIFIED Requirements

### Requirement: 公众号凭证字段

系统 SHALL 提供 `Wechat OfficialAccount API` 凭证，包含两个必填字段：`开发者ID(appid)`，以及以密文形式录入的 `开发者密码(secret)`，括号中为获取 access_token 接口的字段名。已保存的凭证 MUST 无需重新填写即可在 v1 与 v2 节点中继续使用。

#### Scenario: 录入凭证

- **WHEN** 用户新建 `Wechat OfficialAccount API` 凭证
- **THEN** 表单展示 `开发者ID(appid)` 与 `开发者密码(secret)` 两个必填字段，开发者密码以密码框显示

#### Scenario: 沿用已有凭证

- **WHEN** 用户在升级后的包中打开此前保存的公众号凭证，并在节点中使用
- **THEN** 节点正常调用接口，不要求重新填写任何字段
