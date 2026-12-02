# Proposal

## Why

Wechat Work 节点的「被动回复」在执行前会读取上游 Wechat Work Trigger 的参数：「令牌(Token)」与「消息加解密密钥(EncodingAESKey)」会先求值表达式，「响应方式」却直接拿原始参数值与 `passive` 比较。Trigger 的「响应方式」写成表达式（如 `{{ $vars.replyMode }}`）时，Trigger 自己按求值结果以被动回复模式等待应答，「被动回复」却因为拿到的是表达式原文而报「请把 Trigger 的『响应方式』设为『被动回复』」，这次回调最终没有应答，企业微信会重试。

公众号一侧的同一逻辑三个参数都先求值，两组节点行为不一致，属于企业微信一侧的缺陷。

## What Changes

- 「被动回复」判断上游 Trigger 的「响应方式」前先求值表达式；求值结果为空时按默认的立即返回处理。
- 上游 Trigger 的「消息加解密密钥(EncodingAESKey)」求值后无效时，报错带上 Trigger 的节点名称与排查提示，写法与公众号一致。

不在本次范围：

- 把两组节点「被动回复」的共同逻辑下沉到 `utils/`，另行安排。
- 调整 Wechat Work Trigger 自身的验签、解密与应答方式。
- 公众号节点的任何行为。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `wechat-work/callback`：「被动回复前置条件」补充上游 Trigger 参数中的表达式先求值再使用，覆盖「响应方式」。

## Impact

- 代码：`nodes/WechatWork/actions/response/index.ts` 中读取上游 Trigger 设置与校验 EncodingAESKey 的两处；`utils/PassiveReply.ts` 的 `resolveTriggerValue` 只复用，不修改。
- 测试：`test/nodes/WechatWork/response.test.ts`。
- 文档：`docs/wechat-work.md` 的「被动回复」补一句表达式的处理方式；不涉及 README。
- 属于 webhook 响应的改动，需要在本地 n8n 实测。
- 不新增依赖，参数 `name`、选项 `value` 与 webhook path 都不变。
