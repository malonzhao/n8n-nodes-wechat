# wecom/credentials Specification

## Purpose

定义企业微信节点使用的两类凭证、access_token 的获取缓存与失效重试、与公众号节点之间的凭证隔离，以及企业微信节点调用接口时统一的逐项执行与报错约定。

## Requirements

### Requirement: 应用凭证字段
系统 SHALL 提供 `Wechat WeCom API` 凭证，包含必填的企业 ID（corpid）、必填且以密文形式录入的应用 Secret（corpsecret），以及可选的应用 AgentId；凭证说明文字 MUST 准确描述企业微信概念，不得沿用公众号的描述。凭证另有代理配置，见「代理配置字段」。

#### Scenario: 录入应用凭证
- **WHEN** 用户新建 `Wechat WeCom API` 凭证
- **THEN** 表单展示 corpid、corpsecret、AgentId 三个字段与默认关闭的 `启用代理` 开关，其中 corpsecret 以密码框显示，AgentId 可留空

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
系统 SHALL 为 `Wechat WeCom API` 凭证提供测试功能：先用 corpid 与 corpsecret 换取 access_token，换取失败时 MUST 展示企业微信返回的 errcode 与 errmsg；再以该 token 调用一个受可信 IP 约束的只读接口，返回 60020 时 MUST 提示配置可信 IP，并说明应登记的出口 IP：未启用代理时是 n8n 服务器的出口 IP，启用代理时是代理服务器的出口 IP。业务接口返回 60020 时 MUST 给出同样的提示。测试功能 MUST 在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 测试通过
- **WHEN** 用户填写正确的 corpid 与 corpsecret 并点击测试
- **THEN** 界面提示凭证可用

#### Scenario: Secret 错误
- **WHEN** 用户填写的 corpsecret 错误，gettoken 返回 errcode 40001
- **THEN** 界面提示测试失败，并展示 errcode 40001 及企业微信返回的 errmsg

#### Scenario: 未配置可信 IP
- **WHEN** 企业微信因请求来源 IP 不在可信 IP 列表而对测试接口返回 errcode 60020
- **THEN** 界面提示测试失败，说明 errcode 60020，并提示在企业微信后台配置可信 IP：未启用代理时登记 n8n 服务器的出口 IP，启用代理时登记代理服务器的出口 IP

#### Scenario: 启用代理后代理的出口 IP 未登记
- **WHEN** 凭证已启用代理，可信 IP 列表中只有 n8n 服务器的出口 IP，用户点击测试，接口返回 errcode 60020
- **THEN** 界面提示测试失败，提示内容指出启用代理时应登记代理服务器的出口 IP

#### Scenario: 本地开发方式加载
- **WHEN** 节点以 n8n-node dev 等本地开发方式加载，用户对正确的凭证点击测试
- **THEN** 界面提示凭证可用，而不是提示找不到测试函数

### Requirement: 代理配置字段
`Wechat WeCom API` 凭证 SHALL 提供 `启用代理` 开关，默认关闭。开关打开时表单 MUST 显示必填的 `代理地址`、可选的 `代理用户名` 与以密文形式录入的可选 `代理密码`；开关关闭时这三个字段 MUST 隐藏。开关的说明 MUST 写明：关闭开关并保存后，已填写的代理信息不会保留。保存时还没有代理字段的 `Wechat WeCom API` 凭证 MUST 无需重新填写即可继续使用，并按未启用代理处理；改名前的 `WeCom API` 凭证不在此列，见「节点与凭证的英文名称」。

#### Scenario: 默认关闭
- **WHEN** 用户新建 `Wechat WeCom API` 凭证
- **THEN** `启用代理` 开关处于关闭状态，表单中不显示 `代理地址`、`代理用户名`、`代理密码`

#### Scenario: 打开开关
- **WHEN** 用户打开 `启用代理` 开关
- **THEN** 表单显示 `代理地址`、`代理用户名`、`代理密码` 三个字段，其中 `代理密码` 以密码框显示

#### Scenario: 未填写代理地址
- **WHEN** 用户打开 `启用代理` 开关，未填写 `代理地址` 就保存凭证
- **THEN** 表单阻止保存并提示该字段必填

#### Scenario: 关闭开关后保存
- **WHEN** 用户在已填写代理信息的凭证中关闭 `启用代理` 开关并保存，之后再次打开开关
- **THEN** `代理地址`、`代理用户名`、`代理密码` 为空，需要重新填写；这一点在开关的说明中已写明

#### Scenario: 沿用已有凭证
- **WHEN** 用户使用一个保存时还没有代理字段的 `Wechat WeCom API` 凭证
- **THEN** 节点正常调用接口，请求不经代理，不要求重新填写任何字段

### Requirement: 请求经代理发出
`启用代理` 开关打开时，使用该凭证的请求 SHALL 全部经 `代理地址` 指定的代理发出，包括换取 access_token、业务接口、素材上传与下载、凭证测试；填写了 `代理用户名` 时 MUST 以该用户名与 `代理密码` 向代理认证。对 HTTPS 接口的请求 MUST 以隧道方式经过代理，使代理读不到请求与响应的内容。开关关闭时 MUST NOT 使用凭证中的代理配置，请求按 n8n 实例自身的网络设置发出。

#### Scenario: 换取 access_token 经代理
- **WHEN** 凭证已启用代理且尚无 access_token，节点执行任一需要 access_token 的操作
- **THEN** gettoken 与随后的业务接口请求都经代理发出，代理上只能看到目标主机 `qyapi.weixin.qq.com` 与端口，看不到 corpsecret 与 access_token

#### Scenario: 素材上传与下载经代理
- **WHEN** 凭证已启用代理，节点执行「上传临时素材」或「获取临时素材」
- **THEN** 上传与下载文件的请求经代理发出，节点输出与未启用代理时一致

#### Scenario: 代理需要认证
- **WHEN** 凭证填写了 `代理用户名` 与 `代理密码`，代理要求认证
- **THEN** 请求携带该用户名与密码通过代理认证，接口调用成功

#### Scenario: 凭证测试经代理
- **WHEN** 用户在已启用代理的凭证上点击测试
- **THEN** 测试中的换取 access_token 与只读接口请求都经代理发出

#### Scenario: 关闭开关
- **WHEN** 凭证的 `启用代理` 开关关闭，节点执行任一操作
- **THEN** 请求不经凭证中曾填写的代理发出

#### Scenario: 实例另设了环境变量代理
- **WHEN** n8n 实例通过环境变量设置了代理，凭证的 `启用代理` 开关打开
- **THEN** 使用该凭证的请求经凭证中填写的代理发出，而不是环境变量指定的代理

#### Scenario: 消息推送不受影响
- **WHEN** Wechat WeCom 节点使用 `Wechat WeCom Message Push API` 凭证执行「消息推送（原群机器人）」的操作
- **THEN** 该凭证没有代理配置，请求不经任何 `Wechat WeCom API` 凭证中填写的代理

### Requirement: 代理地址校验
`启用代理` 开关打开时，系统 SHALL 在发出请求前校验 `代理地址`：只接受以 `http://` 或 `https://` 开头、由协议、主机与可选端口组成的地址；首尾空白与末尾单独的 `/` MUST 忽略；省略端口时按协议的默认端口（80 或 443）处理。地址为空、协议不受支持、包含用户名或密码、包含路径、查询参数或片段时，系统 MUST 报错且不发出任何请求，错误信息 MUST 使用与界面一致的字段显示名并说明改法。节点执行与凭证测试 MUST 给出同样的错误信息。

#### Scenario: 合法地址
- **WHEN** `代理地址` 填写为 `http://203.0.113.10:3128`
- **THEN** 请求经主机 `203.0.113.10`、端口 `3128` 的 HTTP 代理发出

#### Scenario: 省略端口
- **WHEN** `代理地址` 填写为 `https://proxy.example.com`
- **THEN** 请求经主机 `proxy.example.com`、端口 `443` 的 HTTPS 代理发出

#### Scenario: 不支持的协议
- **WHEN** `代理地址` 填写为 `socks5://203.0.113.10:1080`
- **THEN** 节点执行失败，错误信息说明 `代理地址` 只支持 `http://` 与 `https://` 开头的地址，且没有发出任何请求

#### Scenario: 地址中带用户名密码
- **WHEN** `代理地址` 填写为 `http://user:pass@203.0.113.10:3128`
- **THEN** 节点执行失败，错误信息提示把用户名与密码改填到 `代理用户名` 与 `代理密码`，且没有发出任何请求

#### Scenario: 地址中带路径
- **WHEN** `代理地址` 填写为 `https://relay.example.com/wecom`
- **THEN** 节点执行失败，错误信息说明 `代理地址` 只能包含协议、主机与端口，且没有发出任何请求

#### Scenario: 表达式求值为空
- **WHEN** `代理地址` 由表达式填写，求值结果为空字符串
- **THEN** 节点执行失败，错误信息说明启用代理后 `代理地址` 必填，且没有发出任何请求

#### Scenario: 凭证测试给出同样的错误
- **WHEN** 用户把 `代理地址` 填写为 `socks5://203.0.113.10:1080` 并点击测试
- **THEN** 界面提示测试失败，展示的内容与节点执行失败时的错误信息一致

### Requirement: 代理请求失败
`启用代理` 开关打开时，请求因网络错误或 HTTP 状态码错误而没有得到接口的响应（例如无法连接代理、代理拒绝认证），系统 SHALL 判该请求失败，MUST NOT 改为不经代理直接请求。换取 access_token 这一步失败时，错误信息 MUST 以「获取 access_token 失败」开头，说明失败原因并附带核对代理配置的提示：无法连接代理等常见网络错误写明代理地址与中文原因（如连接被拒绝、连接超时、无法解析主机名、网络不可达），不出现英文错误码原文，代理主机名本身含会被 n8n 改写的错误码字样时省略代理地址；其他错误（如代理返回 407）保留原始错误信息，其中含上述字样的代理主机名以 `<代理主机>` 代替，替换后仍含会被 n8n 改写的错误码字样时统称网络错误；凭证测试 MUST 给出同样的内容；业务请求失败时，错误说明 MUST 附带同样的提示。开关关闭时，以及接口返回了 errcode 时，MUST NOT 出现该提示。

#### Scenario: 换取 access_token 时无法连接代理
- **WHEN** 凭证已启用代理，代理服务器不可达，节点执行时需要换取 access_token
- **THEN** 节点执行失败，错误信息以「获取 access_token 失败」开头，写明代理地址与无法连接的原因（如连接被拒绝），并提示确认代理服务器可以访问、`代理地址` 填写正确

#### Scenario: 代理拒绝认证
- **WHEN** 凭证已启用代理，`代理密码` 填写错误，代理返回 407
- **THEN** 请求失败，报错中提示核对 `代理用户名` 与 `代理密码`

#### Scenario: 业务请求时无法连接代理
- **WHEN** 凭证已启用代理且缓存的 access_token 有效，执行业务操作时代理服务器不可达
- **THEN** 节点执行失败，错误说明附带核对代理配置的提示；节点开启「出错时继续」时，该 item 输出的错误信息带有同样的说明

#### Scenario: 不回退为直连
- **WHEN** 凭证已启用代理，代理服务器不可达，而 n8n 服务器本身可以直接访问企业微信接口
- **THEN** 请求失败，没有任何请求不经代理到达企业微信

#### Scenario: 凭证测试给出同样的提示
- **WHEN** 用户在代理服务器不可达时点击测试
- **THEN** 界面提示测试失败，展示的内容与节点执行时换取 access_token 失败的错误信息一致

#### Scenario: 未启用代理时的网络错误
- **WHEN** 凭证的 `启用代理` 开关关闭，请求因网络错误失败
- **THEN** 报错中不出现核对代理配置的提示

#### Scenario: 接口返回 errcode
- **WHEN** 凭证已启用代理，业务接口经代理返回 errcode 40003
- **THEN** 节点按接口错误报错，报错中不出现核对代理配置的提示

### Requirement: 消息推送凭证
系统 SHALL 提供 `Wechat WeCom Message Push API` 凭证，仅包含以密文形式录入的消息推送 key；字段说明 MUST 写明获取入口（内部群聊 → 右上角 ··· → 消息推送 → 点击对应消息推送 → Webhook 地址）与 36 位格式，并注明不是智能机器人的 BotID 或 Secret。用户填入完整 Webhook 地址或带首尾空白的 key 时，系统 MUST 自动提取 `key=` 之后的部分并去掉空白。使用该凭证的请求 MUST 只以 key 鉴权，不得调用 gettoken，也不得要求 corpid 或 corpsecret。

#### Scenario: 录入消息推送 key
- **WHEN** 用户新建 `Wechat WeCom Message Push API` 凭证
- **THEN** 表单只有「消息推送Key(key)」一个字段，以密码框显示，说明中包含获取入口与 36 位格式

#### Scenario: 粘贴完整 Webhook 地址
- **WHEN** 用户在 key 字段中填入 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`
- **THEN** 请求中的 key 参数为 `693a91f6-7xxx-4bc4-97a0-0ec2sifa5aaa`

#### Scenario: key 不落入工作流
- **WHEN** 用户导出包含消息推送操作的工作流 JSON
- **THEN** 导出内容中不包含 key 明文

### Requirement: 消息推送凭证测试
系统 SHALL 为 `Wechat WeCom Message Push API` 凭证提供测试功能：以内容为空的文本消息调用消息推送发送接口，企业微信因内容为空拒绝（errcode 44004）时视为凭证可用；返回 errcode 93000 时 MUST 判为失败并说明 key 无效的常见原因。测试 MUST 不向群聊发出任何消息，并且在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 测试通过
- **WHEN** 用户填写正确的 key 并点击测试
- **THEN** 界面提示凭证可用，群聊中没有出现新消息

#### Scenario: key 无效
- **WHEN** 用户填写了智能机器人的 Secret 等无效值并点击测试，接口返回 errcode 93000
- **THEN** 界面提示测试失败，说明 errcode 93000 并提示应填写消息推送 Webhook 地址中 `key=` 之后的 36 位字符

### Requirement: 按资源选择凭证
Wechat WeCom 节点 SHALL 根据所选资源要求对应凭证：「消息推送（原群机器人）」只要求 `Wechat WeCom Message Push API` 凭证，其余资源只要求 `Wechat WeCom API` 凭证；「被动回复」资源两者都不要求。

#### Scenario: 选择消息推送资源
- **WHEN** 用户在 Wechat WeCom 节点中选择「消息推送（原群机器人）」
- **THEN** 节点只显示并要求 `Wechat WeCom Message Push API` 凭证

#### Scenario: 选择应用消息资源
- **WHEN** 用户选择「应用消息」
- **THEN** 节点只显示并要求 `Wechat WeCom API` 凭证

### Requirement: 跨节点凭证隔离
在同一 n8n 进程内，公众号节点与企业微信节点以任意顺序或并发执行时，每次请求 SHALL 只使用本节点的凭证类型、凭证实例与接口基础地址。两类节点共用执行逻辑时，一方的 access_token 缓存、errcode 提示与报错文案 MUST 不出现在另一方的请求或报错中。公众号节点 v1 的执行行为 MUST 保持不变。

#### Scenario: 先公众号后企业微信
- **WHEN** 进程启动后先执行一次公众号节点，再执行企业微信节点
- **THEN** 企业微信节点的请求发往 `https://qyapi.weixin.qq.com` 并使用企业微信凭证，执行成功

#### Scenario: 两个企业微信凭证并发
- **WHEN** 两个工作流分别使用不同企业的 `Wechat WeCom API` 凭证并发执行
- **THEN** 每个请求携带的都是各自凭证换取的 access_token

#### Scenario: 公众号 v2 与企业微信并发
- **WHEN** 公众号 v2 节点与企业微信节点并发执行，两者的接口都返回 errcode 不为 0 的响应
- **THEN** 公众号节点的请求发往 `https://api.weixin.qq.com`，报错为公众号的文案与提示；企业微信节点的报错为企业微信的文案与提示，两边互不串用

### Requirement: 逐项执行
Wechat WeCom 节点的接口类操作 SHALL 对每个输入 item 分别解析参数并发起请求，按输入顺序输出结果，并让每个输出 item 关联到对应的输入 item。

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
Wechat WeCom 节点的接口类操作解析参数时 SHALL 接受值为 null 的参数，MUST NOT 因此报错。值为 null 的参数 MUST 原样交给请求，不按空的可选字段剔除，接口因此返回 errcode 时按「接口错误判定」处理。

#### Scenario: 可选参数为 null
- **WHEN** 「获取客户详情」的「分页游标(cursor)」由表达式填写，求值结果为 null，「客户ID(external_userid)」正常
- **THEN** 节点照常发出请求并输出接口返回的结果，不报 `Cannot convert undefined or null to object`

#### Scenario: 必填参数为 null
- **WHEN** 「撤回应用消息」的「消息ID(msgid)」引用了输入 item 中值为 null 的字段，求值结果为 null
- **THEN** 节点照常发出请求；接口返回 errcode 不为 0 时，节点按接口错误报错，错误信息包含 errcode 与 errmsg

### Requirement: 节点与凭证的英文名称
系统 SHALL 以 Wechat WeCom 作为企业微信节点与凭证英文名称的开头：节点显示名与默认节点名为 `Wechat WeCom`、`Wechat WeCom Trigger`，凭证显示名为 `Wechat WeCom API`、`Wechat WeCom Message Push API`；工作流中保存的节点类型名为 `wechatWeCom`、`wechatWeComTrigger`，凭证类型名为 `wechatWeComApi`、`wechatWeComMessagePushApi`。系统 MUST NOT 再以 `weCom`、`weComTrigger`、`weComApi`、`weComMessagePushApi` 或 `wechatWork`、`wechatWorkTrigger`、`wechatWorkApi`、`wechatWorkMessagePushApi` 提供节点或凭证，也不提供隐藏的兼容节点。

#### Scenario: 新建节点
- **WHEN** 用户把企业微信的主节点与 Trigger 拖入画布并导出工作流
- **THEN** 两个节点的默认名称为 `Wechat WeCom` 与 `Wechat WeCom Trigger`，导出的节点类型为 `n8n-nodes-wechat.wechatWeCom` 与 `n8n-nodes-wechat.wechatWeComTrigger`

#### Scenario: 新建凭证
- **WHEN** 用户在新建凭证的列表中输入「WeCom」
- **THEN** 列表中只出现 `Wechat WeCom API` 与 `Wechat WeCom Message Push API`，不出现不带 Wechat 前缀的 `WeCom API`、`WeCom Message Push API`，也不出现以 Wechat Work 开头的凭证

#### Scenario: 节点引用凭证
- **WHEN** 用户为 Wechat WeCom 节点的「应用消息」与「消息推送（原群机器人）」分别选好凭证并导出工作流
- **THEN** 导出内容中凭证类型分别为 `wechatWeComApi` 与 `wechatWeComMessagePushApi`

#### Scenario: 旧类型名不再可用
- **WHEN** 用户升级到本版本后打开一个含节点类型 `n8n-nodes-wechat.weCom` 或 `n8n-nodes-wechat.weComTrigger` 的已有工作流
- **THEN** n8n 把该节点标记为无法识别的节点类型，用户需要改用 Wechat WeCom 或 Wechat WeCom Trigger 节点重新配置

#### Scenario: 旧凭证不再可用
- **WHEN** 用户升级到本版本后，为 Wechat WeCom 节点选择凭证
- **THEN** 此前保存的 `WeCom API`、`WeCom Message Push API` 凭证不出现在可选列表中，用户需要新建 `Wechat WeCom API` 或 `Wechat WeCom Message Push API` 凭证
