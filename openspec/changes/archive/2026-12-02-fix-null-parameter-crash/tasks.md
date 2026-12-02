# Tasks

## 1. 共享层修复与单元测试（design D1、D3）

- [x] 1.1 在 `.tmp/regression/null-parameter/run.js` 新建回归脚本，复用 `issue-11/n8n.js` 登录，按名称新建或更新工作流「参数值为 null 回归」，所有业务节点开启「出错时继续」：
  - 公众号 v2「获取关注用户列表」，「起始用户OpenID(next_openid)」为 `{{ null }}`；
  - 公众号 v2「删除永久素材」，「媒体文件ID(media_id)」为 `{{ $json.remark }}`，上游 Code 节点输出 `remark: null`；
  - 公众号 v1「获取关注用户列表」，「起始用户OpenID(next_openid)」为 `{{ null }}`；
  - 企业微信「撤回应用消息」，「消息ID(msgid)」为 `{{ null }}`；
  - 企业微信「上传图片」，「二进制字段」为 `{{ null }}`。
  - 验证：修改代码前用 `npm run dev` 启动本地 n8n 执行，五个分支都报 `Cannot convert undefined or null to object`，记录执行 ID 与输出。
- [x] 1.2 在 `test/utils/Helpers.test.ts` 的 `getNodeParameters` 中先新增用例：顶层参数为 `null`；collection 子字段为 `null`；fixedCollection 数组元素中有 `null`；同名数组旁边有 `null` 时仍正常缩减。
  - 验证：改实现前运行 `npx jest test/utils/Helpers.test.ts`，前三个用例报 `Cannot convert undefined or null to object`，记录输出。
- [x] 1.3 按 design D1、D3 修改 `utils/Helpers.ts` 的 `flattenSameKeyArrays`：缩减条件排除 `null`；删除函数中的行内注释，函数说明改为一句话。
  - 验证：1.2 的用例全部通过，现有 `Helpers.test.ts` 用例不修改也能通过；`git diff utils/Helpers.ts` 只涉及 `flattenSameKeyArrays`。

## 2. 公众号 v2 与企业微信（spec: official-account/credentials、wechat-work/credentials，design D2、D4）

- [x] 2.1 补充公众号 v2 节点测试，覆盖 spec 中的 v2 场景：
  - 「获取关注用户列表」的 next_openid 为 `null` 时照常请求，qs 中 next_openid 为 `null`，输出接口结果；
  - 「删除永久素材」的 media_id 为 `null` 时，请求体中 media_id 为 `null`，接口返回 errcode 时抛 `NodeApiError`，信息含 errcode 与 errmsg；
  - 「上传永久素材」的「描述(description)」中 title 为 `null` 时照常上传；
  - 「上传图文消息图片」的「二进制字段」为 `null` 时报「二进制字段」不能为空，凭证已过期也不发出任何请求。
  - 验证：`npx jest test/nodes/WechatOfficialAccount` 通过。
- [x] 2.2 补充企业微信节点测试，覆盖 spec 场景：「获取客户详情」的 cursor 为 `null` 时照常请求并输出；「撤回应用消息」的 msgid 为 `null` 时，接口返回 errcode 抛 `NodeApiError`。在 `test/utils/WechatExecutor.test.ts` 补回 `execute` 中「二进制字段」求值为 `null` 时报不能为空、不发请求的用例。
  - 验证：`npx jest test/nodes/WechatWork test/utils` 通过。

## 3. 公众号 v1 与 README（spec: official-account/credentials 的 v1 场景）

- [x] 3.1 补充公众号 v1 测试：「获取关注用户列表」的 next_openid 为 `null` 时照常请求并原样输出；「回复文本消息」的「文本内容(Content)」为 `null` 时照常应答，XML 中 Content 为空元素；「发送模板消息」的可选参数为 `null` 时照常请求。
  - 验证：`npx jest test/nodes/WechatOfficialAccount` 通过，现有 v1 用例不修改。
- [x] 3.2 在 README「节点版本」的 v1 共享层缺陷修复清单中新增一条：参数值为 `null`（如表达式引用了上游输出中值为 `null` 的字段）时，此前报 `Cannot convert undefined or null to object`，现已修复，`null` 原样交给接口判定，v1 同样生效，升级社区包后不需要修改工作流。
  - 验证：`npx prettier --write README.md` 后，README 的标题与锚点没有变化。

## 4. 集成验收

- [x] 4.1 运行 `npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`，全部通过。并发运行时只有 CallbackParser 性能用例失败的，用 `npm test -- --runInBand` 复核。
- [x] 4.2 在本地 n8n 复跑 1.1 的回归脚本：
  - 公众号 v2 与 v1「获取关注用户列表」正常输出；
  - 「删除永久素材」与「撤回应用消息」输出接口的 errcode 与 errmsg，不再是 TypeError；
  - 「上传图片」输出「二进制字段」不能为空。
  - 验证：脚本逐项打印「通过」；在 `.tmp/regression/README.md` 登记工作流、修复前后的执行 ID，以及接口对 `null` 的实际响应。
- [x] 4.3 在分支 `feat/upload-error-hints` 上提交，主题以 `fix:` 开头，正文写明背景、范围、验证步骤，关联本变更。推送前先征得用户确认。
  - 验证：`git log -1` 显示该提交，工作区干净。

## Workflow follow-up

- 实现与验收完成后归档本变更，确认两个 `credentials` 的新增需求已同步到 `openspec/specs/`。
