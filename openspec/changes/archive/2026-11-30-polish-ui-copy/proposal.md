# Proposal

## Why

两组节点的界面文案是在不同时期分别写成的，风格和准确度参差不齐：

- **对照官方文档的写法不统一**：参数显示名有的带接口字段名，有的不带；带的又常被 lint 改成首字母大写，例如 `数量(Count)` 对应的字段是 `count`，`文本信息(Text)` 实际发送的字段是 `Content`。
- **还有英文残留**：节点说明、素材操作名后缀如 `(getMaterial)`、素材类型选项如 `图片(Image)`，画布副标题显示的也是 `comment: listComment` 这样的原始取值。
- **同一概念叫法不一**：例如媒体ID / 素材ID / 媒体文件ID，资源「留言管理」下的操作却叫「评论」。
- **说明的位置和写法不一**：公众号的说明多放在只在悬停时出现的 description 里，还带“注意：”“说明：”前缀，部分限制条件直接写进了显示名。

用户对照微信官方文档填写参数时，需要自己猜字段对应关系。这次把全部界面文案按一套规则重写，并逐条核对是否与当前功能一致。

## What Changes

- **参数显示名**：
  - 有接口字段的参数统一写成 `中文(接口字段名)`，字段名照抄官方原名，不改大小写，例如 `客服账号(kf_account)`、`接收方(ToUserName)`。
  - 没有接口字段的 n8n 本地参数只写中文，例如 `返回全部`、`请求方法`、`二进制字段`。
  - `资源(Resource)`、`操作(Operation)` 保持不变。

- **lint 配置**：在 `eslint.config.mjs` 中对 `nodes/**` 关闭 `n8n-nodes-base/node-param-display-name-miscased`。这条规则要求每个词的首字母大写，与照抄接口字段名冲突。
- **中文化**：节点说明、操作名、操作说明、选项名、参数说明全部改为中文

  以下保留英文：
  - 节点与凭证的 `displayName`、`defaults.name`；
  - lint 锁定的 `returnAll`、`limit` 描述；
  - 专有名词，如 GET/POST、Markdown、IOS/Android。

- **画布副标题**：两个主节点的副标题改为显示中文资源名与操作名。映射表从选项定义生成。
- **说明位置**：参数说明统一放在 hint，去掉“注意：”“说明：”等前缀；写在显示名里的限制条件移到 hint。公众号的每个操作补上只写限制条件与适用范围的 description。
- **术语与操作名**：按管理后台的叫法统一术语。公众号相应调整操作名：
  - 「评论」改为「留言」，如「查看指定文章的评论数据」改为「获取文章留言列表」；
  - 「新增临时素材」改为「上传临时素材」；
  - 「删除发布文章」改为「删除已发布文章」；
  - 「获取标签下粉丝列表」改为「获取标签下用户列表」；
  - 资源「消息模板管理」改为「模板消息」；
  - 去掉操作名中的英文后缀。

  企业微信被动回复的操作名与 action 统一为「回复文本消息」等。

- **准确性**：hint 中涉及数值限制、格式与取值来源的内容，逐条对照官方文档核实；与当前行为不符的文案按实际行为改正。
- **同步改动**：错误信息中引用的参数显示名与界面逐字一致，并同步更新测试断言、`docs/`、README 中的引用，以及 CLAUDE.md 中的文案与 lint 规则。

节点 `name`、参数 `name`、选项 `value`、参数类型与结构都不改变，已保存的工作流无需任何调整，不涉及 **BREAKING** 变更。

## Capabilities

### New Capabilities

- `ui-copy`：两组节点与凭证的界面文案约定，包括参数显示名格式、中文化范围与例外、说明的位置、全项目术语表、操作名与操作说明、画布副标题，以及错误信息对显示名的引用。

### Modified Capabilities

- `official-account/comment`：操作名由「评论」改为「留言」，需求中引用的「查看指定文章的评论数据」「标记评论精选」随之更新。
- `official-account/list-pagination`：「返回全部」覆盖的列表操作中，三个操作改名：
  - 「获取标签下粉丝列表」改为「获取标签下用户列表」；
  - 「获取已发布的消息列表」改为「获取已发布文章列表」；
  - 「查看指定文章的评论数据」改为「获取文章留言列表」。
- `official-account/material`：「新增临时素材」改为「上传临时素材」，「媒体ID」统一为「媒体文件ID」。
- `official-account/customer-service`：发送客服消息本地校验的必填内容中，「媒体ID」「缩略图媒体ID」「封面媒体ID」统一为媒体文件ID，「跳转 Url」改为「跳转链接」。
- `official-account/draft`：「媒体ID」「封面媒体ID」统一为「媒体文件ID」「封面媒体文件ID」。
- `official-account/callback`：音乐回复元素中的「缩略图媒体ID」改为「缩略图媒体文件ID」。
- `official-account/publish`：「删除发布文章」改为「删除已发布文章」。
- `official-account/user`：「获取标签下粉丝列表」改为「获取标签下用户列表」。
- `official-account/credentials`：凭证字段显示名改为 `开发者ID(appid)`、`开发者密码(secret)`。
- `wechat-work/credentials`：消息推送凭证字段显示名改为 `消息推送Key(key)`。
- `wechat-work/callback`：被动回复场景中的操作名「被动回复 - 文本」等改为「回复文本消息」「回复图文消息」。

## Impact

- **源码**：
  - `nodes/WechatOfficialAccount/**`、`nodes/WechatWork/**` 中各操作文件与 `index.ts` 的 description；
  - 两个主节点的 subtitle；
  - `GenericFunctions.ts` 与各操作中引用显示名的错误信息；
  - `credentials/*.credentials.ts` 的字段显示名与说明。
- **配置与规则**：`eslint.config.mjs`；CLAUDE.md 的「lint 豁免」与「UI 文案」两节。
- **文档**：`docs/official-account.md`、`docs/wechat-work.md` 的参数表与操作名；README 中引用的操作名，如「节点版本」一节。
- **测试**：断言 hint、显示名或错误信息片段的用例。
- **用户**：在节点面板中按旧操作名搜索的用户需要改用新名称。已保存工作流的参数取值与执行结果不变。
