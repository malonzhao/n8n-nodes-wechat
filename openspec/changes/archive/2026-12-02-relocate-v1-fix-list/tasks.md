# Tasks

## 1. 公众号文档承接修复清单（spec: official-account/credentials「节点版本划分」）

- [x] 1.1 在 `docs/official-account.md` 的「v2 与 v1 的差异」下新增子节「v1 的共享层缺陷修复」，放在现有差异列表之后。开头一句说明 v1 执行路径冻结、只做经立项的共享层缺陷修复、升级社区包后对 v1 同样生效；随后把 `git show 54f5fc6^:README.md` 中「节点版本」一章的 8 项修复按原文搬入，不增删、不改写条目。
  - 验证：逐项对照 `git show 54f5fc6^:README.md`，8 项都在且文字一致；文中提到的操作名与参数显示名仍与节点界面一致。
- [x] 1.2 把同一文件中「清单见 README 的[节点版本](../README.md#节点版本)」一句改为指向新子节的页内链接；保留其后「回退到不含 v2 的旧版本 npm 包」的提示。
  - 验证：`grep -rn "README.md#节点版本\|README.md#兼容性" README.md docs CLAUDE.md` 无结果；新链接的锚点与子节标题按 GitHub 规则生成的锚点一致。
- [x] 1.3 用 `npx prettier --write docs/official-account.md` 格式化。
  - 验证：`npx prettier --check docs/official-account.md` 通过；文件内其余页内链接与指向 README 的链接仍然有效。

## 2. README 补充运行环境要求

- [x] 2.1 在 `README.md` 的「安装」中补一句运行所需的 Node.js 版本，取值与 `package.json` 的 `engines.node` 一致；不新增章节，不改顶部导航。
  - 验证：`grep -n "^## " README.md` 的章节仍是功能概览、安装、凭证、使用要点、相关资源、许可证与支持；句中版本号与 `node -p "require('./package.json').engines.node"` 的输出一致；`npx prettier --check README.md` 通过。

## 3. CLAUDE.md 与现状对齐

- [x] 3.1 「文档」一节：README 固定章节去掉「节点版本」「兼容性」；删除「节点版本」的写法规定，补一条「安装」写安装方式与运行所需的 Node.js 版本；更新触发条件中，「新增节点版本或 v1 共享层缺陷修复」改为「新增节点版本」，「Node.js 或 `n8n-workflow` 的版本要求变化」改为「运行所需的 Node.js 版本变化」。
  - 验证：`grep -n "节点版本\|兼容性" CLAUDE.md` 中不再有指向 README 章节的规定；固定章节清单与 2.1 中 `grep -n "^## " README.md` 的结果一致。
- [x] 3.2 「兼容与依赖」一节：v1 冻结例外的登记位置由 README「节点版本」改为 `docs/official-account.md` 的「v1 的共享层缺陷修复」。
  - 验证：这句话与 delta spec 中「节点版本划分」的登记位置逐字一致。
- [x] 3.3 「验收」一节补一条开发所需的 Node.js 版本及原因（开发工具链 `@n8n/node-cli` 与 `npm run dev` 启动的 n8n 的要求），取值与 `.github/workflows/ci.yml` 的 `node-version` 一致。
  - 验证：版本号与 `grep -n "node-version" .github/workflows/*.yml` 的输出一致。
- [x] 3.4 修正两处与仓库不符的描述：「结构」中 `docs/` 的说明由「两组节点」改为覆盖三组节点；「节点实现」的分页一条，分别写明企业微信复用 `actions/customer/pagination.ts` 的 `pageProperties`、`readPageParams`、`cursorPagination`，公众号复用自己的 `actions/pagination.ts` 的 `returnAllProperty`、`hideWhenReturnAll`。
  - 验证：`ls docs` 为三个文件；`grep -n "^export" nodes/WechatWork/actions/customer/pagination.ts nodes/WechatOfficialAccount/actions/pagination.ts` 的导出名与文中一致。
- [x] 3.5 用 `npx prettier --write CLAUDE.md` 格式化。
  - 验证：`npx prettier --check CLAUDE.md` 通过；`git diff CLAUDE.md` 只涉及 3.1–3.4 列出的行。

## 4. 整体验收

- [x] 4.1 `openspec validate relocate-v1-fix-list --strict` 通过。
- [x] 4.2 `git diff --stat main` 只包含 `README.md`、`CLAUDE.md`、`docs/official-account.md` 与 `openspec/changes/relocate-v1-fix-list/`，没有 `nodes/`、`credentials/`、`utils/`、`test/` 下的改动。
- [x] 4.3 `npm run lint` 为 0 个错误且只有 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 通过，`CallbackParser` 的耗时用例偶发超时时用 `npx jest --runInBand` 复核。

## Workflow follow-up

- 评审通过后归档本变更，把 delta 合入 `openspec/specs/official-account/credentials/spec.md`。
- 归档后确认主 spec 的「节点版本划分」不再提到 README「节点版本」。
