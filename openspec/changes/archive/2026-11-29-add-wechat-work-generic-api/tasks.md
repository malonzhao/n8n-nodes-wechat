# Tasks

## 1. 执行器基础改动（design D6、D8）

- [x] 1.1 `parseFullResponse` 在 JSON 解析失败时抛出 `NodeOperationError`，说明接口返回的内容不是 JSON 并附上 content-type（D6）；验证：单元测试覆盖 HTML 响应时报该错误，正常 JSON 与附件响应的输出不变，`npm test` 通过
- [x] 1.2 `ERRCODE_HINTS` 的值改为 `ErrcodeHint | ErrcodeHint[]`，`getErrcodeHint` 返回第一条匹配来源的规则；48002 新增 `resource: 'generic'` 的提示（D8）；验证：单元测试断言 48002 在 `customer` 与 `generic` 下分别返回各自的提示，在其他资源下没有提示，原有 45009、60020、93000 的提示用例全部通过

## 2. 通用接口资源（spec: wechat-work/generic-api，design D1–D5）

- [x] 2.1 新增 `nodes/WechatWork/actions/generic/`（`index.ts` 与 `request.operation.ts`），定义资源「通用接口」(`generic`) 与操作「调用接口」(`request`)，以及请求方法、接口路径、查询参数、JSON 请求体（仅 POST 显示）参数；在 `actions/index.ts`、`WechatWork.node.ts` 的资源列表与 `wechatWorkApi` 凭证 displayOptions、`WechatWork.type.ts` 的 NodeMap、`GenericFunctions.ts` 的资源凭证映射中登记（D1）；验证：`WechatWork.node.test.ts` 断言资源列表包含 `generic`、选择 `generic` 时只要求 `wechatWorkApi`、请求体参数只在 POST 时显示，`npm run build` 与 `npm run lint` 通过
- [x] 2.2 实现接口路径校验、路径查询串与「查询参数」合并（同名以「查询参数」为准、空名称跳过、值原样保留）以及 access_token 拒绝（D3、D4）；验证：单元测试覆盖绝对 URL、`//host`、缺少开头斜杠三种报错且未发出请求，路径带查询串时合并结果正确且 `url` 不含查询串，查询参数或路径中出现 `access_token`（含大小写变体）时报错且未发出请求
- [x] 2.3 实现请求体解析与校验，以及「调用接口」的 `execute`：GET 不发送请求体，POST 以 JSON 发送对象请求体，经 `wechatWorkRequest` 以 `wechatWorkApi` 凭证、`generic` 资源发送，结果含 binary 时报错并提示改用「素材管理 - 获取临时素材」（D2、D5）；验证：单元测试覆盖 GET 与 POST 的请求选项、非法 JSON 与数组请求体报错且未发出请求、附件响应报错且输出中没有二进制、errcode 不为 0 时报错包含 errcode 与 errmsg、40014/42001 时刷新后重放一次、48002 带通用接口的提示、3 个 item 逐项请求并按输入配对

## 3. Custom API Call 引导（spec: wechat-work/generic-api，design D7）

- [x] 3.1 在 `GenericFunctions.ts` 定义 `CUSTOM_API_CALL_KEY`，执行器在读取 `resource` 后识别 Custom API Call，按 D7 对资源入口和操作入口给出不同错误，读取 operation 时使用默认值以避免参数缺失错误；验证：`executor.test.ts` 覆盖资源选中、应用消息的操作选中、消息推送的操作选中、被动回复的操作选中 4 种情况，断言错误信息分别指向「通用接口 - 调用接口」、「通用接口 - 调用接口」、HTTP Request 与消息推送凭证、不支持，且都不再出现 `Could not get parameter` 或「不支持的操作」；开启「出错时继续」时作为错误 item 输出

## 4. 文档（design D1、D7）

- [x] 4.1 README「企业微信」部分新增「通用接口」章节，内容包括：用法（方法、路径、查询参数、请求体）、路径与 access_token 的限制、只支持 JSON 响应、不同接口需要对应权限的 Secret 或可信 IP、POST 写接口会真实生效的提醒；并新增 Custom API Call 与 HTTP Request 的说明：消息推送凭证可正常使用，Wechat Work API 凭证的 token 过期后不会自动刷新，建议改用「通用接口」；验证：README 中出现上述内容，字段名与节点表单一致

## 5. 集成验收

- [x] 5.1 全量检查：`npm run build`、`npm run lint`、`npx eslint -c .eslintrc.prepublish.js nodes credentials package.json`、`npm test`、`openspec validate add-wechat-work-generic-api --strict` 全部通过；验证：记录各命令的退出码
- [x] 5.2 在本地 n8n 中实测：GET `/cgi-bin/agent/get`（agentid 取凭证中的 AgentId）、POST `/cgi-bin/externalcontact/groupchat/list`、请求一个会返回 errcode 的接口、请求 `/cgi-bin/media/get` 的附件报错、强制作废 token 后通用接口自动刷新并重放、在资源、应用消息的操作、消息推送的操作中分别执行 Custom API Call 时的报错文字；验证：记录各项结果，均符合 spec

## Workflow follow-up

- 提交信息按全局约定写一行主题加一段正文，主题以 `feat` 开头；`git push` 与开 PR 前需要用户确认。
- PR 合并前执行 openspec archive，把 `wechat-work/generic-api` 同步为主 spec，归档提交随同一个 PR 合入 main。
