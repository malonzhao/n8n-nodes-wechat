# official-account/menu Specification

## Purpose

约定公众号节点创建自定义菜单与个性化菜单时发出的菜单结构，使带二级菜单的一级菜单符合公众号接口的要求。

## Requirements

### Requirement: 带二级菜单的一级菜单
v2 节点的「创建自定义菜单」与「创建个性化菜单」中，填写了二级菜单的一级菜单 SHALL 只发送 name 与 sub_button，MUST NOT 发送表单中该一级菜单的 type、key、url 等动作字段。没有二级菜单的一级菜单，按其类型发送动作字段。

#### Scenario: 一级菜单下有二级菜单
- **WHEN** 用户在 v2 节点中创建一个名为「服务」的一级菜单，类型保留默认的点击事件，并在它下面添加两个二级菜单
- **THEN** 请求中「服务」这一项只包含 name 与 sub_button，sub_button 中依次是这两个二级菜单

#### Scenario: 一级菜单没有二级菜单
- **WHEN** 用户创建一个名为「官网」、类型为查看网页、url 为 `https://example.com` 的一级菜单，没有添加二级菜单
- **THEN** 请求中「官网」这一项包含 type 为 `view`，以及该 url
