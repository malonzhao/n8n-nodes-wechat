# node-discovery Specification

## Purpose

约定本包各节点在 n8n 节点面板中的可发现性：用户用中文或常见叫法搜索时能找到对应节点，节点归入固定的分类，并带有指向本包文档的链接；这些信息在以社区包方式安装后同样有效。

## Requirements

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

### Requirement: 节点分类
本包的全部节点 SHALL 归入 n8n 的 Communication 分类。

#### Scenario: 查看分类
- **WHEN** n8n 加载本包的任一节点
- **THEN** 该节点的分类中包含 Communication

### Requirement: 文档链接
每个节点 SHALL 带有指向本包仓库 `docs/` 下对应平台文档的链接，用户从节点设置面板打开文档时 MUST 进入该平台的文档，而不是 npm 包页面。

#### Scenario: 打开公众号节点的文档
- **WHEN** 用户在 Wechat OfficialAccount 节点的设置面板中点击文档链接
- **THEN** 浏览器打开本包的公众号文档

#### Scenario: 打开 Trigger 的文档
- **WHEN** 用户在 Wechat WeCom Trigger 的设置面板中点击文档链接
- **THEN** 浏览器打开本包的企业微信文档

### Requirement: 安装后元数据仍然有效
n8n 以社区包方式安装本包后，package.json 中登记的每个节点 SHALL 都带有搜索别名、分类与文档链接。安装校验 MUST 检查每个节点的元数据随包发布且可以读取，任一节点缺失时安装校验 MUST 失败。

#### Scenario: 发布包缺少元数据
- **WHEN** 构建产物中某个节点的元数据文件缺失或无法读取
- **THEN** 安装校验失败，并指出是哪个节点

#### Scenario: 新增节点时遗漏元数据
- **WHEN** package.json 登记了一个新节点，但没有为它提供元数据
- **THEN** 安装校验失败，并指出是哪个节点
