# Design

## Context

以下结论来自本地 n8n 2.49.9 的源码与一次临时目录中的构建试验，实施时仍要在界面上确认：

- 节点加载器对每个节点读取同目录下与节点文件同名的 `.node.json`，取其中的 `categories`、`subcategories`、`alias` 与 `resources`；社区包与本地开发加载的包都走这段逻辑。
- 读取时直接解构 `resources` 下的两个字段，文件里没有 `resources` 对象会抛错，加载器随即丢弃整份元数据，只记一条 debug 日志。
- 节点描述里也可以内联 `codex`，但以本地开发方式（`npm run dev`）加载时这个内联值被忽略，只读文件。
- 编辑器的节点搜索只用两个字段：节点显示名与 `codex.alias`，逐字符匹配，不区分大小写，中文可以匹配。Trigger 节点会自动把自己的显示名并入别名。
- 节点设置面板的文档链接：节点描述有以 `http` 开头的 `documentationUrl` 时用它，否则用元数据中第一条 `primaryDocumentation` 的地址并在末尾拼接 `?utm_…` 参数，两者都没有时社区节点指向 npm 包页面。本包的节点描述都没有 `documentationUrl`。
- `tsconfig.json` 的 `include` 含 `nodes/**/*.json` 且开启了 `resolveJsonModule`，`tsc` 会把 `.node.json` 原样输出到 `dist` 的对应目录；`n8n-node build` 的静态文件复制只处理图片，不处理这些文件。

## Goals / Non-Goals

**Goals:**

- 本地开发加载与社区包安装两种方式下，搜索别名、分类与文档链接都生效。
- 元数据文件遗漏或没有进入发布包时，自动化检查能发现。

**Non-Goals:**

- 提高节点在搜索结果中的排序。
- 兼容不读取节点元数据文件的 n8n 版本；在那些版本上节点照常可用，只是没有别名与分类。

## Decisions

### D1 用 `.node.json` 文件，不用节点描述内联的 `codex`

内联写法在 `npm run dev` 下不生效，本地实测就看不到效果；文件写法在两种加载方式下一致，也是 n8n 文档描述的做法。

### D2 每份文件都带 `resources` 对象

`resources` 缺失会让整份元数据被静默丢弃。每份文件固定包含 `node`、`nodeVersion`、`codexVersion`、`categories`、`resources`、`alias` 六个字段，一致性用例逐项检查。

### D3 文档链接不带锚点

编辑器会在地址末尾直接拼接查询参数，地址里有 `#锚点` 时参数会落在锚点之后，锚点失效。链接只指到平台文档文件本身；`primaryDocumentation` 与 `credentialDocumentation` 都指向同一个文件，凭证说明在该文件的「凭证」一节。

### D4 用安装校验守住发布包

元数据文件是否进入 `dist` 取决于 `tsconfig.json` 的 `include`，一旦有人调整就会无声失效。`scripts/verify-install.js` 已经按社区包的安装流程打包、安装并逐个加载节点，在这一步增加「每个节点文件旁都有同名的 `.node.json`，且能解析出 `resources` 对象」的检查，持续集成随之覆盖。

**否决的备选**：只在 jest 中检查源码目录下的文件。它发现不了文件没有进入发布包的情况。

### D5 别名取值

别名只收用户会用来指代这个平台的中文叫法与常见拼写，用词沿用 `ui-copy` 的全项目术语。「微信」作为三组节点的共同别名，搜索时同时列出全部六个节点。

## Risks / Trade-offs

- [lint 规则可能对 `nodes/` 下新增的 JSON 文件提出要求] → 以 `npm run lint` 的结果为准，按规则调整文件内容；不新增 lint 豁免。
- [「微信」同时命中六个节点，结果较多] → 六个节点的显示名本身能区分平台，可以接受。
- [编辑器的搜索与文档链接逻辑属于 n8n 内部实现，后续版本可能变化] → 元数据只是增强，失效时节点照常工作；本地实测记录所用的 n8n 版本。

## Open Questions

- 以本地开发方式加载时，n8n 会给分类追加一个自定义节点分类，界面上的分类呈现与社区包安装后可能不同。不影响方案，实测时记录两种方式下的实际呈现即可。
