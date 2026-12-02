# Proposal

## Why

公众号与企业微信的上传类操作失败时，节点只给出原始的 errcode 与 errmsg，用户无从判断是文件格式、大小还是素材类型的问题。这类情况已经多次出现：issue #4 上传永久素材返回 40113，MP3 以语音上传返回 40005（#26 修复前），批量上传图文消息图片时混入非图片文件返回 40137。另外，输入 item 缺少二进制数据时，报的是 n8n 的英文原生错误，不提节点参数「二进制字段」，与 ClawBot「发送媒体消息」已有的中文报错不一致。issue #11 之后，批量上传成为常见用法，单项失败的提示更需要能直接指导排查。

## What Changes

- 公众号 v2「素材管理」的上传类 errcode 附带中文排查提示，范围为 40004、40005、40006、40009、40010、40011、40012、40113、40137、41005、44001、45001、45007。
- 企业微信「素材管理」的上传类 errcode 附带中文排查提示，范围为 40004、40005、40006、40009、40011、40123、41090、44001、45001、45007、301016、301017。两个平台分别登记：同一 errcode 含义不同时（如 40137 在企业微信表示应用服务到期）不互相套用。
- 公众号 v2 的「上传临时素材」「上传永久素材」「上传图文消息图片」，以及企业微信的「上传临时素材」「上传图片」，在发出任何请求前校验「二进制字段」。缺失时以中文报错，指明参数显示名与填写的字段名，不发请求，也不获取 access_token。开启「出错时继续」时该 item 输出错误，其余 item 照常上传。
- 公众号 v1 的执行路径与输出不变。
- 补充多 item 二进制上传的回归测试，覆盖 issue #11 的场景。
- 同步 `docs/` 的错误说明与上传排查。
- 把主 spec 与 README 中残留的旧操作名「新增永久素材」更正为界面上的「上传永久素材」，只改文字，行为不变。

以上只改变失败时的报错文案与报错时机，不涉及参数、默认值与成功输出，不属于不兼容变更。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `official-account/credentials`：「常见错误提示」增加对「素材管理」上传类提示的引用，其他 errcode 仍只展示 errcode 与 errmsg。
- `official-account/material`：新增上传失败的排查提示，以及上传前「二进制字段」的本地校验；「上传文件的扩展名」中的操作名更正为「上传永久素材」。
- `wechat-work/app-message`：新增「素材管理」上传失败的排查提示，以及上传前「二进制字段」的本地校验。

## Impact

- `nodes/WechatOfficialAccount/GenericFunctions.ts`、`nodes/WechatWork/GenericFunctions.ts` 的 `ERRCODE_HINTS`：按资源登记上传类提示。
- `utils/WechatExecutor.ts`：上传请求前的二进制字段校验，只做向后兼容的扩展。公众号 v1 的 `executeV1` 与 `utils/Helpers.ts` 的 `buildUploadOptions` 不改。
- 测试：`test/nodes/WechatOfficialAccount/material.test.ts`、`test/nodes/WechatWork/media.test.ts`。
- 文档：`docs/official-account.md`、`docs/wechat-work.md`。README 只在「节点版本」中把一处「新增永久素材」更正为「上传永久素材」。新增的提示与校验不符合 README 的更新条件，不写入 README。
- 不新增依赖。
