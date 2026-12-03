# wecom/credentials Specification

## Purpose

定义企业微信节点使用的两类凭证、access_token 的获取缓存与失效重试、与公众号节点之间的凭证隔离，以及企业微信节点调用接口时统一的逐项执行与报错约定。

## Requirements

### Requirement: 应用凭证字段
系统 SHALL 提供 `WeCom API` 凭证，包含必填的企业 ID（corpid）、必填且以密文形式录入的应用 Secret（corpsecret），以及可选的应用 AgentId；凭证说明文字 MUST 准确描述企业微信概念，不得沿用公众号的描述。

#### Scenario: 录入应用凭证
- **WHEN** 用户新建 `WeCom API` 凭证
- **THEN** 表单展示 corpid、corpsecret、AgentId 三个字段，其中 corpsecret 以密码框显示，AgentId 可留空

#### Scenario: 缺少必填字段
- **WHEN** 用户未填写 corpid 或 corpsecret 就保存凭证
- **THEN** 表单阻止保存并提示该字段必填

### Requirement: access_token 获取与缓存
系统 SHALL 使用 corpid 与 corpsecret 调用 gettoken 获取 access_token，并将其与过期时间缓存在凭证中；缓存剩余有效期不少于 5 分钟时 MUST 直接复用，不得重复调用 gettoken。

#### Scenario: 首次调用
- **WHEN** 凭证中尚无 access_token，节点执行任一需要 access_token 的操作
- **THEN** 系统先调用 gettoken，缓存返回的 access_token 与过期时间，再以该 token 调用业务接口

#### Scenario: 缓存有效
- **WHEN** 缓存的 access_token 距过期还有 1 小时，节点再次执行
- **THEN** 系统直接使用缓存的 access_token，不调用 gettoken

#### Scenario: 临近过期
- **WHEN** 缓存的 access_token 距过期不足 5 分钟
- **THEN** 系统先刷新 access_token 再调用业务接口

#### Scenario: 获取失败
- **WHEN** gettoken 返回的 errcode 不为 0（例如 corpsecret 错误）
- **THEN** 节点执行失败，错误信息包含企业微信返回的 errcode 与 errmsg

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

### Requirement: access_token 失效自动重试
当业务接口返回 errcode 40014（access_token 不合法）或 42001（access_token 已过期）时，系统 SHALL 强制刷新 access_token 并对同一请求重试一次；重试仍失败时 MUST 按普通接口错误处理，不得无限重试。

#### Scenario: token 被提前作废
- **WHEN** 缓存的 access_token 未到期，但业务接口返回 errcode 42001
- **THEN** 系统刷新 access_token 后重试该请求，重试成功时节点正常输出结果

#### Scenario: 重试仍失败
- **WHEN** 刷新后的重试请求仍返回 errcode 40014
- **THEN** 节点按接口错误报错，且对该请求总共只发起两次业务调用

### Requirement: 凭证测试
系统 SHALL 为 `WeCom API` 凭证提供测试功能：先用 corpid 与 corpsecret 换取 access_token，换取失败时 MUST 展示企业微信返回的 errcode 与 errmsg；再以该 token 调用一个受可信 IP 约束的只读接口，返回 60020 时 MUST 提示配置可信 IP。测试功能 MUST 在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 测试通过
- **WHEN** 用户填写正确的 corpid 与 corpsecret 并点击测试
- **THEN** 界面提示凭证可用

#### Scenario: Secret 错误
- **WHEN** 用户填写的 corpsecret 错误，gettoken 返回 errcode 40001
- **THEN** 界面提示测试失败，并展示 errcode 40001 及企业微信返回的 errmsg

#### Scenario: 未配置可信 IP
- **WHEN** 企业微信因 n8n 服务器 IP 不在可信 IP 列表而对测试接口返回 errcode 60020
- **THEN** 界面提示测试失败，说明 errcode 60020 并提示在企业微信后台配置可信 IP

#### Scenario: 本地开发方式加载
- **WHEN** 节点以 n8n-node dev 等本地开发方式加载，用户对正确的凭证点击测试
- **THEN** 界面提示凭证可用，而不是提示找不到测试函数

### Requirement: 消息推送凭证
系统 SHALL 提供 `WeCom Message Push API` 凭证，仅包含以密文形式录入的消息推送 key；字段说明 MUST 写明获取入口（内部群聊 → 右上角 ··· → 消息推送 → 点击对应消息推送 → Webhook 地址）与 36 位格式，并注明不是智能机器人的 BotID 或 Secret。用户填入完整 Webhook 地址或带首尾空白的 key 时，系统 MUST 自动提取 `key=` 之后的部分并去掉空白。使用该凭证的请求 MUST 只以 key 鉴权，不得调用 gettoken，也不得要求 corpid 或 corpsecret。

#### Scenario: 录入消息推送 key
- **WHEN** 用户新建 `WeCom Message Push API` 凭证
- **THEN** 表单只有「消息推送Key(key)」一个字段，以密码框显示，说明中包含获取入口与 36 位格式

#### Scenario: 粘贴完整 Webhook 地址
- **WHEN** 用户在 key 字段中填入 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`
- **THEN** 请求中的 key 参数为 `693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`

#### Scenario: key 不落入工作流
- **WHEN** 用户导出包含消息推送操作的工作流 JSON
- **THEN** 导出内容中不包含 key 明文

### Requirement: 消息推送凭证测试
系统 SHALL 为 `WeCom Message Push API` 凭证提供测试功能：以内容为空的文本消息调用消息推送发送接口，企业微信因内容为空拒绝（errcode 44004）时视为凭证可用；返回 errcode 93000 时 MUST 判为失败并说明 key 无效的常见原因。测试 MUST 不向群聊发出任何消息，并且在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 测试通过
- **WHEN** 用户填写正确的 key 并点击测试
- **THEN** 界面提示凭证可用，群聊中没有出现新消息

#### Scenario: key 无效
- **WHEN** 用户填写了智能机器人的 Secret 等无效值并点击测试，接口返回 errcode 93000
- **THEN** 界面提示测试失败，说明 errcode 93000 并提示应填写消息推送 Webhook 地址中 `key=` 之后的 36 位字符

### Requirement: 按资源选择凭证
WeCom 节点 SHALL 根据所选资源要求对应凭证：「消息推送（原群机器人）」只要求 `WeCom Message Push API` 凭证，其余资源只要求 `WeCom API` 凭证；「被动回复」资源两者都不要求。

#### Scenario: 选择消息推送资源
- **WHEN** 用户在 WeCom 节点中选择「消息推送（原群机器人）」
- **THEN** 节点只显示并要求 `WeCom Message Push API` 凭证

#### Scenario: 选择应用消息资源
- **WHEN** 用户选择「应用消息」
- **THEN** 节点只显示并要求 `WeCom API` 凭证

### Requirement: 跨节点凭证隔离
在同一 n8n 进程内，公众号节点与企业微信节点以任意顺序或并发执行时，每次请求 SHALL 只使用本节点的凭证类型、凭证实例与接口基础地址。两类节点共用执行逻辑时，一方的 access_token 缓存、errcode 提示与报错文案 MUST 不出现在另一方的请求或报错中。公众号节点 v1 的执行行为 MUST 保持不变。

#### Scenario: 先公众号后企业微信
- **WHEN** 进程启动后先执行一次公众号节点，再执行企业微信节点
- **THEN** 企业微信节点的请求发往 `https://qyapi.weixin.qq.com` 并使用企业微信凭证，执行成功

#### Scenario: 两个企业微信凭证并发
- **WHEN** 两个工作流分别使用不同企业的 `WeCom API` 凭证并发执行
- **THEN** 每个请求携带的都是各自凭证换取的 access_token

#### Scenario: 公众号 v2 与企业微信并发
- **WHEN** 公众号 v2 节点与企业微信节点并发执行，两者的接口都返回 errcode 不为 0 的响应
- **THEN** 公众号节点的请求发往 `https://api.weixin.qq.com`，报错为公众号的文案与提示；企业微信节点的报错为企业微信的文案与提示，两边互不串用

### Requirement: 逐项执行
WeCom 节点的接口类操作 SHALL 对每个输入 item 分别解析参数并发起请求，按输入顺序输出结果，并让每个输出 item 关联到对应的输入 item。

#### Scenario: 多个输入
- **WHEN** 上游传入 3 个 item，节点执行「发送应用消息」
- **THEN** 节点发起 3 次请求并输出 3 个 item，顺序与输入一致

### Requirement: 接口错误判定
企业微信接口响应中 errcode 存在且不为 0 时，系统 SHALL 视为该 item 执行失败，错误信息 MUST 包含 errcode 与 errmsg；节点开启「出错时继续」时 MUST 为该 item 输出错误信息并继续处理后续 item。

#### Scenario: 默认报错
- **WHEN** 某个 item 的请求返回 errcode 40003
- **THEN** 节点执行失败，错误信息包含 40003 与企业微信返回的 errmsg

#### Scenario: 出错时继续
- **WHEN** 节点开启「出错时继续」，3 个 item 中第 2 个返回 errcode 不为 0
- **THEN** 节点输出 3 个 item，第 2 个为错误信息，第 1、3 个为正常结果

### Requirement: 参数值为 null
WeCom 节点的接口类操作解析参数时 SHALL 接受值为 null 的参数，MUST NOT 因此报错。值为 null 的参数 MUST 原样交给请求，不按空的可选字段剔除，接口因此返回 errcode 时按「接口错误判定」处理。

#### Scenario: 可选参数为 null
- **WHEN** 「获取客户详情」的「分页游标(cursor)」由表达式填写，求值结果为 null，「客户ID(external_userid)」正常
- **THEN** 节点照常发出请求并输出接口返回的结果，不报 `Cannot convert undefined or null to object`

#### Scenario: 必填参数为 null
- **WHEN** 「撤回应用消息」的「消息ID(msgid)」引用了输入 item 中值为 null 的字段，求值结果为 null
- **THEN** 节点照常发出请求；接口返回 errcode 不为 0 时，节点按接口错误报错，错误信息包含 errcode 与 errmsg

### Requirement: 节点与凭证的英文名称
系统 SHALL 以 WeCom 作为企业微信节点与凭证的英文名称：节点显示名与默认节点名为 `WeCom`、`WeCom Trigger`，凭证显示名为 `WeCom API`、`WeCom Message Push API`；工作流中保存的节点类型名为 `weCom`、`weComTrigger`，凭证类型名为 `weComApi`、`weComMessagePushApi`。系统 MUST NOT 再以 `wechatWork`、`wechatWorkTrigger`、`wechatWorkApi`、`wechatWorkMessagePushApi` 提供节点或凭证。

#### Scenario: 新建节点
- **WHEN** 用户把企业微信的主节点与 Trigger 拖入画布并导出工作流
- **THEN** 两个节点的默认名称为 `WeCom` 与 `WeCom Trigger`，导出的节点类型为 `n8n-nodes-wechat.weCom` 与 `n8n-nodes-wechat.weComTrigger`

#### Scenario: 新建凭证
- **WHEN** 用户在新建凭证的列表中输入「WeCom」
- **THEN** 列表中出现 `WeCom API` 与 `WeCom Message Push API`，不出现以 Wechat Work 开头的凭证

#### Scenario: 节点引用凭证
- **WHEN** 用户为 WeCom 节点的「应用消息」与「消息推送（原群机器人）」分别选好凭证并导出工作流
- **THEN** 导出内容中凭证类型分别为 `weComApi` 与 `weComMessagePushApi`

#### Scenario: 旧类型名不再可用
- **WHEN** 用户导入一个节点类型为 `n8n-nodes-wechat.wechatWork` 的工作流
- **THEN** n8n 把该节点标记为无法识别的节点类型，用户需要改用 WeCom 节点重新配置
