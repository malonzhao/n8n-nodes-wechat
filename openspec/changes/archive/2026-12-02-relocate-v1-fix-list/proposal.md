# Proposal

## Why

README 的「节点版本」「兼容性」两章已被删除，以保持 README 作为项目简介的定位，但依赖这两章的约定没有同步调整，留下三处失真：

- `official-account/credentials` 的「节点版本划分」仍用 MUST 要求 v1 共享层缺陷修复「在 README『节点版本』中逐项列出」，这条契约现在无法满足；
- 原有 8 项 v1 共享层缺陷修复的清单在 README 与 `docs/` 中都查不到，`docs/official-account.md` 指向 `README.md#节点版本` 的链接失效；
- 运行所需的 Node.js 版本只剩 README 徽章与 `package.json` 的 `engines`，开发所需的 Node.js 版本没有任何出处；CLAUDE.md 仍有多处规则指向已删除的章节。

下一次 v1 共享层缺陷修复立项时，实施者按现有约定找不到登记位置，所以在继续其他工作之前先把登记位置定下来。

## What Changes

- v1 共享层缺陷修复的登记位置由 README「节点版本」改为 `docs/official-account.md`「v2 与 v1 的差异」下新增的子节「v1 的共享层缺陷修复」，修复的准入条件不变。
- 把被删除的 8 项修复清单按原文搬入该子节，失效链接改为指向它的页内链接。
- README「安装」补一句运行所需的 Node.js 版本，不新增章节。
- CLAUDE.md 同步为现状：
  - README 固定章节去掉「节点版本」「兼容性」，删除「节点版本」的写法规定；
  - README 更新触发条件中，v1 共享层缺陷修复改为只更新 `docs/`，版本要求一项收窄为运行所需的 Node.js 版本；
  - v1 冻结例外的登记位置改为公众号文档；
  - 「验收」补充开发所需的 Node.js 版本；
  - 顺带修正两处与仓库不符的描述：`docs/` 实际覆盖三组节点；分页复用路径补上公众号自己的 `actions/pagination.ts`。

不在本次范围：

- 恢复 README 的「节点版本」「兼容性」章节。
- 调整 v1 冻结范围或共享层缺陷修复的准入条件。
- 补齐公众号各操作在 `docs/` 中的条目、新增 CONTRIBUTING.md。
- 修改任何节点、凭证、工具代码与测试。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `official-account/credentials`：「节点版本划分」中，经立项的 v1 共享层缺陷修复的登记位置由 README「节点版本」改为公众号文档的「v1 的共享层缺陷修复」。

## Impact

- 规范：`openspec/specs/official-account/credentials/spec.md` 的「节点版本划分」。
- 文档：`docs/official-account.md` 新增子节并修复链接；`README.md` 的「安装」新增一句。
- 约定：`CLAUDE.md` 的「验收」「结构」「节点实现」「文档」「兼容与依赖」各有一到数行调整。
- 代码、测试、依赖与节点行为都不变，不需要在本地 n8n 实测。
