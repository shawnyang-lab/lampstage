# 语义组件记录

组件记录用于保存可复用的 Script、Caption、Audio、Graphic、Effect、B-roll、Person、Product、Scene、Shot 或 CTA 语义对象。记录不是渲染结果，也不因为有哈希就代表画面已经正确。

每个版本必须保存：

- `componentId`、正整数 `version`、`kind` 和 `semanticRole`；
- `owner`、非空 `rights`、输入哈希和输入/输出引用；
- `providerSuitability`、`knownLimitations`、依赖和参数；
- `provenance`，其中包含创建者、状态、内容哈希和父版本关系。

组件版本不可变。新版本必须指向上一版本的 `parentVersion` 和 `parentHash`，不能覆盖已接受组件。变体计划列出 `changed` 和 `locked` 组件，并计算影响范围；如果影响范围命中锁定组件，计划状态为 blocked，等待用户重新确认。

`rights` 只记录当前输入的授权事实，不替用户补充许可。`providerSuitability` 是路由提示，不是 Provider 在线能力证明；真实能力仍要由当前 readiness 和 Pilot 证据确认。
