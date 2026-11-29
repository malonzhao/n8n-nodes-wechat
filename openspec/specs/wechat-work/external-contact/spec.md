# wechat-work/external-contact Specification

## Purpose

让工作流查询企业微信客户联系中的跟进成员、客户与客户群信息，并维护成员对客户的备注，支撑客户运营类自动化。

## Requirements

### Requirement: 获取配置了客户联系功能的成员列表
「客户联系」SHALL 提供获取已配置客户联系功能的成员列表操作，输出企业微信返回的 follow_user 列表。

#### Scenario: 获取成员列表
- **WHEN** 用户执行该操作
- **THEN** 节点输出中包含 follow_user 数组

### Requirement: 获取客户列表
「客户联系」SHALL 提供按成员 UserID 获取其客户列表的操作，输出该成员添加的全部客户 external_userid。

#### Scenario: 成员有客户
- **WHEN** 用户填写成员 UserID `zhangsan`
- **THEN** 节点输出中包含 zhangsan 的 external_userid 数组

### Requirement: 获取客户详情
「客户联系」SHALL 提供按 external_userid 获取客户详情的操作，输出客户基础信息与添加了该客户的成员信息；用户可填写分页游标获取后续的跟进成员。

#### Scenario: 获取详情
- **WHEN** 用户填写一个有效的 external_userid
- **THEN** 节点输出中包含 external_contact 与 follow_user

### Requirement: 批量获取客户详情
「客户联系」SHALL 提供按 1 到 100 个成员 UserID 批量获取客户详情的操作，单页数量范围为 1 到 100；成员数量超出范围时 MUST 在本地报错。

#### Scenario: 单页获取
- **WHEN** 用户填写两个成员 UserID，单页数量 50，不开启返回全部
- **THEN** 节点发起一次请求，输出企业微信的原始响应，其中包含 external_contact_list 与 next_cursor

#### Scenario: 成员超过 100 个
- **WHEN** 用户填写了 101 个成员 UserID
- **THEN** 节点报错说明最多 100 个，且不调用企业微信接口

### Requirement: 修改客户备注
「客户联系」SHALL 提供修改客户备注信息的操作，用户必须填写成员 UserID 与客户 external_userid，并可选填写备注名、描述、备注企业名称、备注手机号列表与备注图片 media_id；未填写的可选字段 MUST 不出现在请求中，避免被清空。

#### Scenario: 只修改备注名
- **WHEN** 用户只填写 UserID、external_userid 与备注名
- **THEN** 请求中只包含 userid、external_userid 与 remark

### Requirement: 获取客户群列表
「客户联系」SHALL 提供获取客户群列表的操作，支持按跟进状态筛选、按群主 UserID 列表筛选，以及游标分页；未填写群主筛选时请求 MUST 不包含 owner_filter，单页数量范围为 1 到 1000。

#### Scenario: 不筛选群主
- **WHEN** 用户不填写群主筛选
- **THEN** 请求中不包含 owner_filter

#### Scenario: 按群主筛选
- **WHEN** 用户填写群主 `zhangsan`
- **THEN** 请求中的 owner_filter.userid_list 为 `["zhangsan"]`

### Requirement: 获取客户群详情
「客户联系」SHALL 提供按客户群 ID 获取群详情的操作，用户通过开关决定是否返回群成员名字，请求中 MUST 以 0 或 1 表示该开关。

#### Scenario: 返回群成员名字
- **WHEN** 用户开启「返回群成员名字」
- **THEN** 请求中的 need_name 为 1

### Requirement: 返回全部
「获取客户群列表」与「批量获取客户详情」SHALL 提供「返回全部」开关：开启时 MUST 按 next_cursor 自动翻页直到没有下一页，并把每条记录作为一个独立 item 输出；关闭时只请求一页并原样输出响应，以便手动翻页。

#### Scenario: 自动翻页
- **WHEN** 用户开启返回全部，客户群共 2500 个，单页数量 1000
- **THEN** 节点依次发起 3 次请求，输出 2500 个 item，每个 item 是一个客户群

#### Scenario: 翻页中途出错
- **WHEN** 开启返回全部，第 2 页请求返回 errcode 不为 0
- **THEN** 节点按接口错误报错，不输出已获取的部分结果

### Requirement: 客户联系权限提示
客户联系接口返回 errcode 48002（接口无权限）时，系统 SHALL 报错，错误信息 MUST 提示需使用「客户联系」Secret，或将当前自建应用配置到客户联系的可调用应用中。

#### Scenario: 使用普通应用 Secret
- **WHEN** 凭证使用了未获客户联系权限的自建应用 Secret，接口返回 errcode 48002
- **THEN** 节点报错，错误信息包含 48002 与权限配置提示
