# n8n-nodes-wechat

[![npm version](https://img.shields.io/npm/v/n8n-nodes-wechat)](https://www.npmjs.com/package/n8n-nodes-wechat)
[![npm downloads](https://img.shields.io/npm/dm/n8n-nodes-wechat)](https://www.npmjs.com/package/n8n-nodes-wechat)
[![Node.js Version](https://img.shields.io/node/v/n8n-nodes-wechat)](https://nodejs.org/)
[![GitHub license](https://img.shields.io/github/license/malonzhao/n8n-nodes-wechat)](https://github.com/malonzhao/n8n-nodes-wechat/blob/main/LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/malonzhao/n8n-nodes-wechat)](https://github.com/malonzhao/n8n-nodes-wechat/stargazers)

> n8n community nodes for WeChat Official Account, WeCom (WeChat Work) and WeChat ClawBot. The node UI and documentation are in Chinese.

在 [n8n](https://n8n.io/) 工作流中接入微信公众号（订阅号、服务号）、企业微信和个人微信的 ClawBot：调用服务端接口，接收平台推送的消息与事件，并回复消息。

n8n 是一个[公平代码许可](https://docs.n8n.io/reference/license/)的工作流自动化平台，本包以社区节点的方式安装。

[功能概览](#功能概览) · [安装](#安装) · [凭证](#凭证) · [使用要点](#使用要点) · [节点版本](#节点版本) · [兼容性](#兼容性) · [相关资源](#相关资源)

## 功能概览

| 节点                           | 用途                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| Wechat OfficialAccount         | 调用公众号服务端接口，或被动回复用户消息                                              |
| Wechat OfficialAccount Trigger | 接收公众号推送的消息与事件，支持明文、兼容、安全三种模式                              |
| Wechat Work                    | 调用企业微信服务端接口，向群聊推送消息，或被动回复成员消息                            |
| Wechat Work Trigger            | 接收企业微信自建应用的消息与事件回调                                                  |
| Wechat ClawBot                 | 扫码绑定个人微信，以 ClawBot 身份给绑定者本人发消息                                   |
| Wechat ClawBot Trigger         | 以长轮询接收绑定者在微信里发给 ClawBot 的私聊消息，可下载其中的图片、语音、文件与视频 |

### Wechat OfficialAccount

| 资源     | 能力                                                         |
| -------- | ------------------------------------------------------------ |
| 被动回复 | 直接应答用户消息：文本、图片、语音、视频、音乐、图文         |
| 客服消息 | 发送客服消息、设置输入状态，管理客服账号与会话，获取聊天记录 |
| 素材管理 | 上传、获取、删除临时素材与永久素材，上传图文消息图片         |
| 用户管理 | 获取关注用户与用户信息，管理标签、备注名与黑名单             |
| 菜单管理 | 创建、查询、删除自定义菜单与个性化菜单                       |
| 模板消息 | 设置所属行业，选用与删除模板，发送模板消息                   |
| 留言管理 | 打开或关闭文章留言，查看、精选、回复、删除留言               |
| 草稿管理 | 新增、更新、获取、删除草稿                                   |
| 发布管理 | 发布草稿，查询发布状态与已发布文章，删除已发布文章           |
| 通用接口 | 调用节点尚未覆盖的公众号服务端接口                           |

### Wechat Work

| 资源                   | 能力                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| 消息推送（原群机器人） | 向内部群聊推送消息：文本、Markdown、MarkdownV2、图片、图文、文件、语音、模板卡片                     |
| 应用消息               | 以自建应用身份给成员发送或撤回消息：文本、Markdown、图片、语音、视频、文件、文本卡片、图文、模板卡片 |
| 素材管理               | 上传临时素材、上传图片、获取临时素材                                                                 |
| 客户联系               | 查询跟进成员、客户与客户群，修改客户备注                                                             |
| 通用接口               | 调用节点尚未覆盖的企业微信服务端接口，例如通讯录、审批、打卡                                         |
| 被动回复               | 直接应答成员消息：文本、图片、语音、视频、图文                                                       |

### Wechat ClawBot

| 资源 | 能力                                                                             |
| ---- | -------------------------------------------------------------------------------- |
| 消息 | 给绑定者本人发送文本（超长时自动拆分）、图片、视频、文件、输入状态与工具调用进度 |
| 登录 | 获取登录二维码、查询扫码状态，取得填写凭证所需的令牌                             |

部分列表操作提供「返回全部」，开启后自动翻页。本包不支持企业微信的智能机器人；ClawBot 不支持群聊和他人绑定。

各操作的参数、输出与限制见[公众号文档](docs/official-account.md)、[企业微信文档](docs/wechat-work.md)和 [ClawBot 文档](docs/clawbot.md)。

## 安装

按照 n8n 社区节点文档中的[安装指南](https://docs.n8n.io/integrations/community-nodes/installation/)操作，包名为 `n8n-nodes-wechat`。

## 凭证

Wechat OfficialAccount API 与 Wechat Work API 凭证会自动获取、缓存并刷新 access_token。

**Wechat OfficialAccount API**：用于两个公众号节点。

- 填写开发者ID(appid) 与开发者密码(secret)，即公众号的 AppID 与 AppSecret。
- 需要把 n8n 服务器的出口 IP 加入公众号的 IP 白名单，否则接口返回 errcode 40164。

**Wechat Work API**：用于 Wechat Work 节点的应用消息、素材管理、客户联系与通用接口，Wechat Work Trigger 可选。

- 填写企业ID(corpid)、应用Secret(corpsecret) 与应用ID(agentid)；应用ID(agentid) 只在发送应用消息时必填。
- 需要在自建应用的「企业可信IP」中加入 n8n 服务器的出口 IP，否则接口返回 errcode 60020。
- 调用客户联系接口还需要「客户联系」的 Secret，或把自建应用设为可调用接口的应用，否则接口返回 errcode 48002。

**Wechat Work Message Push API**：只用于「消息推送（原群机器人）」。

- 在消息推送Key(key) 中填写内部群聊「消息推送」Webhook 地址中的 key，也可以直接粘贴完整地址。

**Wechat ClawBot API**：用于 Wechat ClawBot 的「消息」资源与 Wechat ClawBot Trigger，「登录」资源不需要凭证。

- 填写 Bot令牌(bot_token)、接口地址(baseurl) 与扫码用户ID(ilink_user_id)，三者都来自「登录」资源中「查询扫码状态」的输出；插件版本(channel_version) 与 Bot标识(bot_agent) 一般留空。
- 同一个微信号同一时间只能绑定一个 ClawBot 宿主：重新扫码后，之前的令牌（包括 OpenClaw 的绑定）立即失效。

获取步骤与排查方法见[公众号凭证](docs/official-account.md#凭证)、[企业微信凭证](docs/wechat-work.md#凭证)和 [ClawBot 凭证](docs/clawbot.md#凭证)。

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

Wechat Work Trigger 与 v2 的 Wechat OfficialAccount Trigger 都提供「响应方式」：

- **立即返回**（默认）：Trigger 立刻应答平台，再执行工作流。适合耗时较长的流程，需要回消息时用客服消息或应用消息主动发送。
- **被动回复**：由工作流中的「被动回复」操作生成应答。平台 5 秒内收不到响应会重试并重复触发工作流，所以工作流须在 5 秒内执行到「被动回复」，并且每个分支都要以它结束。

未认证的订阅号没有客服消息接口，只能用被动回复。公众号使用兼容模式或安全模式时，被动回复的节点须与 Trigger 选择同一公众号的凭证。

### 调用未覆盖的接口

资源选择「通用接口」、操作选择「调用接口」，填写接口路径即可，节点会自动附加 access_token。

不要在 HTTP Request 节点中使用 Wechat OfficialAccount API 或 Wechat Work API 凭证：access_token 失效时微信返回的是 HTTP 200 加 errcode，HTTP Request 不会刷新凭证，请求会持续失败。

## 节点版本

公众号的两个节点同时提供 v1 与 v2，企业微信的两个节点只有一个版本。

- 新拖入画布的节点使用 v2；已有工作流中的节点保持 v1，行为不变。
- v2 逐项执行每个输入 item，按 errcode 判定失败，在 access_token 失效时自动刷新并重放，并新增「返回全部」、「通用接口」和 Trigger 的「响应方式」。
- 换用 v2 需要删除原节点后重新添加并重新填写参数。Trigger 换用后 Webhook URL 会变，需要到微信开发者平台「消息与事件推送」中更新 URL 并重新验证；主节点的输出结构有变化，下游表达式可能需要调整。
- 回退到不含 v2 的旧版本 npm 包后，已保存的 v2 节点无法加载，需要重新添加为 v1 节点。

完整差异见 [v2 与 v1 的差异](docs/official-account.md#v2-与-v1-的差异)。

v1 执行路径冻结，只做经立项的共享层缺陷修复，目前有：

- 「回复音乐消息」被动回复原先把音乐信息放在 `<Video>` 元素中，现已改为 `<Music>`，v1 同样生效。节点输出中对应的键也从 `Video` 改为 `Music`，下游引用 `$json.Video.…` 的表达式需要改为 `$json.Music.…`。
- 请求方式：「获取关注用户列表」的「起始用户OpenID(next_openid)」从请求体改到查询参数，此前填写后不生效；「删除草稿」改为 POST；「获取客户会话状态」改为 GET，「用户OpenID(openid)」放在查询参数中。
- 默认值与范围：「获取文章留言列表」的「获取数目(count)」默认 49，范围 1–49；「获取聊天记录」的「开始时间(starttime)」默认为 1 小时前，「消息ID(msgid)」默认 1，「数量(number)」上限改为 10000。
- 选项：「上传临时素材」的「素材类型(type)」新增缩略图。
- 必填标记：「获取永久素材」「删除永久素材」「获取临时素材」「获取高清语音素材」「更新草稿」的「媒体文件ID(media_id)」，「新增草稿」中图文消息的「封面媒体文件ID(thumb_media_id)」，以及「获取标签下用户列表」的「标签ID(tagid)」改为必填。
- 节点加载：此前在 Node.js 20.15–20.18、22.0–22.11 上，全部节点都因 `ERR_REQUIRE_ESM` 无法加载，现已修复，v1 同样生效。升级社区包后不需要修改工作流。
- 上传文件名：「上传临时素材」「上传永久素材」上传 MIME 为 `audio/mpeg`、文件名没有扩展名的 MP3 时，此前以 `.mpga` 上传，公众号返回 40005；现已改为 `.mp3`，v1 同样生效，升级社区包后不需要修改工作流。
- 参数值为 `null`：参数或其中的子字段求值为 `null`（如表达式引用了上游输出中值为 `null` 的字段）时，此前报 `Cannot convert undefined or null to object`；现已修复，`null` 原样交给接口判定，v1 同样生效，升级社区包后不需要修改工作流。

## 兼容性

- 运行需要 Node.js 20.15 及以上。
- 参与开发需要 Node.js 24 及以上，这是开发工具链 `@n8n/node-cli` 与 `npm run dev` 启动的 n8n 的要求。
- 基于 `n8n-workflow` 1.120.x 开发与测试。
- 界面文案与错误信息为中文。
- ClawBot 节点使用腾讯 iLink Bot 协议，它不是公开的开放平台接口，本包依据官方插件 `@tencent-weixin/openclaw-weixin` 2.4.10 与其协议文档实现。服务端会校验插件版本，腾讯调整支持范围或终止该功能时节点可能失效；使用受《微信ClawBot功能使用条款》约束，只支持绑定者本人私聊。

## 相关资源

- [公众号文档](docs/official-account.md)、[企业微信文档](docs/wechat-work.md)、[ClawBot 文档](docs/clawbot.md)
- [微信开放文档](https://developers.weixin.qq.com/doc/)
- [企业微信开发者中心](https://developer.work.weixin.qq.com/document/path/90664)
- [n8n 社区节点文档](https://docs.n8n.io/integrations/community-nodes/installation/)

## 许可证与支持

本项目采用 MIT 许可证，详见 [LICENSE](LICENSE)。

有问题或功能请求，请在仓库中创建 [issue](https://github.com/malonzhao/n8n-nodes-wechat/issues)，也欢迎提交 pull request。
