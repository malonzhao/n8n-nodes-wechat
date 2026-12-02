# Design

## Context

换取 access_token 的请求由凭证的 `preAuthentication` 发出，失败时抛一个普通 `Error`。这个错误有两条去路：

- **凭证测试**：n8n 的凭证测试服务捕获后只取 `error.message` 展示，不读取 `description`。
- **节点执行**：n8n 在 `httpRequestWithAuthentication` 内部以 `new NodeApiError(node, error)` 包装。锁定版本的 `NodeApiError` 会沿用原错误的 `message`，原错误带 `description` 属性时也会沿用；包装后不带 `itemIndex`。共用执行器对 `NodeApiError` 原样透传，不再加工。

`preAuthentication` 的 `this` 是 `IHttpRequestHelper`，拿不到节点，不能直接抛 `NodeApiError`，也无法区分自己是被凭证测试还是被节点执行调用。

业务接口的排查提示登记在各平台 `GenericFunctions.ts` 的 `ERRCODE_HINTS`，条目可以按资源或凭证类型限定范围，没有「换取 access_token 阶段」这一维度。凭证文件目前只引用 `n8n-workflow`。

## Goals / Non-Goals

**Goals:**

- 凭证测试与节点执行两处，换取 access_token 失败的报错都带排查提示。
- 每条提示文案只写一处。

**Non-Goals:**

- 让节点执行时的这类错误符合「`message` 写发生了什么、`description` 写怎么解决」的拆分，原因见 D1。
- 给包装后的错误补 `itemIndex`。

## Decisions

### D1 提示并入 `message`，不设 `description`

报错写成 `获取 access_token 失败：errcode=…，errmsg=…；<提示>`，沿用公众号凭证对 40164 的现有格式。

- 凭证测试只展示 `message`，提示放进 `description` 在这里看不到，而首次配置凭证正是最需要提示的时候。
- `preAuthentication` 分不清调用场合，无法只在节点执行时改用 `description`。

**否决的备选**：`message` 带提示，同时给错误对象加 `description`。节点执行时同一句提示会在标题和说明里各出现一次。

### D2 新增换取 access_token 阶段的提示表，与 `ERRCODE_HINTS` 分开

在两个平台的 `GenericFunctions.ts` 中各新增一张只用于换取 access_token 阶段的提示表，紧邻 `ERRCODE_HINTS`。

- 同一个 errcode 在两个阶段含义不同。例如公众号的 40013 在换取 access_token 时是凭证的 AppID 无效，在业务接口里也可能是请求参数中的另一个 appid 不合法；把凭证字段的提示登记进 `ERRCODE_HINTS` 会在后一种情况下误导用户。
- 两个阶段都会出现且含义相同的 errcode（公众号 40164）共用同一个文案常量，两张表各引用一次。

**否决的备选**：给 `ERRCODE_HINTS` 的条目增加「阶段」限定。需要改 `utils/WechatExecutor.ts` 中提示匹配的类型与语义，而换取阶段并不经过执行器的匹配逻辑，收益不抵改动面。

### D3 凭证文件按相对路径引用提示表

凭证文件从对应平台的 `GenericFunctions.ts` 引入提示表，凭证测试规则中的 40164、60020 文案也改为引用同一常量。

- 提示继续集中在 `GenericFunctions.ts`，符合现有约定。
- `GenericFunctions.ts` 不引用凭证文件，不构成循环引用。

**备选**：n8n 单独加载凭证文件时会连带加载执行器模块及其依赖。如果实测发现凭证加载失败、lint 报错或 `verify-install` 不通过，改为把提示表放进一个只依赖 `n8n-workflow` 的独立模块，`GenericFunctions.ts` 与凭证文件都从它引入。两种做法对外行为相同，不影响 spec。

### D4 errcode 以实测为准

spec 中列出的 errcode 来自官方错误码说明，实施的第一步是用错误的凭证字段实际调用接口确认。实测结果与 spec 不一致时先改 spec 再改代码。公众号测试号没有 IP 白名单，40164 无法实测，沿用现有文案。

## Risks / Trade-offs

- [节点执行时提示出现在标题而不是说明里，与项目的错误信息约定不一致] → 这是凭证测试只展示 `message` 决定的，在 CLAUDE.md「错误处理」中登记为例外。
- [凭证文件开始依赖 `nodes/` 下的模块，加载链变长] → `verify-install` 会在禁用 require(esm) 的进程里逐个加载凭证，失败时改用 D3 的备选。
- [公众号 v1 的报错文案随之变化] → 凭证本来就由 v1 与 v2 共用，变化只在失败时的文案，不改变 v1 的请求与输出结构，不属于 v1 共享层缺陷修复，不需要登记。
