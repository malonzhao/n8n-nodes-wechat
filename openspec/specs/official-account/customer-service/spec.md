# official-account/customer-service Specification

## Purpose

约定公众号节点客服消息相关操作发出的请求，包括发送客服消息的内容与校验、会话状态查询、聊天记录的默认查询范围，以及客服账号删除。

## Requirements

### Requirement: 获取客户会话状态的请求方式
「获取客户会话状态」SHALL 以 GET 方式发送，openid 放在查询参数中。v1 与 v2 节点都 MUST 遵循这一点。

#### Scenario: 查询会话状态
- **WHEN** 用户执行「获取客户会话状态」，用户OpenID 填写为 `OPENID`
- **THEN** 节点以 GET 请求 `/customservice/kfsession/getsession`，查询参数中带 `openid=OPENID`

### Requirement: 删除客服账号
「删除客服账号」SHALL 按公众号接口文档规定的请求方式与参数位置发送 kf_account，使指定的客服账号被删除。v1 与 v2 节点都 MUST 遵循这一点。

#### Scenario: 删除账号
- **WHEN** 用户执行「删除客服账号」，客服账号填写为 `test1@gh_xxx`
- **THEN** 接口返回 errcode 0，该客服账号从客服列表中消失

### Requirement: 发送客服消息的内容
v2 节点的「发送客服消息」SHALL 在请求体中只包含以下字段：
- touser 与 msgtype；
- 与所选消息类型同名的内容字段；
- 填写了客服账号时，才附带 customservice。

其他消息类型的内容字段，以及没有对应参数的 mpnews，MUST NOT 出现在请求体中。

#### Scenario: 发送文本消息
- **WHEN** 用户在 v2 节点中把消息类型选为文本消息，内容填写为「你好」，没有填写客服账号
- **THEN** 请求体为 `{"touser":"<OpenID>","msgtype":"text","text":{"content":"你好"}}`

#### Scenario: 指定客服账号
- **WHEN** 用户把客服账号填写为 `test1@gh_xxx`
- **THEN** 请求体包含 `"customservice":{"kf_account":"test1@gh_xxx"}`

### Requirement: 发送客服消息的本地校验
v2 节点的「发送客服消息」SHALL 在发送前校验所选消息类型的必填内容，缺失时 MUST 在本地报错并指出缺少的字段，且不发出请求。只校验新旧两版接口文档都标为必填的内容，其余字段缺失时交给接口判定。各类型的必填内容如下：

| 消息类型 | 必填内容 |
|---|---|
| 文本 | 内容 |
| 图片、语音 | 媒体文件ID |
| 视频 | 媒体文件ID、缩略图媒体文件ID |
| 音乐 | 音乐链接、缩略图媒体文件ID |
| 跳转外链的图文 | 标题与跳转链接 |
| 跳转图文消息页面的图文 | 文章ID |
| 菜单 | 至少一个菜单项，且每项都有菜单值与菜单项文字；菜单值与菜单项文字都留空的菜单项视为未填写，不发送也不报错 |
| 卡券 | 卡券ID |
| 小程序 | 卡片标题、小程序 AppID、页面路径、封面媒体文件ID |

#### Scenario: 文本内容为空
- **WHEN** 用户把消息类型选为文本消息，内容留空
- **THEN** 节点报错，说明文本消息的内容不能为空，且没有发出请求

#### Scenario: 小程序缺少页面路径
- **WHEN** 用户把消息类型选为小程序消息，没有填写页面路径
- **THEN** 节点报错并指出缺少小程序页面路径

### Requirement: 聊天记录的默认查询范围
「获取聊天记录」的默认值 SHALL 如下：
- 开始时间为执行时刻的 1 小时前，结束时间为执行时刻；
- msgid 从 1 开始；
- 每次获取条数的上限为 10000。

v1 与 v2 节点都 MUST 采用这些默认值。v2 节点 MUST 以数值发送开始时间与结束时间。

#### Scenario: 使用默认值
- **WHEN** 用户添加「获取聊天记录」后不修改任何参数，直接执行
- **THEN** 请求中的 endtime 减去 starttime 等于 3600，msgid 为 1

#### Scenario: v2 的时间类型
- **WHEN** v2 节点执行「获取聊天记录」
- **THEN** 请求体中的 starttime 与 endtime 是数值，而不是字符串
