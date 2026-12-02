# Proposal

## Why

从 1.0.5 起，上传二进制时用 `mime` v4 按 MIME 类型补全扩展名。`mime` v4 是纯 ESM 包，而编译产物通过 `require("mime")` 加载它，只有默认启用 require(esm) 的 Node.js（20.19+、22.12+）才能运行。本包声明支持 Node.js 20.15 及以上，但在 20.15–20.18 和 22.0–22.11 上，全部 6 个节点（公众号、企业微信、ClawBot 各自的主节点与 Trigger）都会因 `ERR_REQUIRE_ESM` 加载失败，4 个凭证不受影响。

其中 22.0–22.11 满足 n8n 1.100–1.12x 对 Node.js 的要求（`>=20.19 <=24.x`），用户能正常启动 n8n，却用不了本包。CI 只在 Node.js 24 上运行，安装校验也是在默认启用 require(esm) 的进程里加载节点，所以一直没发现这个问题。

## What Changes

- 运行时依赖 `mime`（^4.1.0）改为 CommonJS 的 `mime-types`（^3）。扩展名推断结果基本不变：
  - 对比 2523 个 MIME 类型，只有 `image/vnd.blockfact.facti` 一个冷门类型的结果不同（`mime` 推断为 `facti`，`mime-types` 不补扩展名），`image/jpeg` 仍推断为 `jpg`；
  - 已排除的替代品：`mime@3` 与 `mime-types@2` 会把 `image/jpeg` 推断为 `jpeg`，分别有 66 处和 58 处结果不同。
- 新增开发依赖 `@types/mime-types`，因为 `mime-types` 不自带类型声明。
- 删除 `jest.config.js` 中专为转换 ESM 版 `mime` 而写的 transform 规则和 `transformIgnorePatterns`，`.ts` 规则上的 `ignoreCodes` 保留。
- 安装校验脚本 `scripts/verify-install.js` 改为在禁用 require(esm) 的子进程中加载节点与凭证，打包与安装步骤不受影响。CI 现有的 `Verify install` 步骤和本地验收命令都会自动覆盖这项检查，以后再引入纯 ESM 运行时依赖，校验会直接失败。
- 公众号 v1 也使用这段上传逻辑，所以本次修复属于经立项的 v1 共享层缺陷修复（按现有配置必然失败），需要在 README「节点版本」中列出。
- `engines` 与 README「兼容性」保持「Node.js 20.15 及以上」不变，修复后这一声明才真正成立。

不在本次范围：

- tsconfig 的模块设置。本修复不依赖动态 `import()`，`module` 为 `commonjs` 或 `nodenext` 时都成立。
- 其他依赖的升级，以及 Node.js 版本声明的调整。
- 上传逻辑的其他行为，例如文件名的拼接方式。

## Capabilities

### New Capabilities

- `runtime-compatibility`：本包在声明支持的 Node.js 版本上的加载要求，以及防止引入不可加载依赖的回归检查。

### Modified Capabilities

- `wechat-work/app-message`：「上传临时素材」补充两个场景：`image/jpeg` 补全为 `jpg`，无法识别的 MIME 类型不补扩展名。这样扩展名推断的结果就固定成了契约。

## Impact

- 代码：`utils/Helpers.ts` 的 `buildUploadOptions` 改用 `mime-types` 推断扩展名，签名与语义不变。调用方有：
  - `nodes/WechatOfficialAccount/GenericFunctions.ts`（公众号 v1）；
  - `utils/WechatExecutor.ts`（公众号 v2 与企业微信）。

  ClawBot 的「发送媒体消息」自行读取二进制，不经过 `buildUploadOptions`，所以扩展名推断的改动不影响它；但 ClawBot 节点会经由共用执行器间接加载 `utils/Helpers.ts`，所以同样有加载失败的问题。

- 依赖：
  - `dependencies` 移除 `mime`，新增 `mime-types`；
  - `devDependencies` 新增 `@types/mime-types`；
  - 同步更新 `package-lock.json`。
- 配置与脚本：`jest.config.js`、`scripts/verify-install.js`。`.github/workflows/ci.yml` 不需要修改。
- 测试：
  - `test/utils/Helpers.test.ts` 补充两个用例：`image/jpeg` 推断为 `jpg`，无法识别的 MIME 不补扩展名；
  - 新增 `test/scripts/verify-install.test.ts`，覆盖加载子进程启动参数的构造。
- 文档：README「节点版本」新增一条 v1 共享层缺陷修复。`docs/wechat-work.md` 中「根据 MIME 类型补上扩展名」的描述仍然成立，不用改。
- 发布：提交主题以 `fix:` 开头，合并后发布流程自动发补丁版。已发布的 1.0.5–1.5.0 都受影响。
