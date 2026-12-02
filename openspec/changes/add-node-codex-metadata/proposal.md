# Proposal

## Why

本包面向中文用户，六个节点的显示名却是英文（Wechat OfficialAccount、Wechat Work、Wechat ClawBot 及各自的 Trigger）。n8n 节点面板的搜索只匹配节点显示名与节点元数据（codex）中的搜索别名，不匹配节点说明；本包没有提供节点元数据，所以用户输入「微信」「公众号」「企业微信」搜不到任何一个节点，只能记住英文名。

没有节点元数据还带来两个附带问题：节点不属于任何分类；节点设置面板的文档链接指向 npm 包页面，而不是本包按平台编写的文档。

## What Changes

- 为六个节点各提供一份节点元数据文件（codex），包含搜索别名、分类与文档链接。
- 搜索别名：
  - 公众号的两个节点：微信、公众号、weixin；
  - 企业微信的两个节点：微信、企业微信、wecom、weixin；
  - ClawBot 的两个节点：微信、weixin。
- 六个节点都归入 Communication 分类。
- 文档链接指向本包仓库 `docs/` 下对应平台的文档。
- 安装校验增加检查：以社区包方式安装后，每个节点的元数据文件都在。

不在本次范围：

- 修改节点的 `displayName`、`name`、图标或任何参数。
- 为凭证增加元数据；凭证已有各自的 `documentationUrl`。
- 提供明暗两套主题图标。

## Capabilities

### New Capabilities

- `node-discovery`：约定各节点在 n8n 节点面板中的可发现性，包括搜索别名、分类与文档链接，以及这些信息在以社区包方式安装后仍然有效。

### Modified Capabilities

（无）

## Impact

- 新增文件：`nodes/<NodeName>/` 下六个与节点文件同名的 `.node.json`。
- 脚本与测试：`scripts/verify-install.js` 及其测试增加元数据文件检查；`test/` 新增元数据内容的一致性用例。
- 约定：CLAUDE.md「结构」补充新增节点时同步添加元数据文件。
- 构建：`tsconfig.json` 已包含 `nodes/**/*.json`，`npm run build` 会把这些文件输出到 `dist`，不需要改构建配置；`package.json` 不变。
- 文档：不新增节点、资源或凭证，README 与 `docs/` 都不需要改。
- 影响节点在面板中的呈现，需要在本地 n8n 实测；节点行为、参数与已保存的工作流都不受影响，不新增依赖。
