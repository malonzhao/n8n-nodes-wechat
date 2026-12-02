# Design

## Context

动机见 proposal.md - Why。行为契约见：

- `specs/runtime-compatibility/spec.md`
- `specs/wechat-work/app-message/spec.md`（delta）

与实现相关的现状如下。

**依赖的加载方式**

- `utils/Helpers.ts` 在模块顶层写 `import mime from 'mime'`。`buildUploadOptions` 在二进制没有扩展名时执行 `mime.getExtension(contentType) || ''`。
- `main` 上 tsconfig 的 `module` 为 `nodenext`。`package.json` 没有 `type` 字段，所以产物是 CommonJS，这个 `import` 会编译成 `require("mime")`。
- 节点入口会经由 `GenericFunctions.ts`、`utils/WechatExecutor.ts`、被动回复的 `actions/response/index.ts` 等文件间接加载 Helpers，ClawBot 也经由共用执行器加载它。所以失败发生在 n8n `require` 节点文件的阶段，节点直接无法注册，并不是执行时才报错。

**测试与 CI 为什么测不出来**

- `jest.config.js` 让 ts-jest 把 `node_modules/mime` 的 ESM 源码转成 CommonJS（专门的 transform 规则加 `transformIgnorePatterns` 放行）。所以单元测试在任何 Node.js 版本上都能通过。
- CI 只在 Node.js 24 上运行，而 Node.js 24 默认启用 require(esm)。
- `scripts/verify-install.js` 先用 npm 打包并安装，再用 `process.execPath -e <加载脚本>` 启动子进程加载节点与凭证。子进程使用默认的 Node.js 参数，所以 require(esm) 是启用的。
- Node.js 24 自带的 npm 11 自身依赖纯 ESM 包（`http-proxy-agent`），也需要 require(esm) 才能运行。已实测：用 `NODE_OPTIONS=--no-experimental-require-module` 运行整个脚本时，`npm pack` 这一步就会崩溃。

**依赖树现状**：`form-data` 依赖 `mime-types@2.1.35`（附带 `mime-db@1.52.0`）。

## Goals / Non-Goals

**Goals:**

- `buildUploadOptions` 的签名、返回值和文件名拼接逻辑都不变，只更换扩展名推断的来源。
- 加载兼容性有自动化的防线：引入纯 ESM 运行时依赖时，本地验收与 CI 的安装校验都会失败。

**Non-Goals:**

- 不在 CI 中引入多 Node.js 版本矩阵，也不修改 `.github/workflows/ci.yml`。
- 不调整 tsconfig 的模块设置，也不依赖动态 `import()` 的编译语义。

## Decisions

### D1：用 `mime-types@^3` 替换 `mime@4`

改为命名导入 `import { extension } from 'mime-types'`，调用写成 `extension(contentType) || ''`。`extension` 在类型无法识别时返回 `false`，`|| ''` 会把它归一成空串，后面的拼接逻辑不用改。

理由：

- 它是 CommonJS 包，`engines` 为 `>=18`，覆盖本包声明的 `>=20.15`。
- 推断结果与现在一致：对比 2523 个类型只有一处冷门差异，`image/jpeg` 仍为 `jpg`（数据见 proposal）。

考虑过的备选：

- **动态 `import('mime')`**：只有 `module` 为 `nodenext` 时（当前 main 正是如此），它才会保留为原生 `import()`；改回 `commonjs` 就会被编译成 `require`，问题悄悄复现。这个修复是否生效取决于 tsconfig 的模块设置。另外 ts-jest 会强制按 CommonJS 编译，单元测试走不到真实的加载路径。
- **`mime@3` 或 `mime-types@2`**：会把 `image/jpeg` 推断为 `jpeg`，分别有 66 处和 58 处结果不同，会改变上传的文件名。
- **在仓库内维护扩展名映射表**：覆盖面小，还要自己跟进 MIME 数据的更新。
- **只修改 `engines` 的声明**：受影响环境的用户仍然无法使用本包。

### D2：类型声明用 `@types/mime-types`，放在 `devDependencies`

`mime-types` 不自带类型声明。类型只在编译时使用，n8n 安装社区包时会剥离 `devDependencies`，不影响运行。

备选：在仓库里手写 `declare module 'mime-types'`。这要额外维护一个声明文件，还要确认它不进入 `dist/`，不如直接用社区维护的类型。

### D3：删除 jest 中为 `mime` 写的转换配置

`mime-types` 是 CommonJS 包，jest 可以直接加载。删除专门的 transform 规则和 `transformIgnorePatterns`（恢复 jest 默认值）。保留它们只会放行一个已经不存在的依赖，误导后来者。`.ts` 规则上用于忽略 TS151002 的 `ignoreCodes` 与本次无关，保留不动。

### D4：安装校验只在加载子进程中禁用 require(esm)

`scripts/verify-install.js` 启动加载子进程时，在 `-e` 之前加上 `--no-experimental-require-module`。npm 打包与安装照常进行。

- 启动参数的构造抽成一个导出函数，入参是允许的 Node.js 参数集合。脚本调用时传入 `process.allowedNodeEnvironmentFlags`。
- 当前 Node.js 支持这个参数时就加上；不支持时不加，并打印一行提示，说明本次未能禁用 require(esm)。
- 沿用 `scripts/update-version.js` 的写法：用 `module.exports` 导出函数，保留 `require.main === module` 入口。

理由：

- **只作用于加载子进程**：npm 11 自身依赖 require(esm)，用 `NODE_OPTIONS` 全局禁用会让 `npm pack` 崩溃（见 Context）。
- **已实测可行**：Node.js 24.19 与 22.23 都接受这个参数，`process.allowedNodeEnvironmentFlags` 也能检测到它。在 Node.js 24 上带这个参数逐个加载当前产物，6 个节点都报 `ERR_REQUIRE_ESM`，4 个凭证加载通过，与受影响 Node.js 上的表现一致。
- **只需要跑一次**：禁用后的加载条件比默认更严格，能在禁用时加载的代码，在默认环境下也一定能加载。
- **默认就生效**：CI 现有的 `Verify install` 步骤，以及项目约定的本地验收命令 `node scripts/verify-install.js`，都会自动覆盖这项检查，不会因为忘记加开关而漏检。

考虑过的备选：

- **CI 新增一步，用 `NODE_OPTIONS` 运行整个脚本**：在 Node.js 24 上 npm 会崩溃，不可行。
- **脚本加开关，CI 新增一步开启**：本地验收默认不覆盖，要记得手动加开关。
- **在矩阵中加入 Node.js 20.15、22.11**：每个版本都要把全流程跑一遍，CI 耗时成倍增加，而且只覆盖矩阵里列出的版本。

### D5：在 README 登记为 v1 共享层缺陷修复

依据 `official-account/credentials`「节点版本划分」中的例外条款：这个问题在受影响的 Node.js 上「按现有配置必然失败」。在 README「节点版本」的 v1 修复清单中加一条，写清现象、受影响的 Node.js 版本，以及升级后无需修改工作流。

## Risks / Trade-offs

- [`image/vnd.blockfact.facti` 原先补全为 `.facti`，改后不补扩展名] → 这是个冷门类型，影响可以忽略，不做特殊处理。
- [`mime-db` 升级后，个别类型的推断结果可能变化] → 开发与 CI 由锁文件固定实际版本。用户安装社区包时不使用锁文件，`mime-db` 会在 `mime-types` 声明的 `^1.54.0` 范围内浮动，原先的 `mime@^4` 同样存在这种浮动。`image/jpeg` 补全为 `jpg` 和无法识别时不补扩展名这两条契约由单元测试守护。
- [依赖树中同时存在 `mime-types` 2.x（来自 `form-data`）和 3.x] → npm 会分别安装，两者互不影响。安装体积多出一份 `mime-db`，同时去掉了 `mime`，总体积变化不大。
- [未来的 Node.js 不再接受 `--no-experimental-require-module`] → 脚本检测到后不加这个参数，并打印提示。校验仍能运行，只是不再模拟旧版本。看到提示时，先评估 `engines` 是否仍包含不支持 require(esm) 的版本，再决定改用多版本矩阵，还是移除这段逻辑。
- [安装校验的加载条件变得更严格] → 只会多报出真实存在的问题。如果将来 `engines` 提升到 20.19 与 22.12 以上，可以移除这项限制。

## Migration Plan

- 合并到 main 后，发布流程按 `fix` 自动发补丁版。用户在 n8n 中更新社区包即可，不需要修改工作流。
- 回滚：revert 本次提交即可恢复为 `mime@4`。已发布的版本需要再发一个版本才能回退。
