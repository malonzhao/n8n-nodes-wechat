# Proposal

## Why

`utils/Helpers.ts` 的 `getNodeParameters` 读取节点参数后，交给 `flattenSameKeyArrays` 缩减同名数组层级。`flattenSameKeyArrays` 在判断是否缩减时，没有排除 `null`，直接对其调用 `Object.keys`。所以只要任意一个参数的值为 `null`，包括 collection、fixedCollection 中的子字段，节点就会报 `Cannot convert undefined or null to object`，这条报错既不说明是哪个参数，也不说明怎么处理。

`null` 很容易出现：表达式的结果为 `null` 时原样返回，例如 `{{ $json.remark }}` 而上游接口返回的 `remark` 为 `null`，或直接写 `{{ null }}`。引用不存在的字段（如 `{{ $json.user.openid }}` 而 `user` 不存在）求值为 `undefined`，会被当作未填写剔除，不触发本问题。出问题的参数可能是与当前请求无关的可选字段，节点却整体报错。锁定版本的 n8n-workflow 与较新 n8n 的 legacy、vm 表达式引擎表现一致，从首次发布起的所有版本都受影响。

## What Changes

- 读取节点参数时，接受值为 `null` 的参数和子字段，不再报错，`null` 原样保留。
- 公众号 v2 和企业微信中只写 routing 的操作：值为 `null` 的参数原样进入请求，由接口判定。「空的可选字段不发送」的剔除范围不变，仍是空字符串、空数组、空对象，与已有的 buildRequest 类操作对 `null` 的处理一致。
- 公众号 v1 的接口类操作、「被动回复」和「发送模板消息」也经过这段逻辑。按现有配置遇到 `null` 必然失败，属于可经立项修复的 v1 共享层缺陷，需要在 README「节点版本」中列出。

不在本次范围：

- 把 `null` 视为未填写并剔除。这需要修改「空的可选字段不发送」的约定和 `pruneEmpty` 的语义，并让 routing 与 buildRequest 两类操作统一处理，另行评估。
- 在本地校验必填参数是否为 `null`。必填参数为 `null` 时，按接口返回的 errcode 报错。
- ClawBot 没有只写 routing 的操作，不经过这段逻辑，不受影响。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `official-account/credentials`：新增「参数值为 null」需求，约定 v1 与 v2 节点遇到值为 `null` 的参数时照常执行，`null` 原样交给接口判定。
- `wechat-work/credentials`：新增「参数值为 null」需求，约定 Wechat Work 节点的接口类操作遇到值为 `null` 的参数时照常执行。

## Impact

- 代码：`utils/Helpers.ts` 的 `flattenSameKeyArrays`，签名不变；非 `null` 输入的结果不变，只把原先报错的 `null` 改为原样保留。调用方：
  - `utils/WechatExecutor.ts` 的 `buildRoutingRequest`（公众号 v2、企业微信）；
  - `nodes/WechatOfficialAccount/GenericFunctions.ts` 的 `executeV1`（公众号 v1）；
  - `nodes/WechatOfficialAccount/actions/response/index.ts`、`actions/template/sendTemplateMessage.operation.ts` 的 v1 执行函数。
- 测试：`test/utils/Helpers.test.ts`、`test/utils/WechatExecutor.test.ts`，以及公众号 v1、v2 与企业微信的节点测试。
- 文档：README「节点版本」新增一条 v1 共享层缺陷修复。参数、默认值与成功输出都不变，不需要改 `docs/`。
- 不新增依赖。
