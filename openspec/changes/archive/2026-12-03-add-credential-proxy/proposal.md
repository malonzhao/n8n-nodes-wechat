# Proposal

## Why

公众号的 IP 白名单与企业微信的企业可信 IP 都按请求来源 IP 校验。很多 n8n 部署在家庭网络或个人电脑上，公网 IP 是动态的，IP 一变接口就返回 40164 或 60020，用户只能反复去后台改白名单。让这两类凭证的请求经由一个固定出口 IP 的代理发出，白名单里只需要登记代理的出口 IP。

n8n 已经支持用 `HTTP_PROXY`、`HTTPS_PROXY` 环境变量设置代理，但它作用于整个实例的全部节点，无法只让微信接口的请求走代理。

## What Changes

- `WeCom API` 与 `Wechat OfficialAccount API` 凭证新增代理配置：
  - `启用代理` 开关，默认关闭；
  - 打开后显示 `代理地址`（必填）、`代理用户名`、`代理密码`（密码框），关闭时这三个字段隐藏。
- 开关打开时，使用该凭证的全部请求都经代理发出：换取 access_token、业务接口（含素材上传下载）、凭证测试；公众号节点 v1 与 v2 都生效。开关关闭时不使用凭证中的代理配置。
- 只支持 `http://` 与 `https://` 代理。其他协议（含 SOCKS5）、地址中带用户名密码、带路径或查询参数时，在本地报错，不发出请求。
- 代理不可用时请求失败，不回退为直连；换取 access_token 这一步与 v2、企业微信的业务请求在报错中附带核对代理配置的提示。
- 40164、60020 的排查提示改为同时说明两种情况：未启用代理时登记 n8n 服务器的出口 IP，启用代理时登记代理服务器的出口 IP。
- README 与两份平台文档补充代理的配置方法、适用的 n8n 版本与限制。

不在范围内：

- `WeCom Message Push API`（没有来源 IP 限制）与 `Wechat ClawBot API` 不加代理配置；
- 不支持 SOCKS 代理；
- 不提供把接口基础地址改成反向代理中转地址的能力。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `wecom/credentials`：
  - 新增代理配置字段、请求经代理发出、代理地址校验、代理请求失败四项需求；
  - 「应用凭证字段」的表单内容增加 `启用代理` 开关；
  - 「凭证测试」中 60020 的提示改为区分是否启用代理。
- `official-account/credentials`：
  - 新增代理配置字段、请求经代理发出、代理地址校验、代理请求失败四项需求；
  - 「access_token 获取失败」与「凭证测试」中 40164 的提示改为区分是否启用代理。

## Impact

- 代码：
  - `credentials/WeComApi.credentials.ts`、`credentials/WechatOfficialAccountApi.credentials.ts`：新增字段，`authenticate` 由声明式改为函数形式，换取 access_token 的请求带上代理；
  - `utils/` 新增两个凭证共用的代理字段定义与代理选项构造；
  - `utils/WechatExecutor.ts`：业务请求失败时按凭证的代理开关附带提示，属于向后兼容的扩展；
  - `nodes/WeCom/GenericFunctions.ts`、`nodes/WechatOfficialAccount/GenericFunctions.ts`：`TRUSTED_IP_HINT`、`IP_WHITELIST_HINT` 的文案。
- 兼容性：
  - 已保存的凭证没有代理字段，按开关关闭处理，行为不变；
  - 不改任何节点 `name`、凭证 `name`、已有参数 `name`；新增的四个凭证参数 `name` 发布后不可更改；
  - 公众号节点 v1 的执行代码不改，因与 v2 共用凭证而随之经代理发出请求。
- 运行环境：代理依赖 n8n 为 `helpers.httpRequest` 的 `proxy` 选项建立 CONNECT 隧道的能力，只面向 n8n 2.x，文档写明需要 n8n 2.0 及以上，不考虑 n8n 1.x 的兼容。
- 依赖：不新增依赖，`proxy` 选项在锁定的 `n8n-workflow` 类型声明中已存在。
- 文档：`README.md` 的「凭证」、`docs/wecom.md` 与 `docs/official-account.md` 的凭证章节、项目 `CLAUDE.md` 的结构清单。
