# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
