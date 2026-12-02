# Tasks

## 1. 上传前校验二进制字段

- [x] 1.1 在 `utils/WechatExecutor.ts` 新增导出 `BINARY_FIELD_LABEL` 与 `assertUploadBinary(ctx, options, itemIndex)`，`execute` 在 `request(ctx, toUploadSource(...))` 之前调用；`toUploadSource`、`buildUploadOptions`、`executeV1` 不改。验证：在 `test/utils/` 下新增执行器单测，覆盖字段名为空、字段不存在、字段存在、body 中没有二进制键四种情况，`npx jest test/utils` 通过
- [x] 1.2 在 `test/nodes/WechatOfficialAccount/material.test.ts` 补充 v2 场景：输入 item 没有二进制数据时报错含「二进制字段」与 `data`，且在凭证过期的情况下也没有发出任何请求；「二进制字段」与实际字段名不一致；开启「出错时继续」时 3 个 item 中第 2 个缺少二进制数据，只发出 2 次上传请求；v1 缺少二进制数据时报错与此前一致。验证：`npx jest test/nodes/WechatOfficialAccount/material.test.ts` 通过
- [x] 1.3 在 `test/nodes/WechatWork/media.test.ts` 补充「上传图片」缺少二进制数据时报错且不发请求，以及「上传临时素材」开启「出错时继续」时个别 item 缺失的场景。验证：`npx jest test/nodes/WechatWork/media.test.ts` 通过
- [x] 1.4 在 `docs/wechat-work.md`「素材管理」的「二进制字段」说明中补充字段不存在时的报错与处理；在 `docs/official-account.md` 新增「素材管理」章节，写明「二进制字段」、扩展名补全规则与缺失时的报错。验证：`npx prettier --write` 后，两个文件的内部链接与锚点都可以跳转

## 2. 公众号上传失败的排查提示

- [x] 2.1 在 `nodes/WechatOfficialAccount/GenericFunctions.ts` 的 `ERRCODE_HINTS` 中，以 `resource: 'material'` 登记 40004、40005、40006、40009、40010、40011、40012、40113、40137、41005、44001、45001、45007 的提示。文案按 design 第 4 节的来源与取舍编写，提到参数时用与界面一致的显示名。验证：2.2 的测试通过
- [x] 2.2 在 `material.test.ts` 中覆盖：「上传图文消息图片」返回 40137 时的 description 提到 jpg、png；「上传永久素材」返回 40113；开启「出错时继续」时第 2 个 item 返回 40137，输出的 `description` 为对应提示；「通用接口」返回 40005 时不附带上传提示；v1 收到 40137 时原样输出。在公众号的显示名一致性测试中加入 `ERRCODE_HINTS` 的参数标签检查。验证：`npx jest test/nodes/WechatOfficialAccount` 通过
- [x] 2.3 补充 issue #11 的回归用例：v2「上传图文消息图片」处理 3 个各带不同文件的 item，按顺序发出 3 次请求，每次的文件与对应 item 一致，输出带 `pairedItem`。验证：`npx jest test/nodes/WechatOfficialAccount/material.test.ts` 通过
- [x] 2.4 更新 `docs/official-account.md`：「v2 与 v1 的差异」中的错误判定说明补上「素材管理」上传类提示；「素材管理」章节加入上传失败的常见 errcode 与排查方法。验证：`npx prettier --write` 后，文档中的 errcode 与 `ERRCODE_HINTS` 中登记的一致

## 3. 企业微信上传失败的排查提示

- [x] 3.1 在 `nodes/WechatWork/GenericFunctions.ts` 的 `ERRCODE_HINTS` 中，以 `resource: 'media'` 登记 40004、40005、40006、40009、40011、40123、41090、44001、45001、45007、301016、301017 的提示，文案按企业微信官方含义编写，不登记 40137。验证：3.2 的测试通过
- [x] 3.2 在 `media.test.ts` 中覆盖：「上传临时素材」返回 301017 时的 description 提到 AMR，以及 MP3 改用文件类型；返回 40137 时的 description 不含公众号的图片格式提示；开启「出错时继续」时第 2 个 item「上传图片」返回 40009，输出的 `description` 为对应提示。在企业微信的显示名一致性测试中加入 `ERRCODE_HINTS` 的参数标签检查。验证：`npx jest test/nodes/WechatWork` 通过
- [x] 3.3 在 `docs/wechat-work.md`「素材管理」中加入上传失败的常见 errcode 与排查方法。验证：`npx prettier --write` 后，文档中的 errcode 与 `ERRCODE_HINTS` 中登记的一致

## 4. 更正旧操作名

- [x] 4.1 把 README「节点版本」中「上传文件名」一条的「新增永久素材」改为「上传永久素材」，然后执行 `npx prettier --write README.md`。主 spec 中的旧名由本变更的 MODIFIED 增量在归档时同步。验证：归档前，`grep -rn "新增永久素材" --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.tmp --exclude-dir=openspec .` 无输出；归档后，同一命令去掉 `--exclude-dir=openspec` 时，只在 `openspec/changes/archive` 中有匹配

## 5. 集成验收

- [x] 5.1 运行 `npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`，全部通过
- [x] 5.2 用 `npm run dev` 启动本地 n8n 实测公众号。扩展回归工作流「公众号批量上传图文消息图片回归」与 `.tmp/regression/issue-11/run.js`：混入非图片文件的分支输出的 `description` 为 40137 的提示，新增缺少二进制数据的 item 输出指明「二进制字段」的错误，其余 item 正常上传。验证：脚本输出符合预期，并在 `.tmp/regression/README.md` 中更新预期结果
- [x] 5.3 在本地 n8n 实测企业微信「素材管理」：以语音类型上传 MP3 得到 301017 的提示，缺少二进制数据时报错指明「二进制字段」。验证：记录执行 ID 与输出，工作流按回归约定保留并登记到 `.tmp/regression/README.md`

## Workflow follow-up

- 提交前对照本清单逐项自查。提交信息用一行主题加一段正文，写明背景、范围、验证步骤，并关联本变更与 issue #4、#11。
- 推送分支与创建 PR 前先征得确认。
- 合并后归档本变更，并同步主 spec。
