# Design

## Context

动机见 proposal.md 的 Why，行为契约见 specs。与实现方式相关的现状如下：

- 5 个上传操作都只声明 `routing.request`，body 中以 `mediaBINARY_PROPERTY_NAME` 表示文件字段。它们都经过共用执行器 `execute`：先 `buildRoutingRequest`，再 `request(ctx, toUploadSource(...))`。`toUploadSource` 返回的构造函数在 `request` 内部、获取 token 之后才调用 `buildUploadOptions`，二进制字段缺失时由 n8n 的 `assertBinaryData` 抛出英文报错。
- 公众号 v1 的 `executeV1` 直接调用 `utils/Helpers.ts` 的 `buildUploadOptions`，不经过共用执行器。
- errcode 提示由 `assertErrcode` 按 `matchErrcodeHint(hints, errcode, { credentialType, resource })` 选取。`ErrcodeHint` 已支持按 `resource` 限定，执行器在 `execute` 中会把资源名传入请求上下文。
- 公众号与企业微信各有一张 `ERRCODE_HINTS`，现有键与本次要登记的 errcode 不重叠。
- ClawBot「发送媒体消息」与企业微信消息推送已有各自的二进制字段校验，措辞不同。ClawBot 的写法与本次 spec 要求一致，显示名常量 `BINARY_FIELD_LABEL` 定义在 `nodes/WechatClawBot/actions/message/sendMedia.operation.ts`。

## Goals / Non-Goals

**Goals:**

- 校验与提示只作用于公众号 v2 和企业微信，经由共用执行器实现，不让任何一方的提示出现在另一方。
- 不改变 `utils/*` 已有导出的签名与语义，只新增导出。

**Non-Goals:**

- 不统一 ClawBot、企业微信消息推送已有的二进制字段报错措辞，也不改它们的实现。
- 不为 `40007`（无效 media_id）等非上传错误登记提示，它们出现在获取、删除素材和发消息等操作中，另行评估。
- 不在本地预先校验文件格式与大小。官方限制前后矛盾，并且微信可能调整，以接口返回为准。
- README 只更正「新增永久素材」这一处旧名，不写入新增的提示与校验。

## Decisions

### 1. 二进制字段校验作为执行器的新增导出，在 `request` 之前调用

在 `utils/WechatExecutor.ts` 新增 `assertUploadBinary(ctx, options, itemIndex)`：遍历请求 body 中以 `BINARY_PROPERTY_SUFFIX` 结尾的键，检查 `ctx.getInputData()[itemIndex].binary` 中是否有对应字段。字段名为空或不存在时，抛 `NodeOperationError`。`execute` 在调用 `request(ctx, toUploadSource(...))` 之前调用它。

报错沿用 ClawBot 的写法：message 为 `输入 item 中没有「二进制字段」指定的二进制数据：<字段名>`，description 为 `请在左侧输入面板的 Binary 视图中确认二进制字段名，并填入「二进制字段」`。

考虑过的替代方案：

- **在 `toUploadSource` 返回构造函数前先校验**：改动最小，但改变了已导出方法的语义。原来它只把请求选项转换为上传源，改后还会抛错，违反 `utils/*` 只做向后兼容扩展的约定。
- **在 `buildUploadOptions` 中改报错**：公众号 v1 也调用它，会改变 v1 的报错，不属于可以豁免的共享层缺陷修复。
- **在 5 个操作中各写 `buildRequest` 做校验**：会把只需 routing 的简单操作改成 `buildRequest`，违背分发优先级约定，并且要写 5 份重复代码。

在 `request` 之前校验，同时保证了 spec 中的「不发出任何请求，包括获取 access_token」。校验抛出的错误由 `execute` 现有的 catch 处理，「出错时继续」的行为无需另写。

### 2. 「二进制字段」显示名常量放在执行器

`utils/WechatExecutor.ts` 导出 `BINARY_FIELD_LABEL = '二进制字段'`，供新校验使用。ClawBot 保留自己的同名常量，不在本次改动（见 Non-Goals）。5 个上传操作的参数显示名都是 `二进制字段`，由显示名一致性测试保证与常量相同。

### 3. 排查提示按资源限定，不扩展 `ErrcodeSource`

公众号的提示登记为 `{ resource: 'material', hint }`，企业微信的登记为 `{ resource: 'media', hint }`。这两个资源下的非上传操作（获取、删除、计数等）不会返回这些上传类 errcode，按资源限定已足够精确。

考虑过的替代方案：给 `ErrcodeSource` 加 `operation`，按操作给出不同提示（例如 40009 在「上传图文消息图片」与其他图片上传中的上限不同）。这样需要改执行器的上下文传递，收益只是少写一句「上传图文消息图片须小于 1MB」，所以不采用。需要区分操作的限制，在同一条提示中分别写明。

按资源限定还带来两个效果：「通用接口」等资源返回同码时不会附带上传提示；跨平台同码不同义的问题由两张表各自登记天然隔离。

### 4. 提示文案的来源与取舍

- 含义以官方全局错误码为准。公众号用开放平台全局错误码页 <https://developers.weixin.qq.com/doc/oplatform/developers/errCode/>（公众号文档的「全局返回码」指向此页）；企业微信用 <https://developer.work.weixin.qq.com/document/path/90313>。
- 数值限制取自接口文档：公众号 uploadimg、临时素材、永久素材，路径为 `https://developers.weixin.qq.com/doc/subscription/api/material/...`；企业微信为 90253、90256。各文档之间或同一文档内前后矛盾的数值不写，例如公众号临时素材图片 2MB 与 10M、企业微信 45001 的 5M 与上传页的 10MB。
- 40113 官方只有英文说明 `unsupported file type`，提示只写核对格式与扩展名，不推测具体原因。
- 提示中提到参数时，用与界面逐字一致的显示名，如 `素材类型(type)`、`二进制字段`；引用操作名用「」。
- 文案遵循 UI 文案约定：中文与英文、数字之间加半角空格，句末不加句号。

## Risks / Trade-offs

- [微信调整错误码含义或上传限制] → 提示只写官方文档中一致的内容，design 中记录了来源 URL，便于复核；不在本地做格式与大小预校验，不会误拦合法文件。
- [按资源限定后，素材管理中偶发的同码非上传错误会附带上传提示] → 这些 errcode 本身就是上传类错误码，在非上传操作中出现的可能性很低；即使出现，提示也不会误导到其他方向。
- [校验比 n8n 原生报错更早触发，改变了缺失二进制时的报错文案] → 只影响失败路径，错误类型仍是 `NodeOperationError`，「出错时继续」的输出结构不变。

## Migration Plan

无需迁移。发布后，已保存的 v2 和企业微信节点自动获得新的提示与校验，v1 节点不受影响。回滚只需回退本次提交。
