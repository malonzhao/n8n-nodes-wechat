# Proposal

## Why

MP3 的标准 MIME 类型是 `audio/mpeg`，但 `mime-types`（以及此前的 `mime`）把它对应的首选扩展名定为 `mpga`。二进制文件名没有扩展名时，上传的文件名会变成 `voice.mpga`，公众号按扩展名判断文件类型，「上传临时素材」选择语音时返回 errcode 40005（invalid file type）。

`mpga` 有两个来源：

- 本节点在二进制没有 `fileExtension` 时按 MIME 推断；
- n8n 生成二进制时（`prepareBinaryData`），文件名没有扩展名就用 `mime-types` 按 MIME 推断 `fileExtension`，同样得到 `mpga`。典型场景是 TTS 接口返回 `audio/mpeg`，请求地址形如 `/v1/audio/speech`，再把生成的语音发到公众号。

本地实测（n8n 2.49.9，测试公众号）：文件名为 `voice`、MIME 为 `audio/mpeg` 的 MP3，以语音类型上传返回 40005；同一文件的 MIME 改为 `audio/mp3` 时推断为 `mp3`，上传成功。企业微信不拒绝，但文件消息的接收方看到的文件名是 `voice.mpga`。所有已发布版本都受影响：1.0.5 之前不补扩展名，上传 `voice` 同样返回 40005。

## What Changes

- 上传二进制时，要补的扩展名为 `mpga` 时改用 `mp3`，不论扩展名来自 n8n 的 `fileExtension` 还是本节点按 MIME 推断。文件名本身以 `.mpga` 结尾时视为用户有意命名，保持不变。
- 其他扩展名的补全逻辑不变。对比 `mime-types` 对微信接受格式的常见 MIME 写法（`image/jpeg`、`image/png`、`image/gif`、`image/bmp`、`audio/mp3`、`audio/amr`、`audio/wav`、`audio/x-ms-wma`、`video/mp4` 等），只有 `audio/mpeg` 推断出微信不接受的扩展名。
- 公众号 v1 也经过这段上传逻辑，按现有配置以语音上传这类 MP3 必然失败，属于可经立项修复的 v1 共享层缺陷，需要在 README「节点版本」中列出。

不在本次范围：

- 非标准 MIME 写法的别名，如 `image/jpg`、`image/pjpeg`、`audio/x-mpeg`、`audio/mpeg3`。它们目前推断不出扩展名或得到冷门扩展名，需要时另行立项。
- 二进制没有 `fileName` 时上传文件名为 `undefined.<扩展名>` 的问题，涉及默认文件名的取名，另开一项处理。
- 企业微信「语音」只支持 AMR，MP3 以语音类型上传仍会被企业微信拒绝，这是接口限制。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `official-account/material`：新增「上传文件的扩展名」需求，约定公众号上传二进制时按 MIME 补全扩展名，`mpga` 改用 `mp3`，v1 与 v2 一致。
- `wechat-work/app-message`：「上传临时素材」补充 `audio/mpeg` 补全为 `mp3`、n8n 推断的 `mpga` 改为 `mp3`、文件名已以 `.mpga` 结尾时保持不变三个场景。

## Impact

- 代码：`utils/Helpers.ts` 的 `buildUploadOptions`，签名不变，只调整要补的扩展名。调用方：
  - `nodes/WechatOfficialAccount/GenericFunctions.ts`（公众号 v1）；
  - `utils/WechatExecutor.ts`（公众号 v2 与企业微信）。

  涉及的操作有公众号「上传临时素材」「新增永久素材」「上传图文消息图片」，企业微信「上传临时素材」「上传图片」。ClawBot 不经过 `buildUploadOptions`，不受影响。

- 测试：`test/utils/Helpers.test.ts` 补充用例；`test/helpers/fakeExecuteFunctions.ts` 的 `binaryItem` 需要能传入 `fileExtension`，只做向后兼容的扩展。
- 文档：
  - README「节点版本」新增一条 v1 共享层缺陷修复；
  - `docs/wechat-work.md`「素材管理」中补全扩展名的说明补充 MP3 的情况。

  `docs/official-account.md` 目前没有素材管理章节，本次不新增。

- 依赖：无新增。
- 发布：提交主题以 `fix:` 开头，合并后发布流程自动发补丁版。
