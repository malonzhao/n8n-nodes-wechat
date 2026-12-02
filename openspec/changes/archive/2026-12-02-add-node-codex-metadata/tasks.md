# Tasks

## 1. 记录现状

- [x] 1.1 用 `npm run dev` 启动本地 n8n，在节点面板中依次搜索「微信」「公众号」「企业微信」「wecom」「weixin」「Wechat Work」，并打开任一节点设置面板的文档链接。
  - 验证：记录 n8n 版本、每个关键词的搜索结果，以及文档链接指向的地址，作为修改前的基线；前五个关键词预期搜不到本包的节点。

## 2. 元数据文件与一致性用例（spec: node-discovery「搜索别名」「节点分类」「文档链接」，design D1–D3、D5）

- [x] 2.1 在 `test/` 下先新增一致性用例，从 `package.json` 的 `n8n.nodes` 推出六个节点的源码路径，对每个节点断言：
  - 同目录存在同名的 `.node.json`；
  - `node` 等于 `n8n-nodes-wechat.<节点 name>`，节点 `name` 取自实例化后的节点描述；
  - `categories` 为 `["Communication"]`；
  - `alias` 与 spec「搜索别名」表格逐项一致，主节点与其 Trigger 的别名相同；
  - `resources.primaryDocumentation` 与 `resources.credentialDocumentation` 各有一条，地址指向仓库 `docs/` 下对应平台的文件、不含 `#`，且该文件在仓库中存在。
  - 验证：新增文件前运行该用例，六个节点都因文件不存在而失败，记录输出。
- [x] 2.2 在 `nodes/WechatOfficialAccount/`、`nodes/WechatWork/`、`nodes/WechatClawBot/` 下为六个节点各新增一份 `.node.json`，字段固定为 `node`、`nodeVersion`、`codexVersion`、`categories`、`resources`、`alias`，仓库地址取自 `package.json` 的 `homepage`。用 `npx prettier --write` 格式化这六个文件。
  - 验证：2.1 的用例全部通过；`npm run lint` 为 0 个错误且没有新增警告类型，lint 对这些文件有要求时按规则调整内容，不新增豁免。
- [x] 2.3 `npm run build` 后确认六份文件都输出到 `dist` 的对应目录。
  - 验证：`find dist -name "*.node.json" | sort` 列出六个文件，路径与 `package.json` 中登记的节点文件一一对应；`npm pack --dry-run` 的文件清单包含它们。

## 3. 安装校验（spec: node-discovery「安装后元数据仍然有效」，design D4）

- [x] 3.1 在 `test/scripts/verify-install.test.ts` 先新增用例：安装目录中某个节点缺少 `.node.json`，或文件里没有 `resources` 对象时，校验结果为失败并指出该节点；六个文件齐全时通过。
  - 验证：改脚本前运行 `npx jest test/scripts/verify-install.test.ts`，新增的两个失败场景用例不通过，记录输出。
- [x] 3.2 修改 `scripts/verify-install.js`：在安装后的包目录中，对 `package.json` 登记的每个节点检查同名 `.node.json` 存在、可解析且含 `resources` 对象；失败信息写明节点文件路径。凭证不检查。
  - 验证：3.1 的用例通过；`npm run build && node scripts/verify-install.js` 通过；临时把 `tsconfig.json` 的 `include` 去掉 `nodes/**/*.json` 后重新构建，安装校验失败并指出缺失的节点，随后还原 `tsconfig.json`，`git diff tsconfig.json` 为空。

## 4. 约定

- [x] 4.1 在 CLAUDE.md「结构」中补充：新增节点时在节点文件同目录添加同名的 `.node.json`，写明搜索别名、分类与文档链接，并同步 `node-discovery` spec 的别名表；目录示意中补上 `<NodeName>.node.json`。用 `npx prettier --write CLAUDE.md` 格式化。
  - 验证：`git diff CLAUDE.md` 只涉及「结构」一节；文中的文件名与 2.2 新增的文件一致。

## 5. 本地 n8n 实测

- [x] 5.1 重新 `npm run dev`（节点描述相关的改动需要重启），重复 1.1 的搜索与文档链接操作。
  - 验证：「微信」「weixin」列出全部六个节点；「公众号」列出公众号的两个节点；「企业微信」「wecom」列出企业微信的两个节点；「Wechat Work」的结果与基线一致；三个平台各取一个节点，文档链接分别打开对应平台的文档页面且页面存在。记录 n8n 版本、搜索结果与链接地址，并记录分类在本地开发加载方式下的实际呈现。
- [x] 5.2 打开一个修改前保存的、包含本包节点的工作流并执行一次。
  - 验证：节点正常加载与执行，参数没有变化。

## 6. 整体验收

- [x] 6.1 `openspec validate add-node-codex-metadata --strict` 通过。
- [x] 6.2 `git diff --stat main` 只包含六个 `.node.json`、`scripts/verify-install.js`、`test/` 下的两处用例、CLAUDE.md 与本变更目录；`package.json`、`tsconfig.json` 与任何 `.ts` 源码都没有改动。
- [x] 6.3 `npm run lint` 为 0 个错误且只有 `icon-prefer-themed-variants` 警告；`npx tsc --noEmit` 通过；`npm test` 通过，`CallbackParser` 的耗时用例偶发超时时用 `npx jest --runInBand` 复核；`npm run build` 后 `node scripts/verify-install.js` 通过。

## Workflow follow-up

- 评审通过后归档本变更，生成主 spec `openspec/specs/node-discovery/spec.md`，确认其中的 Purpose 不是占位文字。
- 发布后在以社区包方式安装的 n8n 中再确认一次搜索别名与文档链接。
