# Proposal

## Why

首次配置凭证时最常见的失败是 AppID、AppSecret、corpid 或 corpsecret 填错，以及出口 IP 不在白名单。这些错误都发生在换取 access_token 这一步，而这一步的报错只有 `errcode` 与 `errmsg` 原文，没有说明该检查哪个字段：

- 公众号凭证只对 40164 在报错里拼了一句提示，其余 errcode 没有提示；
- 企业微信凭证对任何 errcode 都没有提示；
- 40164 的提示文案在 `ERRCODE_HINTS`、凭证的 `preAuthentication`、凭证测试规则三处各写了一遍，措辞略有出入。

业务接口的报错早已按 errcode 附带排查提示，换取 access_token 这一步是剩下的缺口。

## What Changes

- 换取 access_token 失败时，常见 errcode 的报错附带排查提示，指出应检查的凭证字段或后台设置：
  - 公众号：AppID 无效、AppSecret 无效、出口 IP 不在白名单；
  - 企业微信：corpid 无效、corpsecret 无效。
- 同一条提示在「凭证测试」与节点执行两处一致。
- 换取 access_token 阶段的提示单独登记，与业务接口的提示分开，避免同一个 errcode 在业务接口报错时被误导到凭证字段上；两个阶段都会出现的 errcode 共用同一句文案，不再多处手写。
- 没有登记提示的 errcode 保持现状，只展示 errcode 与 errmsg。

不在本次范围：

- 改变 access_token 的获取、缓存与失效重放方式。
- 给 n8n 包装后的凭证错误补 `itemIndex`。
- Wechat Work Message Push API 与 Wechat ClawBot API 两个凭证，它们不换取 access_token。
- 公众号 v1 的执行方式；凭证由 v1 与 v2 共用，v1 遇到同样的失败时报错文案随之变化，请求与输出结构不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `official-account/credentials`：「access_token 获取失败」补充常见 errcode 的排查提示，并约定凭证测试与节点执行给出同样的提示。
- `wechat-work/credentials`：新增「access_token 获取失败」需求，约定报错包含 errcode、errmsg 与常见 errcode 的排查提示。

## Impact

- 代码：`credentials/WechatOfficialAccountApi.credentials.ts`、`credentials/WechatWorkApi.credentials.ts` 的 `preAuthentication` 与凭证测试规则文案；两个平台 `GenericFunctions.ts` 中新增换取 access_token 阶段的提示表。
- 测试：`test/credentials/WechatOfficialAccountCredentials.test.ts`、`test/credentials/WechatWorkCredentials.test.ts`。
- 文档：`docs/official-account.md`、`docs/wechat-work.md` 的「凭证」补充排查说明；CLAUDE.md「错误处理」补一句提示表的登记位置。不涉及 README。
- 属于凭证与 token 刷新的改动，需要在本地 n8n 实测；凭证文件新增对 `nodes/` 下模块的引用，`npm run build` 后需要通过 `node scripts/verify-install.js`。
- 不新增依赖，凭证 `name` 与字段 `name` 都不变，已保存的凭证无需重新填写。
