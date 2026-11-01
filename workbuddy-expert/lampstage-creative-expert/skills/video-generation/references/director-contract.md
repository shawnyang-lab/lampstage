# Video Production Director 0.2.6-dev · WorkBuddy 接入契约

本参考把 `video-production-director` 0.2.6-dev 的已完成离线契约接入 Creative Expert。它只描述项目记录、局部编辑计划、Provider adapter、Pilot preflight 和 WorkBuddy readiness 的边界；不携带受限上游运行时、私有接口、Provider 凭据或真实任务资料。

机器可读摘要见同目录的 `director-contract.json`。使用顺序为：

1. 先建立项目、Brief、参考材料、时间线和素材权利记录；
2. 对可复用素材建立不可变组件版本，记录输入/输出引用和内容哈希；
3. 对局部修复建立父子版本计划，锁定商品保护和回滚引用；
4. 读取当前 Provider capability 快照，不能把 `external-unverified` 写成可用；
5. 只挑一个最高风险镜头做 Pilot preflight，冻结 request hash、预算和停止条件；
6. 先完成 offline 或 dry-run 证据，再由用户单独授权 live。

## 记录要求

每个可交付项目至少保留 `project`、`brief`、`reference`、`timeline`、`components`、`provider_snapshot`、`pilot_preflight`、`qa` 和 `provenance`。每个组件版本要有 `componentId`、`version`、`kind`、`semanticRole`、`owner`、`rights`、`inputHashes`、`providerSuitability`、`knownLimitations` 和 `provenance`。父子版本、请求和候选结果通过 SHA-256 引用，不用文件名或自然语言代替。

## Provider 边界

适配器合同要求 `getCapability`、`prepare`、`submit`、`getStatus`、`recover`、`download`、`cancel`、`normalizeResult`。本包只接入注入式、无副作用的 Lampstage adapter 语义；当前 capability 状态仍是 `external-unverified`，没有 live transport。未知状态、未知费用、未知产物和传输错误必须保留为 unknown 并分类记录，不得自动重投。

## 质量和停止条件

Pilot 不能绕过输入权利、预算、不可变父版本、回滚引用或停止条件。离线/dry-run 输出必须写明 `network=false`、`paid_service=false`、`acceptance=unverified`。出现 capability mismatch、缺素材、哈希不一致、预算超限、未知回执、商品保护无法锁定或宿主 readiness 缺项时停止新增生成，保留原请求身份和证据。

真实复刻需要另行完成 WorkBuddy 原生导入、连接器发现、宿主凭据状态、Provider live capability、单镜头 Pilot、下载解码、逐段/完整审核和用户接受；本参考不把这些步骤提前标记为完成。
