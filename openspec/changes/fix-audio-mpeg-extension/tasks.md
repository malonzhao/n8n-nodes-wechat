# Tasks

## 1. 扩展名改写与单元测试（spec: official-account/material、wechat-work/app-message，design D1、D2、D4）

- [x] 1.1 `test/helpers/fakeExecuteFunctions.ts` 的 `binaryItem` 在 `meta` 中增加可选的 `fileExtension`，传入时写入二进制数据，未传入时与现在一致。
  - 验证：`npx jest test/utils test/nodes` 全部通过，现有用例不做修改。
- [x] 1.2 在 `test/utils/Helpers.test.ts` 的 `buildUploadOptions` 中先新增用例，再改实现。用例与预期的 multipart 文件名：
  - 文件名 `voice`、MIME `audio/mpeg`、没有 `fileExtension` → `voice.mp3`；
  - 文件名 `speech`、MIME `audio/mpeg`、`fileExtension` 为 `mpga` → `speech.mp3`；
  - 文件名 `speech.mp3`、`fileExtension` 为 `mpga` → `speech.mp3`；
  - 文件名 `clip.mpga`、`fileExtension` 为 `mpga` → `clip.mpga`；
  - 文件名 `CLIP.MPGA`、`fileExtension` 为 `mpga` → `CLIP.MPGA`。
  - 断言精确到引号与换行，例如 `filename="voice.mp3"\r\n`，并断言不含 `.mpga"`。
  - 验证：改实现之前运行 `npx jest test/utils/Helpers.test.ts`，前三个与 `CLIP.MPGA` 失败（原有拼接区分大小写，得到 `CLIP.MPGA.mpga`），只有 `clip.mpga` 通过，记录输出。
- [x] 1.3 按 design D1、D2 修改 `utils/Helpers.ts`：
  - 新增模块内常量，只含 `mpga → mp3` 一项；
  - 确定扩展名后，扩展名在表中时：文件名（不区分大小写）以 `.<原扩展名>` 结尾，就改用文件名自身的后缀，使拼接后文件名不变；否则改用表中的扩展名；
  - 其余拼接逻辑与 `buildUploadOptions` 的签名不变。
  - 验证：
    - 1.2 的用例全部通过；
    - 现有的 `image/png`、`application/pdf`、`image/jpeg`、`application/x-unknown` 用例，以及公众号 v1、企业微信 media 的相关用例，不修改也能通过；
    - `git diff utils/Helpers.ts` 只涉及常量与扩展名的确定。

## 2. 文档（design D3）

- [x] 2.1 在 README「节点版本」的 v1 共享层缺陷修复清单中新增一条，写明：
  - 此前 MIME 为 `audio/mpeg`、文件名没有扩展名的 MP3，以 `.mpga` 上传，公众号返回 40005；
  - 现已改为 `.mp3`，v1 同样生效；
  - 升级社区包后不需要修改工作流。
  - 验证：`npx prettier --write README.md` 后内容不变，README 的标题与锚点没有变化。
- [x] 2.2 `docs/wechat-work.md`「素材管理」中「二进制字段」一条，补充 MP3 的说明：MIME 为 `audio/mpeg` 时补为 `.mp3`，并说明企业微信「语音」只接受 AMR。
  - 验证：`npx prettier --write docs/wechat-work.md` 后内容不变；措辞与 1.3 的实现一致。

## 3. 集成验收

- [x] 3.1 全量运行 `npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`，记录输出。
  - 并发运行时，如果只有 `test/utils/CallbackParser.test.ts` 中以 400 ms 为阈值的性能用例失败，就用 `npm test -- --runInBand` 复核。
  - 验证：lint 与 tsc 无错误，测试全部通过。
- [x] 3.2 更新 `.tmp/regression/esm-mime/run.js` 与 `.tmp/regression/README.md`，复用「公众号临时素材扩展名补全回归」「企业微信临时素材扩展名补全回归」两个工作流（同名更新，不删除），新增：
  - 由「转为文件」节点生成的二进制：文件名 `speech`、MIME `audio/mpeg`，执行后确认它的 `fileExtension` 为 `mpga`；
  - 公众号 v1 以语音类型上传 MIME 为 `audio/mpeg` 的 MP3。v1 只处理第 0 个 item，所以单独接一个只输出这一项的节点。
  - 验证：`npm run dev` 后在本地 n8n（`http://localhost:5678`）执行 `run.js`：
    - 公众号 v2 的「语音 MP3(audio/mpeg)」与「转为文件」生成的 MP3 上传成功，不再返回 40005；
    - 公众号 v1 的语音 MP3 上传成功；
    - 企业微信下载文件名分别为 `voice.mp3` 与 `speech.mp3`；
    - 其余用例（JPEG、PNG、AMR、MP4、缩略图、PDF、无法识别的 MIME）的结果与上一轮实测一致。
- [ ] 3.3 在分支 `fix/audio-mpeg-extension` 上提交，主题以 `fix:` 开头。推送前先征得用户确认，再创建 PR。PR 描述写明三项：复现方式（40005 与 `voice.mpga`）、改写规则与边界、本地实测结果。
  - 验证：PR 描述包含这三项，PR 的 CI 全部通过。

## Workflow follow-up

- PR 合并后归档本 change，确认 `official-account/material` 新增的需求与 `wechat-work/app-message` 新增的场景已同步到 `openspec/specs/`。
