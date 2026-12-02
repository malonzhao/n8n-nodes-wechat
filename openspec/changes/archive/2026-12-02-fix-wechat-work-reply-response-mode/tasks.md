# Tasks

## 1. 复现与失败用例

- [x] 1.1 在 `test/nodes/WechatWork/response.test.ts` 先新增用例，覆盖 spec 新增的三个场景：
  - 上游 Trigger 的 `responseMode` 为求值得到 `passive` 的表达式时，照常应答并输出 `success: true`、`responded: true`；
  - 表达式求值为 `immediate` 或空串时，抛 `NodeOperationError`，信息为「请把 … 的『响应方式』设为『被动回复』」，带 `itemIndex`，不调用 `sendResponse`；
  - `aesKey` 求值后无效时，抛 `NodeOperationError`，信息含 Trigger 节点名称，带 `description` 与 `itemIndex`，不调用 `sendResponse`。
  - 验证：改实现前运行 `npx jest test/nodes/WechatWork/response.test.ts`，第一个用例因误报「请把 … 设为被动回复」失败，第三个用例因缺少 Trigger 名称与 `description` 失败，记录输出。

## 2. 修复（spec: wechat-work/callback「被动回复前置条件」）

- [x] 2.1 修改 `nodes/WechatWork/actions/response/index.ts` 读取上游 Trigger 设置的函数：`responseMode` 经 `resolveTriggerValue` 求值，结果为空时取 `immediate`，再与 `passive` 比较；返回值带上 Trigger 节点，供报错使用。
  - 验证：1.1 的前两个用例通过；现有「Trigger 为立即返回」「没有上游 Trigger」「多个输入」用例不修改也通过。
- [x] 2.2 同一文件中 EncodingAESKey 校验失败的报错改为带 Trigger 节点名称，并补 `description`，说明在 Trigger 的「消息加解密密钥(EncodingAESKey)」中填写与企业微信管理后台一致的值；参数显示名与界面逐字一致。
  - 验证：1.1 的第三个用例通过；`npx jest test/nodes/WechatWork` 全部通过。
- [x] 2.3 在 `docs/wechat-work.md` 的「被动回复」中补一句：上游 Trigger 的「令牌(Token)」「消息加解密密钥(EncodingAESKey)」「响应方式」支持表达式，先求值再使用。用 `npx prettier --write docs/wechat-work.md` 格式化。
  - 验证：`npx prettier --check docs/wechat-work.md` 通过；文中参数显示名与 Trigger 界面一致。

## 3. 本地 n8n 实测

- [x] 3.1 在 `.tmp/regression/` 下新建本变更的回归脚本，与既有脚本并列并复用其中的登录与企业微信回调加密辅助；按名称新建或更新一个工作流：Wechat Work Trigger 的「响应方式」填求值为被动回复的表达式，后接「回复文本消息」。用 `npm run dev` 启动本地 n8n。
  - 验证：向该工作流的 webhook 发送一条加密的文本消息回调，HTTP 200，响应体解密后是「回复文本消息」的内容；把表达式改为求值为立即返回后重发，执行记录中「被动回复」报「请把 … 的『响应方式』设为『被动回复』」。记录两次的执行 ID。

## 4. 整体验收

- [x] 4.1 `openspec validate fix-wechat-work-reply-response-mode --strict` 通过。
- [x] 4.2 `git diff --stat main` 只包含 `nodes/WechatWork/actions/response/index.ts`、`test/nodes/WechatWork/response.test.ts`、`docs/wechat-work.md` 与本变更目录。
- [x] 4.3 `npm run lint` 为 0 个错误且只有 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 通过，`CallbackParser` 的耗时用例偶发超时时用 `npx jest --runInBand` 复核。

## Workflow follow-up

- 评审通过后归档本变更，把 delta 合入 `openspec/specs/wechat-work/callback/spec.md`。
- 回归脚本与测试工作流保留，不删除、不归档。
