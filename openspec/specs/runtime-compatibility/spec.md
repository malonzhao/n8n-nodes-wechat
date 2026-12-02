# runtime-compatibility Specification

## Purpose

约定本包在 `engines` 声明支持的 Node.js 版本上的加载要求：n8n 以社区包方式安装本包后，全部节点与凭证都必须能够加载，不能依赖只有较新的 Node.js 才默认启用的模块加载能力。

## Requirements

### Requirement: 在声明支持的 Node.js 版本上加载
在 `engines` 声明支持的任一 Node.js 版本上，n8n 以社区包方式安装本包后，package.json 中登记的全部节点与凭证 SHALL 能够加载并实例化。加载过程 MUST NOT 依赖用 `require` 加载 ES 模块的能力（require(esm)），因为 Node.js 20.19 和 22.12 之前默认不启用这项能力。

#### Scenario: 在不支持 require(esm) 的 Node.js 上加载
- **WHEN** 在 Node.js 20.15–20.18 或 22.0–22.11 上安装本包并启动 n8n
- **THEN** 全部节点与凭证都能加载，可以在节点面板中搜索并添加这些节点

#### Scenario: 禁用 require(esm) 时的安装校验
- **WHEN** 在禁用 require(esm) 的 Node.js 中，按 n8n 安装社区包的方式安装打包产物，并加载全部节点与凭证
- **THEN** 全部加载成功，不出现 `ERR_REQUIRE_ESM` 错误

### Requirement: 加载兼容性回归检查
安装校验（本地验收与持续集成共用）SHALL 按 n8n 安装社区包的流程打包并安装本包，然后在禁用 require(esm) 的 Node.js 进程中加载全部节点与凭证。只有加载这一步禁用 require(esm)，打包与安装照常进行。任一节点或凭证加载失败时，安装校验 MUST 失败，持续集成随之失败。

#### Scenario: 引入只能以 ESM 加载的运行时依赖
- **WHEN** 某次改动新增了一个只能以 ESM 方式加载的运行时依赖，并在节点代码中引用它
- **THEN** 安装校验失败，输出中指出加载失败的节点和 `ERR_REQUIRE_ESM` 错误

#### Scenario: 运行环境的 npm 自身依赖 require(esm)
- **WHEN** 在 npm 自身需要 require(esm) 才能运行的 Node.js（如 Node.js 24 自带的 npm）上执行安装校验
- **THEN** 打包与安装正常完成，只有加载节点与凭证时禁用 require(esm)

#### Scenario: 当前 Node.js 不支持禁用 require(esm)
- **WHEN** 执行安装校验的 Node.js 不接受禁用 require(esm) 的启动参数
- **THEN** 安装校验照常加载全部节点与凭证，并在输出中提示本次未能禁用 require(esm)
