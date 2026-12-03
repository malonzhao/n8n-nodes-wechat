# Design

## Context

动机与范围见 proposal.md。影响方案的现状与约束：

- 公众号与企业微信的出站请求只有两个出口，都经过凭证：
  - 业务请求（v1、v2、企业微信、通用接口、素材上传下载）与凭证测试都走 `helpers.httpRequestWithAuthentication`，n8n 在发出请求前调用凭证的 `authenticate`；
  - 换取 access_token 的请求由凭证的 `preAuthentication` 自己调用 `helpers.httpRequest` 发出。
- 来源 IP 在换取 access_token 这一步就会校验（公众号在此返回 40164），而 `preAuthentication` 读不到节点参数。
- 已对照本地 n8n 2.50.6 的源码确认：
  - `helpers.httpRequest` 的 `proxy` 选项（锁定的 `n8n-workflow` 类型声明中已有）会被换成代理 agent，HTTPS 目标走 CONNECT 隧道；
  - 函数形式的 `authenticate` 返回的请求选项原样用于发请求，凭证测试也走这条路径，并且总是先执行 `preAuthentication`；
  - 只接受 `http://`、`https://` 代理地址，其他协议只记一条 warn，然后回退到环境变量代理或直连；
  - 请求带了 `proxy` 时优先于环境变量代理；
  - 凭证编辑页保存时用 `getNodeParameters(…, false, false)` 过滤提交数据，被 `displayOptions` 隐藏的字段不会提交，后端也不会补回；
  - `httpRequestWithAuthentication` 把请求过程中抛出的任何错误（含 `preAuthentication`、`authenticate` 抛出的）都包成 n8n 自带的 `NodeApiError`。包装时 `NodeError.setDescriptiveErrorMessage` 按子串（不区分大小写）扫描 `message`，含 `ECONNREFUSED`、`ETIMEDOUT`、`ENOTFOUND`、`ECONNRESET`、`GETADDRINFO` 等常见错误码时把整条换成英文通用文案，原文只留在 `messages` 数组中；不含这些子串的普通 `Error` 的 `message` 保持不变，`description` 会被沿用。凭证测试只展示 `message`；`NodeApiError` 的构造函数收到 `NodeApiError` 时原样返回，传入的 `description` 被忽略；
  - 以本地开发方式加载节点时，本包引用的是仓库自己的 `n8n-workflow`，与 n8n 运行时的错误类不是同一个，`instanceof` 的结果与以 npm 包安装时相反。
- 已比对各版本 `n8n-core` 发布包的源码：1.96.0 及以前把 `proxy` 直接交给 axios，不建隧道；1.97.0（对应 n8n 1.98.0）起用代理 agent，n8n 2.x 都满足。
- 项目约束：HTTP 请求只用 `helpers.httpRequest`、`httpRequestWithAuthentication` 或 `utils/HttpRequest`；不读写环境变量和文件系统；公众号 v1 执行路径冻结；`utils/*` 只做向后兼容的扩展；不新增 lint 豁免。

## Goals / Non-Goals

**Goals:**

- 启用代理后，该凭证的全部请求都经代理发出，没有遗漏的出口。
- 未启用代理时，请求与报错同现在完全一致。
- 配置错误或代理不可用时明确失败，不静默直连。

**Non-Goals:**

- 不提供跳过代理证书校验的选项；HTTPS 代理需要使用受信任的证书。
- 不提供按节点或按操作覆盖代理的能力，也不提供绕过代理的域名清单。
- 不兼容 n8n 1.x：代理只面向 n8n 2.x，不验证、也不规避 1.x 上的行为；不在运行时检测 n8n 版本（节点代码读不到版本号）。
- 不对代理失败的原因做分类（见决策 6）。

## Decisions

### 1. 代理配置放在凭证里，由凭证注入

换取 access_token 发生在凭证内部，白名单又是跟着应用或账号走的，所以配置放在凭证上。

备选：

- 节点参数：换取 access_token 的请求读不到，并且每个节点都要重复配置。
- 只写文档、让用户设置 `HTTP_PROXY`、`HTTPS_PROXY`：作用于整个实例，无法只代理微信接口。
- 开放接口基础地址做反向代理中转：中转服务器会终结 TLS，能看到 Secret 与 access_token；执行器里接口基础地址有常量与凭证两处来源，改动面也更大。

### 2. 注入点：函数形式的 `authenticate` 加 `preAuthentication`

```
  业务请求 / 凭证测试                 换取 access_token
          |                                  |
          v                                  v
  凭证 authenticate(函数)            凭证 preAuthentication
  附加 access_token + proxy          helpers.httpRequest + proxy
          |                                  |
          +---------------+------------------+
                          v
              构造代理选项（两个凭证共用）
              开关关闭 -> 不带 proxy
              开关打开 -> 校验地址 -> proxy 选项
```

- 两个凭证的 `authenticate` 由声明式改为函数形式：在返回的新请求选项中写入 `qs.access_token`，开关打开时再写入 `proxy`；不修改传入的对象。仓库中 `WeComMessagePushApi` 已是函数形式。
- `preAuthentication` 调用 `helpers.httpRequest` 时带上同一个代理选项。
- 公众号 v1 与 v2 共用凭证，v1 的执行代码不需要改动。

备选：

- 在共用执行器里注入：v1 路径冻结不能改，凭证测试也不经过执行器。
- 保留声明式 `authenticate` 并在其中声明 `proxy`：类型声明不允许，端口会变成字符串，也没有地方校验地址。

### 3. 共用代码放在 `utils/CredentialProxy.ts`

导出三样东西，供两个凭证与执行器使用：

- 代理字段定义：传入平台相关的说明文字，返回四个字段的 `INodeProperties[]`，追加在凭证现有字段之后、两个隐藏字段之前；
- 代理选项构造：读取凭证数据，开关关闭时返回 `undefined`，打开时校验 `代理地址` 并返回 `proxy` 选项，校验不通过时抛错；
- 代理失败提示的文案常量与「是否启用代理」的判断。

新增文件要登记到项目 `CLAUDE.md` 的结构清单。

### 4. 字段

| 显示名 | `name` | 类型 | 说明 |
|---|---|---|---|
| `启用代理` | `proxyEnabled` | boolean，默认 `false` | 其余三个字段以 `displayOptions.show.proxyEnabled: [true]` 控制显隐 |
| `代理地址` | `proxyUrl` | string，必填 | placeholder `http://203.0.113.10:3128` |
| `代理用户名` | `proxyUsername` | string | 留空时不向代理认证 |
| `代理密码` | `proxyPassword` | string，`password: true` | |

- 四个字段没有对应的接口字段，按 UI 文案约定只写中文显示名；`启用代理` 的 `description` 按 lint 要求写英文，中文说明放 `hint`。
- 判断是否启用代理只看 `proxyEnabled === true`。运行时 n8n 会剔除被隐藏字段的值，开关关闭时本来也读不到另外三个字段。
- 「关闭并保存后清空」是 n8n 的固有行为，无法绕开，在 `启用代理` 的 `hint` 中写明。

备选：

- 单个 URL 字段（`http://user:pass@host:port`）：带密码就得整体掩码，填完看不到地址；密码含特殊字符时要手动 URL 编码。
- 开关只控制是否生效、字段常显：值能保留，但不用代理的多数用户也会看到四个字段。
- 「不使用 / 使用 / 暂停」三态下拉：能兼顾隐藏与保留，但多一个需要解释的状态。

### 5. 地址校验与 `proxy` 选项

校验规则见 specs 的「代理地址校验」。实现要点：

- 去掉首尾空白后用 `URL` 解析；协议不是 `http:`、`https:`、解析失败、带用户名或密码、路径不是空或 `/`、带查询参数或片段时抛错。必须自己校验协议，因为 n8n 对不支持的协议只告警并回退为直连。
- 端口取 `URL` 的端口，为空时按协议取 80 或 443。
- `代理用户名` 非空时带 `auth`。n8n 用 `URL` 对象拼装代理地址，会自行转义用户名与密码中的特殊字符。
- `protocol` 按代理地址显式传 `http` 或 `https`，不依赖 n8n 的缺省值。
- 校验错误以普通 `Error` 抛出，`message` 写清原因与改法，不回显地址本身（可能含密码）。凭证测试只展示 `message`，所以不另设 `description`；v2 与企业微信的节点执行由执行器在发请求前做同样的校验，抛 `message` 相同、带 `itemIndex` 的 `NodeOperationError`。
- `preAuthentication` 在 try 之外构造代理选项，校验错误原样抛出，不加「获取 access_token 失败」前缀，保证凭证测试与节点执行的错误信息一致。

### 6. 代理失败的提示：不分类，按开关附加

提示文案固定一条，内容是确认代理服务器可以访问，并核对 `代理地址`、`代理用户名`、`代理密码`。只要开关打开且请求没有得到接口的响应，就附加这条提示，不去判断失败是否真由代理引起：连接错误、407、代理返回的 502 在 n8n 中的呈现形式各不相同，分类既不可靠也没有必要。

- 换取 access_token：`preAuthentication` 捕获 `helpers.httpRequest` 抛出的错误，开关打开时改抛以「获取 access_token 失败」开头、带提示的 `Error`，沿用凭证报错「提示并入 message」的既有写法；开关关闭时原样抛出，行为不变。为免被 n8n 改写（见 Context），`message` 中不能出现常见错误码原文：
  - 错误码（`code`，或 `message` 中出现的错误码）属于网络错误时，写成 `获取 access_token 失败：经代理服务器 <主机>:<端口> 请求失败（<中文原因>）；<提示>`，主机与端口取自凭证的代理配置；中文原因按错误码对照，对照表覆盖会被 n8n 改写的网络错误码，以及连接代理时常见的 `ENETUNREACH`、`EPROTO`、`EPIPE`；`ECONNABORTED` 的 `message` 含 timeout 时为 axios 的请求超时，原因写请求超时；未列出但会被 n8n 改写的错误码统称网络错误；从 `message` 中识别对照表的错误码时按整词匹配；
  - 代理主机名本身含会被 n8n 改写的错误码字样（如 `remoteaccess` 含 `EACCES`）时，写成 `获取 access_token 失败：经代理服务器请求失败（<中文原因>）；<提示>`，省略主机与端口；
  - 其他错误（如 `Request failed with status code 407`）写成 `获取 access_token 失败：<原始错误信息>；<提示>`；识别错误码前，一律先把原始错误信息中独立出现的代理主机名（不区分大小写）替换为 `<代理主机>`，主机名中的词不会被当成错误码；代理主机名含上述字样时，输出的原文同样使用替换后的文字，证书与主机名不匹配、`Domain not allowed` 等只在代理主机名处含这类字样的错误因此保留真实原因；原文的其他部分（如证书备用名、允许的域名名单）仍含会被改写的错误码字样时统称网络错误；
  - 原始错误信息同时放进 `Error` 的 `description`，节点执行时由 n8n 沿用，便于排查；凭证测试只展示 `message`。
- v2 与企业微信的业务请求：共用执行器的 `request` 在带 token 的凭证分支里处理，ClawBot 走另一分支，不受影响。因为错误都会被 n8n 包成 `NodeApiError`，且 `instanceof` 在两种加载方式下结果相反（见 Context），判断不依赖错误类型：
  - 先读取凭证；开关打开时校验 `代理地址`，不通过则抛 `NodeOperationError`，不发出请求；
  - 只包住发请求的几步：`createHttpClient`（可能先换取 access_token）、业务请求、token 失效后的重放。构造请求选项（如读取二进制）抛出的错误不经过这一层；
  - 这几步抛错、开关打开、且错误信息不以「获取 access_token 失败」开头时，改抛新建的 `NodeApiError`：`message` 沿用原错误，`description` 为原说明（如有）加代理提示，带 `itemIndex`，并保留原错误的 `messages`（编辑器的错误明细据此展示 `connect ECONNREFUSED 主机:端口` 等原文）；以「获取 access_token 失败」开头的错误，要么是接口返回的 errcode，要么已带提示，原样抛出；
  - 这是对 `utils/WechatExecutor.ts` 的向后兼容扩展，不改已有方法的签名与语义。
- 公众号 v1 的业务请求：不改，保持现有的包装方式。
- 接口返回了 errcode 时属于正常响应，不附加。

备选：只在换取 access_token 一步附加提示。access_token 会缓存约两小时，代理中途失效时用户看到的多半是业务请求的报错，所以业务请求也要覆盖。

### 7. 来源 IP 提示改为固定文案同时覆盖两种情况

`TRUSTED_IP_HINT`（60020）与 `IP_WHITELIST_HINT`（40164）改为一条固定文案，同时说明未启用代理与启用代理时各自应登记的出口 IP。

备选：按凭证的开关给出不同提示。errcode 提示表是静态的，凭证测试的 `rules` 也只能写固定文案，做成动态需要改提示匹配的签名，收益不大。

企业微信与公众号在这两个 errcode 的 errmsg 中是否带有实际的来源 IP，在实测中确认；确认带有时，文档里写明可以据此核对出口 IP。

### 8. 适用的 n8n 版本

- 只面向 n8n 2.x，文档写明代理功能需要 n8n 2.0 及以上，不给出 1.x 的具体版本号。
- 不在运行时拦截旧版本。

### 9. 文档

- README「凭证」：两个凭证各加一条，说明可以启用代理以固定出口 IP，白名单登记代理的出口 IP；细节链接到 `docs/`。新增凭证字段属于需要更新 README 的变更。
- `docs/wecom.md` 的「WeCom API」与 `docs/official-account.md` 的「凭证」各加一小节，写明：
  - 四个字段的填法与支持的协议；
  - 白名单应登记的 IP 与核对方法；
  - 关闭并保存后代理信息不保留；
  - 素材上传下载同样经代理，会占用代理流量；
  - 需要 n8n 2.0 及以上；
  - 开关关闭不等于直连，实例设置了环境变量代理时仍然生效；
  - 实例开启 SSRF 保护时，内网地址的代理可能被拦截；
  - 常见报错与排查。

## Risks / Trade-offs

- [n8n 1.x 上启用代理的行为未验证，较早的版本不建隧道] → 不在支持范围，文档写明需要 n8n 2.0 及以上。
- [「隐藏字段保存后被清空」来自读源码，未实测] → 本地 n8n 实测确认。若实际会保留，只需修改 `启用代理` 的 `hint` 与 specs 中对应的场景。
- [`authenticate` 由声明式改为函数形式，影响每一个请求] → 单元测试覆盖「不启用代理时返回的请求选项与改动前等价」；本地 n8n 用真实凭证回归凭证测试、v1、v2、企业微信各一次。
- [407 等代理响应在 n8n 中的呈现形式未实测] → 提示不依赖分类（决策 6）；实测时记录实际报错，必要时调整提示文案。
- [新增凭证字段可能触发 lint 规则] → 以不新增豁免为前提调整写法；确需豁免时按项目 `CLAUDE.md` 的流程更新清单并在提交信息说明。
- [本机的代理与 n8n 出口 IP 相同，实测无法证明白名单按代理 IP 生效] → 以代理日志中的 CONNECT 记录证明请求经过代理；有固定 IP 的远端代理时再做一次端到端验证。
- [素材上传下载经代理，占用代理的流量与带宽] → 文档写明。

## Migration Plan

- 没有数据迁移：已保存的凭证没有新字段，n8n 按默认值处理，等同于未启用代理。
- 回滚：还原代码即可。已启用代理的凭证里多出的四个字段会被旧代码忽略，请求恢复为直连。

## Open Questions

无。
