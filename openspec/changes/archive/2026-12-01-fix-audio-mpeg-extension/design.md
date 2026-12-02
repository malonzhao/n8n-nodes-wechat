# Design

## Context

动机见 proposal.md - Why，行为契约见：

- `specs/official-account/material/spec.md`
- `specs/wechat-work/app-message/spec.md`

与实现相关的现状：

- `utils/Helpers.ts` 的 `buildUploadOptions` 先取二进制数据的 `fileExtension`，没有时用 `mime-types` 的 `extension(contentType)` 推断。得到扩展名后，从文件名中去掉第一处 `.<扩展名>`，再在末尾拼上 `.<扩展名>`。公众号 v1（`GenericFunctions.ts`）、公众号 v2 与企业微信（`utils/WechatExecutor.ts`）都调用它。
- n8n 2.49.9 的 `prepareBinaryData`：文件名带扩展名时，`fileExtension` 取文件名的扩展名；不带时用 `mime-types` 的 `extension(mimeType)` 推断。所以 `song.mp3` 得到 `mp3`，`speech` 加 `audio/mpeg` 得到 `mpga`。
- `mime-types` 中 `audio/mpeg` 的扩展名列表为 `mpga, mp2, mp2a, mp3, m2a, m3a`，首选 `mpga`；`mpga` 不属于其他任何 MIME 类型。此前的 `mime@4` 结果相同。
- 微信接受的格式：
  - 公众号临时素材语音为 AMR、MP3；
  - 公众号永久素材语音为 MP3、WMA、WAV、AMR；
  - 企业微信语音只接受 AMR，文件类型不限格式。

## Goals / Non-Goals

**Goals:**

- 不论扩展名来自 n8n 还是本节点推断，`audio/mpeg` 的二进制都以 `.mp3` 上传。
- 其他扩展名的补全结果、`buildUploadOptions` 的签名与其余拼接逻辑都不变。

**Non-Goals:**

- 不按微信各类型接受的格式表校验或改写扩展名。
- 不调整文件名拼接中的其他既有行为，例如只替换第一处 `.<扩展名>`、没有文件名时得到 `undefined.<扩展名>`。

## Decisions

### D1：按最终要补的扩展名改写，`mpga` 改为 `mp3`

扩展名确定之后（无论来自 `fileExtension` 还是推断），如果是 `mpga`，就改用 `mp3`。改写表作为 `utils/Helpers.ts` 内部的模块常量，只有 `mpga → mp3` 一项，不导出。

理由：

- 两种来源得到的都是 `mpga`，在最终扩展名上改写一次就能同时覆盖。
- `mpga` 只对应 `audio/mpeg`，按扩展名匹配不会误伤其他类型；`mp3` 本就在 `audio/mpeg` 的扩展名列表中，不会改变 MIME 语义。

考虑过的备选：

- **按 MIME 类型改写首选扩展名，只作用于推断分支**：覆盖不到 n8n 已经设为 `mpga` 的情况，TTS 场景仍然失败。
- **按 MIME 类型把 `audio/mpeg` 的扩展名一律设为 `mp3`**：会把用户明确的 `mp2` 等扩展名也改成 `mp3`。
- **按微信各类型接受的格式表挑选扩展名**：要维护每个接口的格式表，范围远超这个问题。
- **更换 MIME 库**：`mime` 与 `mime-types` 的结果相同，换库不解决问题。

### D2：文件名本身以 `.mpga` 结尾时不改写

文件名（不区分大小写）以 `.mpga` 结尾时，视为用户有意命名，保持原扩展名，上传文件名不变。原有拼接按区分大小写的 `.<扩展名>` 查找，`CLIP.MPGA` 配 `mpga` 会得到 `CLIP.MPGA.mpga`，所以这种情况改用文件名自身的后缀（如 `MPGA`）作为扩展名，拼接后文件名不变，拼接逻辑本身不用改。否则按 D1 改写为 `mp3`，再走原有的拼接逻辑：

- 文件名为 `speech`、扩展名为 `mpga` 时，上传 `speech.mp3`；
- 文件名为 `speech.mp3`、扩展名为 `mpga` 时，拼接逻辑先去掉 `.mp3` 再补上，结果仍为 `speech.mp3`，不会变成 `speech.mp3.mpga`。

备选：一律改写。文件名为 `clip.mpga` 时会得到 `clip.mpga.mp3`，既不符合用户的命名，也不比原来更好。

### D3：登记为 v1 共享层缺陷修复

依据 `official-account/credentials`「节点版本划分」的例外条款：公众号 v1 以语音类型上传这类 MP3，按现有配置必然返回 40005。在 README「节点版本」的 v1 修复清单中加一条，写明现象、修复后的文件名，以及升级后不需要修改工作流。

### D4：测试辅助函数只做向后兼容的扩展

`test/helpers/fakeExecuteFunctions.ts` 的 `binaryItem` 在 `meta` 中增加可选的 `fileExtension`，未传入时与现在一致，现有用例不用修改。

## Risks / Trade-offs

- [企业微信文件消息的接收方原先看到 `voice.mpga`，改后看到 `voice.mp3`] → 这是修正，`mp3` 是这类文件通行的扩展名。
- [旧版 n8n 生成 `fileExtension` 的方式可能不同] → D1 只看最终扩展名，与来源无关。
- [`mime-db` 将来把 `audio/mpeg` 的首选扩展名改成 `mp3`] → 改写表不再生效，但也没有副作用。
- [扩展名写成大写的 `MPGA`] → n8n 与 `mime-types` 都只产生小写，不处理。

## Migration Plan

- 合并后按 `fix` 自动发补丁版，用户更新社区包即可，不需要修改工作流。
- 回滚：revert 本次提交。
