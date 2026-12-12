# Spec Delta

## MODIFIED Requirements

### Requirement: 应用凭证字段
系统 SHALL 提供 `Wechat WeCom API` 凭证，包含必填的企业 ID（corpid）、必填且以密文形式录入的应用 Secret（corpsecret），以及可选的应用 AgentId；凭证说明文字 MUST 准确描述企业微信概念，不得沿用公众号的描述。凭证另有代理配置，见「代理配置字段」。

#### Scenario: 录入应用凭证
- **WHEN** 用户新建 `Wechat WeCom API` 凭证
- **THEN** 表单展示 corpid、corpsecret、AgentId 三个字段与默认关闭的 `启用代理` 开关，其中 corpsecret 以密码框显示，AgentId 可留空

#### Scenario: 缺少必填字段
- **WHEN** 用户未填写 corpid 或 corpsecret 就保存凭证
- **THEN** 表单阻止保存并提示该字段必填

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
