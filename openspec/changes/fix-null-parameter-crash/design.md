# Design

## Context

动机见 proposal.md 的 Why，行为契约见 specs。与实现方式相关的现状如下：

- `getNodeParameters` 对节点上的每个参数调用 `getNodeParameter`，再把结果交给 `flattenSameKeyArrays`。`flattenSameKeyArrays` 递归处理每个值，在判断「只有一个同名键且值为数组」这一缩减条件时，以 `typeof value === 'object'` 判断对象，`null` 也满足，随后的 `Object.keys(value)` 抛出 TypeError。顶层参数与嵌套子字段都经过这段判断。
- 报错的表现：v2 共用执行器在 `execute` 的 catch 中把 TypeError 包装成 `NodeOperationError`，信息仍是英文原文；公众号 v1 的 `executeV1` 在 try 之外调用 `getNodeParameters`，TypeError 直接抛出。
- `pruneEmpty` 只剔除 undefined、空字符串、空数组与空对象，保留 `null`。buildRequest 类操作直接调用 `getNodeParameter`，不经过 `flattenSameKeyArrays`，值为 `null` 的参数已经原样进入请求。
- 「二进制字段」为 `null` 时，修复前在解析参数阶段就报 TypeError；修复后 `null` 进入请求体，由 `assertUploadBinary` 报「二进制字段」不能为空，不发出请求。

## Goals / Non-Goals

**Goals:**

- 只修复 `null` 导致的报错，非 `null` 参数的解析结果与此前逐字节一致。
- routing 类操作与 buildRequest 类操作对 `null` 的处理一致。

**Non-Goals:**

- 不改 `pruneEmpty`，也不改 `buildRoutingRequest`、`executeV1` 与两个 v1 执行函数。
- 不为 `null` 新增本地校验或专门的报错文案。

## Decisions

### 1. 在 `flattenSameKeyArrays` 的缩减条件中排除 `null`

缩减条件增加 `value !== null`，`null` 不满足缩减条件，按原值写回结果。数组元素、嵌套对象中的 `null` 走同一条路径。修改后，`flattenSameKeyArrays` 对非 `null` 输入的结果不变，原先报错的 `null` 输入改为原样保留，没有改变任何原本可用的输入的结果，符合 `utils/*` 只做向后兼容扩展的约定。

考虑过的替代方案：

- **在 `getNodeParameters` 中先剔除或转换 `null`**：会改变输出中的键，等同于把 `null` 视为未填写，与已定的「原样保留」不一致。
- **只为 `buildRoutingRequest` 新增一个容忍 `null` 的函数**：v1 继续报错。用户已确定共享层修复包含 v1。
- **捕获 TypeError 后改报中文错误**：仍然无法执行，并且报错时说不出是哪个参数。

### 2. `null` 原样交给请求

修复后，`null` 经 `pruneEmpty` 保留，原样进入 qs 或 body，交给 n8n 的请求 helper 序列化，接口判定是否合法。这与 buildRequest 类操作的现状一致，「空的可选字段不发送」的约定不变。把 `null` 视为未填写更贴近用户意图，但需要同时修改 spec、`pruneEmpty` 的语义与 buildRequest 类操作，列为后续评估项，见 proposal 的不在本次范围。

### 3. 顺手清理 `flattenSameKeyArrays` 的注释

该函数在本次改动范围内，按注释约定删除其中的行内注释，函数说明改为一句话。`utils/Helpers.ts` 中其他函数的注释不动，不扩大 diff。

### 4. 测试与实测的覆盖方式

- 单元测试直接覆盖 `getNodeParameters`：顶层参数为 `null`；collection 子字段为 `null`；fixedCollection 数组元素中有 `null`；同名数组旁边有 `null` 时仍正常缩减。
- 节点测试覆盖 specs 中的每个场景，并补充：「二进制字段」为 `null` 时报「二进制字段」不能为空且不发请求；v1 发送模板消息的参数为 `null` 时照常请求。
- 本地 n8n 实测用表达式 `{{ null }}` 与引用输入 item 中值为 `null` 的字段的表达式，覆盖公众号 v2、v1 与企业微信。引用不存在的字段求值为 `undefined`，不触发本问题，不作为实测用例。先在修复前执行一次，记录报错，再在修复后复跑，记录接口对 `null` 的实际响应。

## Risks / Trade-offs

- [接口把 `null` 视为非法值并返回 errcode] → 按「接口错误判定」报错，信息带 errcode 与 errmsg，比原先的 TypeError 更容易定位；需要不发送时，用户可以在表达式中改为返回空字符串。
- [`null` 在查询参数中的序列化形式由 n8n 决定] → 本地实测记录接口的实际响应；规格只约定原样交给请求，不约定线上格式。
- [v1 被动回复遇到 `null` 时生成空元素] → 与用户把该字段填成空字符串的效果相同，此前这种情况必然报错，不会影响原本正常的工作流。

## Migration Plan

无需迁移。发布后，已保存的 v1、v2 与企业微信节点自动获得修复，原本能执行的工作流行为不变。回滚只需回退本次提交。
