# official-account/credentials Specification

## Purpose

定义微信公众号节点的几项约定：
- 使用的凭证及其测试；
- access_token 的获取、缓存与失效重放；
- 节点 v1 与 v2 的版本划分；
- v2 统一的逐项执行与报错方式。

## Requirements

### Requirement: 公众号凭证字段
系统 SHALL 提供 `Wechat OfficialAccount API` 凭证，包含两个必填字段：`开发者ID(appid)`，以及以密文形式录入的 `开发者密码(secret)`，括号中为获取 access_token 接口的字段名。已保存的凭证 MUST 无需重新填写即可在 v1 与 v2 节点中继续使用。

#### Scenario: 录入凭证
- **WHEN** 用户新建 `Wechat OfficialAccount API` 凭证
- **THEN** 表单展示 `开发者ID(appid)` 与 `开发者密码(secret)` 两个必填字段，开发者密码以密码框显示

#### Scenario: 沿用已有凭证
- **WHEN** 用户在升级后的包中打开此前保存的公众号凭证，并在节点中使用
- **THEN** 节点正常调用接口，不要求重新填写任何字段

### Requirement: access_token 获取与缓存
系统 SHALL 以 AppID 与 AppSecret 调用稳定版 access_token 接口获取 token，并缓存 token 及其过期时间。缓存剩余有效期不少于 5 分钟时 MUST 直接复用。系统 MUST NOT 使用强制刷新模式，以免作废其他系统持有的稳定版 token，并消耗每天有限的强制刷新额度。

#### Scenario: 首次调用
- **WHEN** 凭证中还没有 access_token，节点执行任一需要 access_token 的操作
- **THEN** 系统先获取并缓存 access_token 与过期时间，再以该 token 调用业务接口

#### Scenario: 缓存有效
- **WHEN** 缓存的 access_token 距过期还有 1 小时，节点再次执行
- **THEN** 系统直接使用缓存的 access_token，不再获取 token

#### Scenario: 临近过期
- **WHEN** 缓存的 access_token 距过期不足 5 分钟
- **THEN** 系统先重新获取 access_token，再调用业务接口

#### Scenario: 其他系统获取普通版 token
- **WHEN** 同一 AppID 的另一个系统调用普通版接口 `/cgi-bin/token` 获取了新 token
- **THEN** n8n 缓存的 access_token 仍然可用，节点执行成功

### Requirement: access_token 获取失败
获取 access_token 时接口返回的 errcode 不为 0，节点 SHALL 执行失败，错误信息 MUST 包含公众号返回的 errcode 与 errmsg。下列 errcode 的错误信息 MUST 附带排查提示；凭证测试在获取 access_token 这一步失败时 MUST 给出同样的提示：

| errcode | 提示要点 |
|---|---|
| 40013 | 核对凭证的 `开发者ID(appid)` |
| 40125 | 核对凭证的 `开发者密码(secret)` |
| 40164 | 把出口 IP 加入 IP 白名单：未启用代理时是 n8n 服务器的出口 IP，启用代理时是代理服务器的出口 IP |

没有列出的 errcode 只展示 errcode 与 errmsg。这些提示 MUST 只用于获取 access_token 这一步，业务接口返回相同 errcode 时不得套用。

#### Scenario: AppSecret 错误
- **WHEN** 凭证中的 AppSecret 错误，获取 access_token 时返回的 errcode 不为 0
- **THEN** 节点执行失败，错误信息包含该 errcode 与公众号返回的 errmsg

#### Scenario: AppSecret 错误时的提示
- **WHEN** 获取 access_token 时返回 `{"errcode":40125,"errmsg":"invalid appsecret"}`
- **THEN** 错误信息在 errcode 与 errmsg 之外，提示核对凭证的 `开发者密码(secret)`

#### Scenario: AppID 错误时的提示
- **WHEN** 获取 access_token 时返回 errcode 40013
- **THEN** 错误信息在 errcode 与 errmsg 之外，提示核对凭证的 `开发者ID(appid)`

#### Scenario: 出口 IP 不在白名单时的提示
- **WHEN** 获取 access_token 时返回 errcode 40164
- **THEN** 错误信息在 errcode 与 errmsg 之外，提示把出口 IP 加入 IP 白名单，并说明未启用代理时登记 n8n 服务器的出口 IP，启用代理时登记代理服务器的出口 IP

#### Scenario: 凭证测试给出同样的提示
- **WHEN** 用户填写错误的 AppSecret 并点击测试，获取 access_token 时返回 errcode 40125
- **THEN** 界面提示测试失败，展示的内容与节点执行失败时的错误信息一致，包含 errcode、errmsg 与核对 `开发者密码(secret)` 的提示

#### Scenario: 没有登记提示的 errcode
- **WHEN** 获取 access_token 时返回一个没有登记提示的 errcode
- **THEN** 错误信息只包含该 errcode 与 errmsg

#### Scenario: 业务接口返回相同的 errcode
- **WHEN** access_token 获取成功，业务接口返回 errcode 40013
- **THEN** 节点按接口错误报错，错误信息不出现核对凭证 `开发者ID(appid)` 的提示

### Requirement: access_token 失效自动重放
v2 节点调用业务接口时，如果返回 errcode 40001、40014 或 42001，系统 SHALL 重新获取 access_token，并对同一请求重放一次。重放仍失败时 MUST 按普通接口错误处理，不得无限重试。

#### Scenario: token 被其他系统作废
- **WHEN** 缓存的 access_token 未到期，但业务接口返回 errcode 40001
- **THEN** 系统重新获取 access_token 后重放该请求，重放成功时节点正常输出结果

#### Scenario: 重放仍失败
- **WHEN** 重放后的请求仍然返回 errcode 40014
- **THEN** 节点按接口错误报错，该请求总共只发起两次业务调用

### Requirement: 凭证测试
系统 SHALL 为 `Wechat OfficialAccount API` 凭证提供测试，分两步：
- 先获取 access_token，失败时 MUST 展示公众号返回的 errcode 与 errmsg；
- 再以该 token 调用一个受 IP 白名单约束的只读接口，返回 40164 时 MUST 判为失败，并提示把出口 IP 加入白名单：未启用代理时是 n8n 服务器的出口 IP，启用代理时是代理服务器的出口 IP。

测试 MUST 在以 npm 包安装和以本地开发方式加载节点时都可用。

#### Scenario: 测试通过
- **WHEN** 用户填写正确的 AppID 与 AppSecret，请求的出口 IP 已在白名单中，点击测试
- **THEN** 界面提示凭证可用

#### Scenario: AppSecret 错误
- **WHEN** 用户填写的 AppSecret 错误并点击测试
- **THEN** 界面提示测试失败，展示公众号返回的 errcode 与 errmsg

#### Scenario: IP 不在白名单
- **WHEN** 测试接口因请求来源 IP 不在白名单而返回 errcode 40164
- **THEN** 界面提示测试失败，说明 errcode 40164，并提示在公众号后台把出口 IP 加入 IP 白名单：未启用代理时登记 n8n 服务器的出口 IP，启用代理时登记代理服务器的出口 IP

#### Scenario: 启用代理后代理的出口 IP 未登记
- **WHEN** 凭证已启用代理，白名单中只有 n8n 服务器的出口 IP，用户点击测试，接口返回 errcode 40164
- **THEN** 界面提示测试失败，提示内容指出启用代理时应登记代理服务器的出口 IP

### Requirement: 代理配置字段
`Wechat OfficialAccount API` 凭证 SHALL 提供 `启用代理` 开关，默认关闭。开关打开时表单 MUST 显示必填的 `代理地址`、可选的 `代理用户名` 与以密文形式录入的可选 `代理密码`；开关关闭时这三个字段 MUST 隐藏。开关的说明 MUST 写明：关闭开关并保存后，已填写的代理信息不会保留。此前保存的凭证 MUST 无需重新填写即可在 v1 与 v2 节点中继续使用，并按未启用代理处理。

#### Scenario: 默认关闭
- **WHEN** 用户新建 `Wechat OfficialAccount API` 凭证
- **THEN** 表单展示 `开发者ID(appid)`、`开发者密码(secret)` 与处于关闭状态的 `启用代理` 开关，不显示 `代理地址`、`代理用户名`、`代理密码`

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
- **WHEN** 用户在升级后的包中使用此前保存的公众号凭证
- **THEN** 节点正常调用接口，请求不经代理，不要求重新填写任何字段

### Requirement: 请求经代理发出
`启用代理` 开关打开时，使用该凭证的请求 SHALL 全部经 `代理地址` 指定的代理发出，包括获取 access_token、业务接口、素材上传与下载、凭证测试，v1 与 v2 节点都生效；填写了 `代理用户名` 时 MUST 以该用户名与 `代理密码` 向代理认证。对 HTTPS 接口的请求 MUST 以隧道方式经过代理，使代理读不到请求与响应的内容。开关关闭时 MUST NOT 使用凭证中的代理配置，请求按 n8n 实例自身的网络设置发出。

#### Scenario: 获取 access_token 经代理
- **WHEN** 凭证已启用代理且尚无 access_token，v2 节点执行任一需要 access_token 的操作
- **THEN** 获取 access_token 与随后的业务接口请求都经代理发出，代理上只能看到目标主机 `api.weixin.qq.com` 与端口，看不到 AppSecret 与 access_token

#### Scenario: 素材上传与下载经代理
- **WHEN** 凭证已启用代理，v2 节点执行「上传临时素材」或「获取临时素材」
- **THEN** 上传与下载文件的请求经代理发出，节点输出与未启用代理时一致

#### Scenario: v1 节点
- **WHEN** 已保存的 v1 节点使用启用了代理的凭证执行
- **THEN** 获取 access_token 与业务接口请求都经代理发出，v1 的输出结构与执行方式不变

#### Scenario: 代理需要认证
- **WHEN** 凭证填写了 `代理用户名` 与 `代理密码`，代理要求认证
- **THEN** 请求携带该用户名与密码通过代理认证，接口调用成功

#### Scenario: 凭证测试经代理
- **WHEN** 用户在已启用代理的凭证上点击测试
- **THEN** 测试中的获取 access_token 与只读接口请求都经代理发出

#### Scenario: 关闭开关
- **WHEN** 凭证的 `启用代理` 开关关闭，节点执行任一操作
- **THEN** 请求不经凭证中曾填写的代理发出

#### Scenario: 实例另设了环境变量代理
- **WHEN** n8n 实例通过环境变量设置了代理，凭证的 `启用代理` 开关打开
- **THEN** 使用该凭证的请求经凭证中填写的代理发出，而不是环境变量指定的代理

### Requirement: 代理地址校验
`启用代理` 开关打开时，系统 SHALL 在发出请求前校验 `代理地址`：只接受以 `http://` 或 `https://` 开头、由协议、主机与可选端口组成的地址；首尾空白与末尾单独的 `/` MUST 忽略；省略端口时按协议的默认端口（80 或 443）处理。地址为空、协议不受支持、包含用户名或密码、包含路径、查询参数或片段时，系统 MUST 报错且不发出任何请求，错误信息 MUST 使用与界面一致的字段显示名并说明改法。节点执行（v1 与 v2）与凭证测试 MUST 给出同样的错误信息。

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
- **WHEN** `代理地址` 填写为 `https://relay.example.com/wechat`
- **THEN** 节点执行失败，错误信息说明 `代理地址` 只能包含协议、主机与端口，且没有发出任何请求

#### Scenario: 表达式求值为空
- **WHEN** `代理地址` 由表达式填写，求值结果为空字符串
- **THEN** 节点执行失败，错误信息说明启用代理后 `代理地址` 必填，且没有发出任何请求

#### Scenario: 凭证测试给出同样的错误
- **WHEN** 用户把 `代理地址` 填写为 `socks5://203.0.113.10:1080` 并点击测试
- **THEN** 界面提示测试失败，展示的内容与节点执行失败时的错误信息一致

### Requirement: 代理请求失败
`启用代理` 开关打开时，请求因网络错误或 HTTP 状态码错误而没有得到接口的响应（例如无法连接代理、代理拒绝认证），系统 SHALL 判该请求失败，MUST NOT 改为不经代理直接请求。获取 access_token 这一步失败时，错误信息 MUST 以「获取 access_token 失败」开头，说明失败原因并附带核对代理配置的提示：无法连接代理等常见网络错误写明代理地址与中文原因（如连接被拒绝、连接超时、无法解析主机名、网络不可达），不出现英文错误码原文，代理主机名本身含会被 n8n 改写的错误码字样时省略代理地址；其他错误（如代理返回 407）保留原始错误信息，其中含上述字样的代理主机名以 `<代理主机>` 代替，替换后仍含会被 n8n 改写的错误码字样时统称网络错误；v1、v2 节点与凭证测试 MUST 给出同样的内容；v2 节点的业务请求失败时，错误说明 MUST 附带同样的提示。开关关闭时，以及接口返回了 errcode 时，MUST NOT 出现该提示。v1 节点业务请求失败时的报错保持原样。

#### Scenario: 获取 access_token 时无法连接代理
- **WHEN** 凭证已启用代理，代理服务器不可达，节点执行时需要获取 access_token
- **THEN** 节点执行失败，错误信息以「获取 access_token 失败」开头，写明代理地址与无法连接的原因（如连接被拒绝），并提示确认代理服务器可以访问、`代理地址` 填写正确

#### Scenario: 代理拒绝认证
- **WHEN** 凭证已启用代理，`代理密码` 填写错误，代理返回 407
- **THEN** 请求失败，报错中提示核对 `代理用户名` 与 `代理密码`

#### Scenario: v2 业务请求时无法连接代理
- **WHEN** 凭证已启用代理且缓存的 access_token 有效，v2 节点执行业务操作时代理服务器不可达
- **THEN** 节点执行失败，错误说明附带核对代理配置的提示；节点开启「出错时继续」时，该 item 输出的错误信息带有同样的说明

#### Scenario: v1 业务请求时无法连接代理
- **WHEN** 凭证已启用代理且缓存的 access_token 有效，v1 节点执行时代理服务器不可达
- **THEN** 节点执行失败，报错方式与未启用代理时 v1 遇到网络错误一致

#### Scenario: 不回退为直连
- **WHEN** 凭证已启用代理，代理服务器不可达，而 n8n 服务器本身可以直接访问公众号接口
- **THEN** 请求失败，没有任何请求不经代理到达公众号接口

#### Scenario: 凭证测试给出同样的提示
- **WHEN** 用户在代理服务器不可达时点击测试
- **THEN** 界面提示测试失败，展示的内容与节点执行时获取 access_token 失败的错误信息一致

#### Scenario: 未启用代理时的网络错误
- **WHEN** 凭证的 `启用代理` 开关关闭，请求因网络错误失败
- **THEN** 报错中不出现核对代理配置的提示

#### Scenario: 接口返回 errcode
- **WHEN** 凭证已启用代理，v2 节点的业务接口经代理返回 errcode 40003
- **THEN** 节点按接口错误报错，报错中不出现核对代理配置的提示

### Requirement: 节点版本划分
Wechat OfficialAccount 节点 SHALL 同时提供 v1 与 v2，新添加到画布的节点使用 v2。已保存的 v1 节点 MUST 保持 v1，执行方式不变，具体是：
- 只按第 0 个输入 item 发起请求；
- 不按 errcode 判定失败；
- 输出结构与此前一致。

例外：经 OpenSpec 立项的共享层缺陷修复可以改变 v1 的请求与输出，只限按现有配置必然失败、参数不生效或结果必然为空的问题，并且 MUST 在公众号文档（`docs/official-account.md`）的「v1 的共享层缺陷修复」中逐项列出。

#### Scenario: 新建节点
- **WHEN** 用户把 Wechat OfficialAccount 节点拖入画布
- **THEN** 节点版本为 v2

#### Scenario: 打开旧工作流
- **WHEN** 用户打开升级前保存的工作流，其中 v1 节点收到 3 个输入 item
- **THEN** 节点仍为 v1，只发起一次请求

#### Scenario: v1 收到错误响应
- **WHEN** v1 节点请求的接口返回 `{"errcode":40003,"errmsg":"invalid openid"}`
- **THEN** 节点不报错，把该 JSON 作为输出，与升级前一致

#### Scenario: 经立项的共享层缺陷修复
- **WHEN** 立项修复了 v1 必然失败或参数不生效的共享层缺陷，例如「获取关注用户列表」的 next_openid 放错了位置、「回复音乐消息」把音乐信息写成了 `<Video>`
- **THEN** v1 的请求或输出按修复后的方式执行，公众号文档的「v1 的共享层缺陷修复」逐项列出这些例外，其余执行方式不变

#### Scenario: 查阅已有的修复
- **WHEN** 用户想知道升级社区包后 v1 节点有哪些请求或输出发生了变化
- **THEN** 公众号文档「v2 与 v1 的差异」下的「v1 的共享层缺陷修复」列出了全部经立项的修复，README 不再维护这份清单

### Requirement: 逐项执行
v2 节点的接口类操作 SHALL 对每个输入 item 分别解析参数并发起请求，按输入顺序输出结果，并让每个输出 item 关联到对应的输入 item。

#### Scenario: 多个输入
- **WHEN** 上游传入 3 个 item，v2 节点执行「获取用户基本信息」，用户 OpenID 来自表达式
- **THEN** 节点按各 item 的 OpenID 发起 3 次请求，输出 3 个 item，顺序与输入一致，每个输出都关联到对应的输入 item

### Requirement: 接口错误判定
v2 节点收到的接口响应中，errcode 存在且不为 0 时，系统 SHALL 视为该 item 执行失败，错误信息 MUST 包含 errcode 与 errmsg。节点开启「出错时继续」时，MUST 为该 item 输出包含错误信息的结果，再继续处理后续 item。

#### Scenario: 默认报错
- **WHEN** 某个 item 的请求返回 `{"errcode":40003,"errmsg":"invalid openid"}`
- **THEN** 节点执行失败，错误信息包含 40003 与 invalid openid

#### Scenario: 出错时继续
- **WHEN** v2 节点开启「出错时继续」，3 个 item 中第 2 个的请求返回的 errcode 不为 0
- **THEN** 节点输出 3 个 item：第 2 个是错误信息，第 1、3 个是正常结果

### Requirement: 常见错误提示
v2 节点因以下 errcode 失败时，错误说明 SHALL 附带对应的排查提示：

| errcode | 提示 |
|---|---|
| 40164 | 配置 IP 白名单 |
| 48001 | 账号未认证或未获得该接口权限 |
| 43004 | 接收者未关注公众号 |
| 45015 | 客服消息超过 48 小时回复时限 |
| 45009 | 接口调用超过频率限制 |

「素材管理」的上传类 errcode 另按 `official-account/material` 的「上传失败的排查提示」附带提示。其他 errcode 只展示 errcode 与 errmsg。

#### Scenario: 接口未授权
- **WHEN** 未认证的订阅号调用需要认证的接口，接口返回 errcode 48001
- **THEN** 错误信息包含 48001，错误说明提示账号未认证或未获得该接口权限

#### Scenario: 超过客服消息时限
- **WHEN** 发送客服消息时接口返回 errcode 45015
- **THEN** 错误说明提示只能在用户最近一次互动后的 48 小时内发送客服消息

#### Scenario: 未登记的 errcode
- **WHEN** 「通用接口 - 调用接口」调用的接口返回 errcode 40005
- **THEN** 错误信息包含 40005 与 errmsg，没有附带「素材管理」的上传排查提示

### Requirement: 空的可选字段不发送
v2 节点构造请求时 SHALL 剔除未填写的可选字段：空字符串、空数组、空对象。值为 0 或 false 的字段 MUST 照常发送。

#### Scenario: 未填写可选字段
- **WHEN** 用户在 v2 节点「发送模板消息」中只填写用户 OpenID、模板ID 与模板内容
- **THEN** 请求体中不包含 url、miniprogram 与 client_msg_id

#### Scenario: 数值为 0
- **WHEN** 用户把某个数值参数明确填写为 0
- **THEN** 请求中包含该字段，值为 0

### Requirement: 文件响应输出
v2 节点调用的接口返回文件时，SHALL 把文件输出为该 item 的二进制数据 `data`，文件名与 MIME 类型取自响应。接口返回 JSON 时 MUST 原样输出为 item 的 JSON。接口返回的内容既不是文件也不是 JSON 时，MUST 报错说明响应不是 JSON。

#### Scenario: 下载临时素材
- **WHEN** v2 节点执行「获取临时素材」，接口返回一张 jpg 图片
- **THEN** 输出 item 的二进制数据 `data` 中包含该图片，文件名与响应中的一致

#### Scenario: 中文文件名
- **WHEN** 接口返回的 Content-Disposition 中的文件名包含中文
- **THEN** 输出的文件名为正确的中文，没有乱码

### Requirement: 模板内容参数
v2 节点「发送模板消息」的「模板内容」SHALL 接受 JSON 文本，也接受表达式直接返回的对象。内容无法解析为 JSON，或解析结果不是对象时，节点 MUST 在本地报错，且不发起请求。

#### Scenario: 表达式返回对象
- **WHEN** 「模板内容」填写为返回对象的表达式，例如 `={{ { thing1: { value: $json.name } } }}`
- **THEN** 节点把该对象作为请求体中的 data 发送

#### Scenario: 内容不是合法 JSON
- **WHEN** 「模板内容」填写为 `{thing1:`
- **THEN** 节点报错，说明模板内容不是合法的 JSON 对象，且没有发出请求

### Requirement: 参数值为 null
v1 与 v2 节点解析参数时 SHALL 接受值为 null 的参数，包括 collection、fixedCollection 中的子字段，MUST NOT 因此报错。v2 节点 MUST 把值为 null 的参数原样交给请求，不按空的可选字段剔除，接口因此返回 errcode 时按「接口错误判定」处理。v1 节点同样生效，属于经立项的共享层缺陷修复。

#### Scenario: 可选参数为 null
- **WHEN** v2 节点「获取关注用户列表」的「起始用户OpenID(next_openid)」由表达式填写，求值结果为 null
- **THEN** 节点照常发出请求并输出接口返回的结果，不报 `Cannot convert undefined or null to object`

#### Scenario: 必填参数为 null
- **WHEN** v2 节点「删除永久素材」的「媒体文件ID(media_id)」引用了输入 item 中值为 null 的字段，求值结果为 null
- **THEN** 节点照常发出请求；接口返回 errcode 不为 0 时，节点按接口错误报错，错误信息包含 errcode 与 errmsg

#### Scenario: 子字段为 null
- **WHEN** v2 节点「上传永久素材」的「描述(description)」中「标题(title)」求值结果为 null，其余参数正常
- **THEN** 节点照常上传文件并输出接口返回的结果

#### Scenario: v1 接口类操作
- **WHEN** 已保存的 v1 节点「获取关注用户列表」的「起始用户OpenID(next_openid)」求值结果为 null
- **THEN** 节点照常发出请求，与其他 v1 请求一样把接口返回的 JSON 原样输出

#### Scenario: v1 被动回复
- **WHEN** 已保存的 v1 节点「回复文本消息」的「文本内容(Content)」求值结果为 null
- **THEN** 节点照常生成应答 XML 并应答回调，其中 Content 为空元素
