# Spec Delta

## MODIFIED Requirements

### Requirement: 跨节点凭证隔离
在同一 n8n 进程内，公众号节点与企业微信节点以任意顺序或并发执行时，每次请求 SHALL 只使用本节点的凭证类型、凭证实例与接口基础地址。两类节点共用执行逻辑时，一方的 access_token 缓存、errcode 提示与报错文案 MUST 不出现在另一方的请求或报错中。公众号节点 v1 的执行行为 MUST 保持不变。

#### Scenario: 先公众号后企业微信
- **WHEN** 进程启动后先执行一次公众号节点，再执行企业微信节点
- **THEN** 企业微信节点的请求发往 `https://qyapi.weixin.qq.com` 并使用企业微信凭证，执行成功

#### Scenario: 两个企业微信凭证并发
- **WHEN** 两个工作流分别使用不同企业的 `Wechat Work API` 凭证并发执行
- **THEN** 每个请求携带的都是各自凭证换取的 access_token

#### Scenario: 公众号 v2 与企业微信并发
- **WHEN** 公众号 v2 节点与企业微信节点并发执行，两者的接口都返回 errcode 不为 0 的响应
- **THEN** 公众号节点的请求发往 `https://api.weixin.qq.com`，报错为公众号的文案与提示；企业微信节点的报错为企业微信的文案与提示，两边互不串用
