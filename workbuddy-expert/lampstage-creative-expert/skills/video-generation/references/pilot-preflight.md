# 单镜头 Pilot preflight

Pilot 只选择一个最高风险镜头，用来判断输入、预算、路由和停止条件是否齐备。它不是生成请求，也不是 Provider 付费探针。

## 必填输入

- `project_id`、`execution_mode`（offline、dry-run 或 live）；
- `credential_status`、`rights_authorized=true`；
- `budget.max_amount`、`budget.estimated_amount`、三字母货币；
- 不可变父版本与 `restore_ref`；
- 至少一条停止条件和至少一个场景；
- 场景输入的本地路径或已审核引用、操作类型、时长、画幅和参考需求；
- Provider capability 快照及 request hash。

先按风险排序选择镜头。若指定的 `pilot_scene_id` 不是最高风险镜头，preflight 失败。缺素材、权利、预算、回滚引用、Provider capability 或 request hash 不一致时停止。

离线和 dry-run 只能生成 manifest-only 记录，固定写明 `network=false`、`paid_service=false`、`acceptance=unverified`，不会创建远程任务。live 还需要宿主原生凭据、明确的用户授权和已验证 capability；当前包没有这些证据，因此不能进入 live。
