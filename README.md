# n8n-nodes-wechat

[![npm version](https://img.shields.io/npm/v/n8n-nodes-wechat)](https://www.npmjs.com/package/n8n-nodes-wechat)
[![npm downloads](https://img.shields.io/npm/dm/n8n-nodes-wechat)](https://www.npmjs.com/package/n8n-nodes-wechat)
[![Node.js Version](https://img.shields.io/node/v/n8n-nodes-wechat)](https://nodejs.org/)
[![GitHub license](https://img.shields.io/github/license/malonzhao/n8n-nodes-wechat)](https://github.com/malonzhao/n8n-nodes-wechat/blob/main/LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/malonzhao/n8n-nodes-wechat)](https://github.com/malonzhao/n8n-nodes-wechat/stargazers)

> n8n community nodes for WeChat Official Account, WeCom and WeChat ClawBot. The node UI and documentation are in Chinese.

在 [n8n](https://n8n.io/) 工作流中接入微信公众号（订阅号、服务号）、企业微信和个人微信的 ClawBot：调用服务端接口，接收平台推送的消息与事件，并回复消息。

n8n 是一个[公平代码许可](https://docs.n8n.io/reference/license/)的工作流自动化平台，本包以社区节点的方式安装。

> [!WARNING]
> **从 2.1 及更早版本升级到 2.2.0 前请先阅读**：企业微信节点与凭证已改名为 Wechat WeCom，旧版本不兼容：
>
> - 工作流中原有的 WeCom、WeCom Trigger 节点会显示为无法识别，需要换成 Wechat WeCom、Wechat WeCom Trigger 节点；
> - 原有的 WeCom API、WeCom Message Push API 凭证不能再被选用，需要新建 Wechat WeCom API、Wechat WeCom Message Push API 凭证；
> - 换成新的 Trigger 节点后回调地址整体变化（末段由 `wecom` 变为 `wechat-wecom`），需要把新地址填写到企业微信管理后台并重新保存验证。
>
> 迁移步骤见[从 WeCom 节点迁移](docs/wecom.md#从-wecom-节点迁移)。

[功能概览](#功能概览) · [安装](#安装) · [凭证](#凭证) · [使用要点](#使用要点) · [相关资源](#相关资源)

## 功能概览

| 节点                           | 用途                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| Wechat OfficialAccount         | 调用公众号服务端接口，或被动回复用户消息                                              |
| Wechat OfficialAccount Trigger | 接收公众号推送的消息与事件，支持明文、兼容、安全三种模式                              |
| Wechat WeCom                   | 调用企业微信服务端接口，向群聊推送消息，或被动回复成员消息                            |
| Wechat WeCom Trigger           | 接收企业微信自建应用的消息与事件回调                                                  |
| Wechat ClawBot                 | 扫码绑定个人微信，以 ClawBot 身份给绑定者本人发消息                                   |
| Wechat ClawBot Trigger         | 以长轮询接收绑定者在微信里发给 ClawBot 的私聊消息，可下载其中的图片、语音、文件与视频 |

### 微信公众号

| 资源     | 能力                                                         |
| -------- | ------------------------------------------------------------ |
| 被动回复 | 直接应答用户消息：文本、图片、语音、视频、音乐、图文         |
| 客服消息 | 发送客服消息、设置输入状态，管理客服账号与会话，获取聊天记录 |
| 素材管理 | 上传、获取临时素材与永久素材，删除永久素材，上传图文消息图片 |
| 用户管理 | 获取关注用户与用户信息，管理标签、备注名与黑名单             |
| 菜单管理 | 创建、查询、删除自定义菜单与个性化菜单                       |
| 模板消息 | 设置所属行业，选用与删除模板，发送模板消息                   |
| 留言管理 | 打开或关闭文章留言，查看、精选、回复、删除留言               |
| 草稿管理 | 新增、更新、获取、删除草稿                                   |
| 发布管理 | 发布草稿，查询发布状态与已发布文章，删除已发布文章           |
| 通用接口 | 调用节点尚未覆盖的公众号服务端接口                           |

### 企业微信

| 资源                   | 能力                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| 消息推送（原群机器人） | 向内部群聊推送消息：文本、Markdown、MarkdownV2、图片、图文、文件、语音、模板卡片                     |
| 应用消息               | 以自建应用身份给成员发送或撤回消息：文本、Markdown、图片、语音、视频、文件、文本卡片、图文、模板卡片 |
| 素材管理               | 上传临时素材、上传图片、获取临时素材                                                                 |
| 客户联系               | 查询跟进成员、客户与客户群，修改客户备注                                                             |
| 通用接口               | 调用节点尚未覆盖的企业微信服务端接口，例如通讯录、审批、打卡                                         |
| 被动回复               | 直接应答成员消息：文本、图片、语音、视频、图文                                                       |

### 个人微信 ClawBot

| 资源 | 能力                                                                             |
| ---- | -------------------------------------------------------------------------------- |
| 消息 | 给绑定者本人发送文本（超长时自动拆分）、图片、视频、文件、输入状态与工具调用进度 |
| 登录 | 获取登录二维码、查询扫码状态，取得填写凭证所需的令牌                             |

部分列表操作提供「返回全部」，开启后自动翻页。本包不支持企业微信的智能机器人；ClawBot 不支持群聊和他人绑定。

各操作的参数、输出与限制见[公众号文档](docs/official-account.md)、[企业微信文档](docs/wecom.md)和 [ClawBot 文档](docs/clawbot.md)。

## 安装

按照 n8n 社区节点文档中的[安装指南](https://docs.n8n.io/integrations/community-nodes/installation/)操作，包名为 `n8n-nodes-wechat`。运行需要 Node.js 20.15 及以上。

## 凭证

Wechat OfficialAccount API 与 Wechat WeCom API 凭证会自动获取、缓存并刷新 access_token。

**Wechat OfficialAccount API**：用于两个公众号节点。

- 填写开发者ID(appid) 与开发者密码(secret)，即公众号的 AppID 与 AppSecret。
- 需要把 n8n 服务器的出口 IP 加入公众号的 IP 白名单，否则接口返回 errcode 40164。
- 出口 IP 不固定时，可以在凭证中启用代理（需要 n8n 2.0 及以上），让请求经出口 IP 固定的代理发出，白名单改为登记代理服务器的出口 IP，见[公众号凭证的代理](docs/official-account.md#代理)。

**Wechat WeCom API**：用于 Wechat WeCom 节点的应用消息、素材管理、客户联系与通用接口，Wechat WeCom Trigger 可选。

- 填写企业ID(corpid)、应用Secret(corpsecret) 与应用ID(agentid)；应用ID(agentid) 只在发送应用消息时必填。
- 需要在自建应用的「企业可信IP」中加入 n8n 服务器的出口 IP，否则接口返回 errcode 60020。
- 出口 IP 不固定时，可以在凭证中启用代理（需要 n8n 2.0 及以上），让请求经出口 IP 固定的代理发出，「企业可信IP」改为登记代理服务器的出口 IP，见[企业微信凭证的代理](docs/wecom.md#代理)。
- 调用客户联系接口还需要「客户联系」的 Secret，或把自建应用设为可调用接口的应用，否则接口返回 errcode 48002。

**Wechat WeCom Message Push API**：只用于「消息推送（原群机器人）」。

- 在消息推送Key(key) 中填写内部群聊「消息推送」Webhook 地址中的 key，也可以直接粘贴完整地址。

**Wechat ClawBot API**：用于 Wechat ClawBot 的「消息」资源与 Wechat ClawBot Trigger，「登录」资源不需要凭证。

- 填写 Bot令牌(bot_token)、接口地址(baseurl) 与扫码用户ID(ilink_user_id)，三者都来自「登录」资源中「查询扫码状态」的输出；插件版本(channel_version) 与 Bot标识(bot_agent) 一般留空。
- 同一个微信号同一时间只能绑定一个 ClawBot 宿主：重新扫码后，之前的令牌（包括 OpenClaw 的绑定）立即失效。

获取步骤与排查方法见[公众号凭证](docs/official-account.md#凭证)、[企业微信凭证](docs/wecom.md#凭证)和 [ClawBot 凭证](docs/clawbot.md#凭证)。

## 使用要点

### 接收消息与事件

1. 在工作流中添加 Trigger，填写令牌(Token) 与消息加解密密钥(EncodingAESKey)，并激活工作流。
2. 把 Trigger 的生产环境 Webhook URL 填到平台后台，令牌与密钥填成与节点一致：
   - 公众号：微信开发者平台「我的业务」-「公众号」-「消息与事件推送」，数据格式选择 XML。
   - 企业微信：自建应用详情页的「接收消息」-「设置API接收」。
3. 在后台保存。保存时平台会发起一次 URL 验证，所以必须先激活工作流。

Wechat ClawBot Trigger 不需要 Webhook URL，激活后由 n8n 主动以长轮询收取消息。同一凭证只应由一个 Trigger 收取，手动测试 Trigger 或多个工作流同时收取时，同一条消息可能被重复处理。

### ClawBot 的回复与主动发送

Wechat ClawBot 的「消息」资源中，接收方与上下文令牌都可以留空：放在 Wechat ClawBot Trigger 下游时，自动回复触发本次执行的那条消息；由定时触发器等其他方式触发时，发给凭证中的扫码用户，并使用同一工作流中 Trigger 缓存的上下文令牌。绑定后用户还没有给 ClawBot 发过消息时，主动发送的接口可能返回成功但消息不会送达，详见 [ClawBot 文档](docs/clawbot.md)。首次接入的完整步骤见 ClawBot 文档的[快速上手](docs/clawbot.md#快速上手)。

### 立即返回与被动回复

Wechat WeCom Trigger 与 v2 的 Wechat OfficialAccount Trigger 都提供「响应方式」：

- **立即返回**（默认）：Trigger 立刻应答平台，再执行工作流。适合耗时较长的流程，需要回消息时用客服消息或应用消息主动发送。
- **被动回复**：由工作流中的「被动回复」操作生成应答。平台 5 秒内收不到响应会重试并重复触发工作流，所以工作流须在 5 秒内执行到「被动回复」，并且每个分支都要以它结束。

未认证的订阅号没有客服消息接口，只能用被动回复。公众号使用兼容模式或安全模式时，被动回复的节点须与 Trigger 选择同一公众号的凭证。

### 调用未覆盖的接口

资源选择「通用接口」、操作选择「调用接口」，填写接口路径即可，节点会自动附加 access_token。

不要在 HTTP Request 节点中使用 Wechat OfficialAccount API 或 Wechat WeCom API 凭证：access_token 失效时微信返回的是 HTTP 200 加 errcode，HTTP Request 不会刷新凭证，请求会持续失败。

## 相关资源

- [公众号文档](docs/official-account.md)、[企业微信文档](docs/wecom.md)、[ClawBot 文档](docs/clawbot.md)
- [微信开放文档](https://developers.weixin.qq.com/doc/)
- [企业微信开发者中心](https://developer.work.weixin.qq.com/document/path/90664)
- [n8n 社区节点文档](https://docs.n8n.io/integrations/community-nodes/installation/)

## 许可证与支持

本项目采用 MIT 许可证，详见 [LICENSE](LICENSE)。

有问题或功能请求，请在仓库中创建 [issue](https://github.com/malonzhao/n8n-nodes-wechat/issues)，也欢迎提交 pull request。
