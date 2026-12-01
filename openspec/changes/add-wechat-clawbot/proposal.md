# Proposal

## Why

微信在 2026 年 3 月推出 ClawBot 插件：个人微信用户扫码后，可以在微信里通过私聊和自己部署的 AI 服务交互，底层是腾讯官方的 iLink Bot 协议（`ilinkai.weixin.qq.com`）。本包目前只覆盖公众号和企业微信，用户无法在个人微信里直接与 n8n 工作流（如 AI Agent）对话。iLink 协议是 HTTP JSON 加长轮询，官方插件以 MIT 协议开源，协议文档也给出了非 OpenClaw 宿主的接入方式，可以在不新增依赖的前提下接入。

本变更交付基础链路：扫码绑定、接收消息、回复文本、正在输入、工具调用进度和主动发送。媒体收发由后续变更 `add-wechat-clawbot-media` 完成；他人绑定（实名授权）等腾讯正式发布 3.x 协议后再立项。

## What Changes

- 新增凭证 `Wechat ClawBot API`：填写扫码得到的 bot_token、接口地址和扫码用户 ID；版本声明与 Bot 标识有默认值，可在凭证中覆盖。提供不收取、不发送消息的凭证测试。
- 新增节点 `Wechat ClawBot`：
  - 资源「登录」：获取登录二维码、查询扫码状态（覆盖数字校验、过期、换地址、已绑定等状态）。这一资源不需要凭证，用户把查询结果中的 bot_token 复制到凭证里。
  - 资源「消息」：发送文本消息（超长时自动拆分）、设置输入状态、发送工具调用进度。上下文令牌可以不填，不填时自动使用同一工作流中 Trigger 缓存的令牌，以支持主动发送。
- 新增节点 `Wechat ClawBot Trigger`：以长轮询接收用户发给 ClawBot 的私聊消息，每条消息触发一次工作流；同步游标持久化；bot_token 失效时报错并暂停一小时后重试；激活与停用时通知服务端上下线。
- 共用执行器 `utils/WechatExecutor.ts` 增加可选扩展点：自定义错误码读取（iLink 用 `ret`）、无损解析 uint64 消息 ID、按凭证解析接口地址、注入公共请求头与 `base_info`。未配置时行为不变。
- 项目规则 `CLAUDE.md`：服务端只支持拉取的 Trigger 允许使用 `trigger()`；结构与执行器章节加入 ClawBot。
- 新增 `docs/clawbot.md`，README 补充功能概览、凭证与使用要点。

不在本次范围：媒体收发（含语音 SILK 原样输出）、他人绑定（实名授权）、群聊（协议不支持）、本地引用消息还原（官方插件依赖本地 SQLite）、斜杠命令与配对白名单（官方插件本地功能）。

## Capabilities

### New Capabilities

- `clawbot/credentials`: ClawBot 凭证字段、请求鉴权与公共请求头、凭证测试、按资源选择凭证，以及 ClawBot 节点通用的逐项执行、错误判定与消息 ID 无损输出。
- `clawbot/login`: 通过扫码绑定个人微信、获取 bot_token 的两个操作及其状态处理。
- `clawbot/inbound`: Wechat ClawBot Trigger 以长轮询接收私聊消息、持久化游标、缓存上下文令牌、处理令牌失效与上下线通知。
- `clawbot/outbound`: 向绑定用户发送文本、设置输入状态、发送工具调用进度，以及上下文令牌的取值规则与主动发送。

### Modified Capabilities

- `ui-copy`: 「画布副标题」与「全项目术语统一」从公众号、企业微信两组节点扩展到 ClawBot 节点，并登记 ClawBot 的统一写法。

## Impact

- 代码：新增 `credentials/WechatClawBotApi.credentials.ts`、`nodes/WechatClawBot/**`（主节点、Trigger、`GenericFunctions.ts`、`actions/login/*`、`actions/message/*`、图标）；`utils/WechatExecutor.ts` 增加可选配置项，公众号与企业微信的调用方不需要修改。
- 配置：`package.json` 的 `n8n.nodes`、`n8n.credentials` 登记新节点与凭证；不新增依赖。
- 外部依赖：腾讯 iLink 服务（`https://ilinkai.weixin.qq.com`）。这不是公开的开放平台接口，协议依据腾讯开源的 `@tencent-weixin/openclaw-weixin` 插件及其协议文档；服务端会校验插件版本，腾讯调整支持范围或终止功能时节点可能失效。使用受《微信ClawBot功能使用条款》约束，只支持绑定者本人私聊。
- 文档与规则：`docs/clawbot.md`、`README.md`、`CLAUDE.md`。
