# Spec Delta

## MODIFIED Requirements

### Requirement: 搜索别名
每个节点 SHALL 提供搜索别名，用户在节点面板中输入别名时，对应的主节点与 Trigger 都 MUST 出现在搜索结果中。别名不区分大小写，取值如下：

| 节点 | 别名 |
|---|---|
| Wechat OfficialAccount、Wechat OfficialAccount Trigger | 微信、公众号、weixin |
| Wechat WeCom、Wechat WeCom Trigger | 微信、企业微信、wecom、weixin、wechat |
| Wechat ClawBot、Wechat ClawBot Trigger | 微信、weixin |

#### Scenario: 搜索公众号
- **WHEN** 用户在节点面板中输入「公众号」
- **THEN** 搜索结果包含 Wechat OfficialAccount 与 Wechat OfficialAccount Trigger

#### Scenario: 搜索企业微信
- **WHEN** 用户在节点面板中输入「企业微信」或「wecom」
- **THEN** 搜索结果包含 Wechat WeCom 与 Wechat WeCom Trigger

#### Scenario: 搜索微信
- **WHEN** 用户在节点面板中输入「微信」
- **THEN** 搜索结果包含本包的全部六个节点

#### Scenario: 按显示名搜索
- **WHEN** 用户在节点面板中输入「WeCom」或「Wechat WeCom」
- **THEN** 搜索结果包含 Wechat WeCom 与 Wechat WeCom Trigger

#### Scenario: 搜索 wechat
- **WHEN** 用户在节点面板中输入「wechat」
- **THEN** 搜索结果包含本包的全部六个节点，其中企业微信的两个节点显示为 Wechat WeCom 与 Wechat WeCom Trigger

### Requirement: 文档链接
每个节点 SHALL 带有指向本包仓库 `docs/` 下对应平台文档的链接，用户从节点设置面板打开文档时 MUST 进入该平台的文档，而不是 npm 包页面。

#### Scenario: 打开公众号节点的文档
- **WHEN** 用户在 Wechat OfficialAccount 节点的设置面板中点击文档链接
- **THEN** 浏览器打开本包的公众号文档

#### Scenario: 打开 Trigger 的文档
- **WHEN** 用户在 Wechat WeCom Trigger 的设置面板中点击文档链接
- **THEN** 浏览器打开本包的企业微信文档
