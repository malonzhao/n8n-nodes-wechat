# Spec Delta

## Purpose

让用户在 n8n 中通过扫码把个人微信绑定到 ClawBot，并取得填写 `Wechat ClawBot API` 凭证所需的 bot_token、接口地址与扫码用户 ID。

## ADDED Requirements

### Requirement: 获取登录二维码

「登录」资源的「获取登录二维码」操作 SHALL 向 `https://ilinkai.weixin.qq.com` 申请本人绑定用的二维码，请求不携带 bot_token 与 `base_info`，并原样输出接口返回的 `qrcode` 与 `qrcode_img_content`。操作说明 MUST 写明用 `qrcode_img_content` 展示二维码、用 `qrcode` 查询扫码状态。

#### Scenario: 获取二维码

- **WHEN** 用户执行「获取登录二维码」
- **THEN** 节点输出一个 item，包含 `qrcode` 与 `qrcode_img_content`，与接口返回一致

#### Scenario: 要求数字校验

- **WHEN** 用户在选项中开启「要求数字校验」后执行「获取登录二维码」
- **THEN** 请求体包含 `bot_spam_business_data`，其值为 `{"verify_pin":1}` 的 UTF-8 标准 base64 编码

#### Scenario: 默认不要求数字校验

- **WHEN** 用户未开启「要求数字校验」
- **THEN** 请求体不包含 `bot_spam_business_data`

### Requirement: 二维码内容不外传

「登录」资源 SHALL NOT 把 `qrcode` 或 `qrcode_img_content` 发送给腾讯以外的任何服务，包括第三方二维码渲染服务。

#### Scenario: 展示二维码

- **WHEN** 用户执行「获取登录二维码」
- **THEN** 节点只请求 iLink 接口，输出中不包含指向第三方二维码渲染服务的链接

### Requirement: 查询扫码状态

「查询扫码状态」操作 SHALL 以必填的 `二维码(qrcode)` 长轮询扫码状态，并原样输出接口响应。服务端在等待时限内没有返回时，操作 MUST 输出 `status` 为 `wait` 的结果而不是报错；HTTP 请求失败时 MUST 按接口错误报错。

#### Scenario: 等待扫码

- **WHEN** 用户执行「查询扫码状态」，在等待时限内没有人扫码
- **THEN** 节点输出 `status` 为 `wait` 的 item

#### Scenario: 扫码确认

- **WHEN** 用户扫码并在微信中确认后执行「查询扫码状态」
- **THEN** 节点输出 `status` 为 `confirmed` 的 item，包含 `bot_token`、`ilink_bot_id`、`baseurl` 与 `ilink_user_id`

#### Scenario: 二维码过期

- **WHEN** 接口返回 `status` 为 `expired`
- **THEN** 节点原样输出该状态，不自动重新申请二维码

#### Scenario: 已绑定

- **WHEN** 接口返回 `status` 为 `binded_redirect`
- **THEN** 节点原样输出该状态，不返回新的 bot_token

### Requirement: 数字校验

服务端返回的 `status` 包含 `need_verifycode` 时，用户 SHALL 能在「查询扫码状态」的选项中填写手机上显示的 `校验数字(verify_code)` 再次查询，节点 MUST 把它作为查询参数提交。

#### Scenario: 提交校验数字

- **WHEN** 用户在上次查询得到 `need_verifycode` 后，填写校验数字 `123456` 再次执行「查询扫码状态」
- **THEN** 请求的查询参数包含 `qrcode` 与 `verify_code=123456`

#### Scenario: 未填写校验数字

- **WHEN** 用户未填写校验数字
- **THEN** 请求的查询参数只有 `qrcode`

### Requirement: 切换轮询地址

服务端返回 `status` 为 `scaned_but_redirect` 并给出 `redirect_host` 时，用户 SHALL 能在「查询扫码状态」的选项中填写 `轮询地址(redirect_host)`，之后的查询 MUST 发往 `https://<redirect_host>`。

#### Scenario: 使用新地址

- **WHEN** 用户把轮询地址填为上次输出的 `redirect_host` 并执行「查询扫码状态」
- **THEN** 请求发往 `https://<redirect_host>` 上的扫码状态接口

### Requirement: 登录操作不保存状态

「登录」资源的操作 SHALL 只输出接口结果，MUST NOT 写入凭证或工作流静态数据。「查询扫码状态」的提示 MUST 说明输出包含 bot_token，复制到凭证后应删除该次执行记录。

#### Scenario: 扫码成功后

- **WHEN** 「查询扫码状态」输出 `confirmed`
- **THEN** 已有的 `Wechat ClawBot API` 凭证与工作流静态数据都不发生变化，需要用户手动把 bot_token 填入凭证
