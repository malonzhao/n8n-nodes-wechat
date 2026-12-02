# Tasks

## 1. 安装校验禁用 require(esm)（spec: runtime-compatibility，design D4）

- [x] 1.1 修改 `scripts/verify-install.js`：
  - 抽出一个导出函数，入参为允许的 Node.js 参数集合，返回加载子进程的启动参数。集合中有 `--no-experimental-require-module` 时，把它放在 `-e` 之前；没有时不加，并打印一行提示，说明本次未能禁用 require(esm)。
  - `loadEntries` 改用这个函数，传入 `process.allowedNodeEnvironmentFlags`。
  - 打包与安装步骤不动。
  - 沿用 `scripts/update-version.js` 的写法：`module.exports` 导出，保留 `require.main === module` 入口。
  - 验证：`git diff scripts/verify-install.js` 只涉及启动参数的构造与导出。
- [x] 1.2 新增 `test/scripts/verify-install.test.ts`，覆盖两种情况：
  - 参数集合包含该参数时，它出现在 `-e` 之前；
  - 不包含时，返回的参数里没有它，且会打印提示。
  - 验证：`npx jest test/scripts/verify-install.test.ts` 通过。
- [x] 1.3 在仍使用 `mime` 的当前代码上，先执行 `npm run build`，再运行 `node scripts/verify-install.js`（不设置 `NODE_OPTIONS`），记录基线结果。这一步证明安装校验能拦下这类问题。
  - 验证：打包与安装正常完成；脚本退出码不为 0，6 个节点都「加载失败」，原因都是 `ERR_REQUIRE_ESM`；4 个凭证「加载通过」。

## 2. 替换依赖（spec: wechat-work/app-message，design D1、D2、D3）

- [x] 2.1 执行 `npm uninstall mime`、`npm install mime-types@^3`、`npm install -D @types/mime-types`，同步更新 `package.json` 与 `package-lock.json`。`form-data` 保持在 `dependencies`，`engines` 不变。
  - 验证：`package.json` 的 `dependencies` 中没有 `mime`，有 `mime-types` 3.x；`devDependencies` 中有 `@types/mime-types`；`npm ci --ignore-scripts` 成功。
- [x] 2.2 `utils/Helpers.ts` 改为 `import { extension } from 'mime-types'`，推断扩展名的语句改为 `extension(contentType) || ''`，其余逻辑不动。
  - 验证：`npx tsc --noEmit` 通过；`git diff utils/Helpers.ts` 只改了导入和这一行。
- [x] 2.3 删除 `jest.config.js` 中为 `node_modules/mime` 写的 transform 规则和 `transformIgnorePatterns`。`.ts` 规则上的 `ignoreCodes: [151002]` 保留。
  - 验证：`npm test -- --runInBand` 全部通过，输出中没有 TS151002 提示。
- [x] 2.4 在 `test/utils/Helpers.test.ts` 的 `buildUploadOptions` 中新增两个用例，对应 spec 的两个新场景：
  - 文件名 `photo`、MIME 类型 `image/jpeg` 时，multipart 中的文件名为 `photo.jpg`；
  - 文件名 `photo`、MIME 类型 `application/x-unknown` 时，文件名仍为 `photo`。
  - 验证：两个用例通过；现有的 `image/png`、`application/pdf` 用例，以及公众号 v1、企业微信 media 的相关用例不需要修改就能通过。
- [x] 2.5 执行 `npm run build`，再运行 `node scripts/verify-install.js`。
  - 验证：6 个节点与 4 个凭证全部「加载通过」，退出码为 0，输出中没有「未能禁用 require(esm)」的提示。

## 3. README 登记（design D5）

- [x] 3.1 在 README「节点版本」的 v1 共享层缺陷修复清单中新增一条，写明：
  - 此前在 Node.js 20.15–20.18、22.0–22.11 上，全部节点都无法加载（`ERR_REQUIRE_ESM`）；
  - 现已修复，v1 同样生效；
  - 升级社区包后不需要修改工作流。
  - 验证：执行 `npx prettier --write README.md` 后内容不变；README 的标题与锚点没有变化。

## 4. 集成验收

- [x] 4.1 全量运行 `npm run lint`（0 个错误，只允许 `icon-prefer-themed-variants` 警告）、`npx tsc --noEmit`、`npm test`，记录输出。
  - 并发运行时，如果只有 `test/utils/CallbackParser.test.ts` 中以 400 ms 为阈值的性能用例失败，就用 `npm test -- --runInBand` 复核。
  - 验证：lint 与 tsc 无错误，测试全部通过。
- [x] 4.2 `npm run dev` 后在本地 n8n（`http://localhost:5678`）实测：用测试公众号的 v2 节点「上传临时素材」上传一个文件名没有扩展名的 JPEG 二进制，再用「获取临时素材」下载这个 media_id。
  - 验证：上传成功并返回 media_id；下载得到的二进制文件名以 `.jpg` 结尾。
- [x] 4.3 在分支 `fix/require-esm-mime` 上提交，主题以 `fix:` 开头。PR 描述写明三项：复现方式（含 1.3 的基线结果）、扩展名推断的对比数据、本地实测结果。
  - 验证：PR 描述包含这三项；PR 的 CI 全部通过，其中 `Verify install` 步骤已在禁用 require(esm) 的条件下加载。

## Workflow follow-up

- PR 合并后归档本 change，确认 `runtime-compatibility` 已新建，`wechat-work/app-message` 已同步到 `openspec/specs/`。
