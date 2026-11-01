[待验收：第一阶段已上线；第二阶段候选已备妥，待 WorkBuddy 上线/宿主验收与新账户核验]
# 视频稳定交付推进方案

用户授权：先给推进方案，然后继续推进。RH 生成视频；OpenLux 生成图片；两套池独立，不做 RH 视频向 OpenLux 切换。新增 Key 必须核对真实账户归属，同账户多 Key 不代表独立并发。既有单次验收任务不自动重投。

## 目标与顺序

1. **先恢复现有阻塞，再预防复发。** 只读核查原 RH taskId；已知原身份的 attention/租约中断由后台领取，继续原任务查询，确认明确状态后恢复处理及名额。无 taskId、身份冲突不能新建任务来掩盖。恢复动作采用 CAS、固定账户锁顺序和审计，不在数据库事务内请求供应商。
2. **再做有限失败重试。** 客户 request_id 不变，内部每次尝试独立编号和名额，最多三次（首次加两次），30 秒、120 秒退避；只对被证实可重试的供应商终态失败生效。用户仅付一次约定价格，最终失败才退款；供应商成本与客户账本分别记录。旧单次合同保持一次，不能偷偷升级重试额度。当前 RH 适配器只有通用 provider_task_failed，必须补官方错误分类/实测依据后才能开启实际自动重投。排队、查询超时和 unknown 均不等于失败。
3. **接入新增账户。** 复用今天已发布的原生密钥表单及加密存储；验证认证、真实账户身份、并发、额度，分别加入 RH 视频池/OpenLux 图片池。同一账户故障不拖住其他独立账户。Key 只在产品安全字段填写。
4. **交付验收。** 后台持久调度，不依赖 WD 对话循环；重启可恢复，重复领取不重复提交，迟到结果不重复计费；产物须通过下载校验和/解码/尺寸时长验证。复刻验收至少改变产品、环境、人物之一，不能以 SHA 不同替代视觉验收。

## 方案取舍

- 单纯让 WD 多轮询：不能解决平台 unknown 占位，不采用。
- 一超时就换号重投：无法证明原任务失败，会导致重复生成/成本，不采用。
- 采用后台原任务恢复 + 有证据的有限失败重试 + 独立账户池。供应商整体中断时给明确恢复状态和超时边界，不能保证任何条件下必出视频。

## 本轮实施范围：原任务自动恢复

新增 `apps/web/lib/video/direct/recovery.ts`：验证冻结输入、绑定、原 taskId、账户/名额归属；领取 attention 或过期租约；持久退避，最多 12 次自动恢复探测，之后保留证据转人工。失败不得释放未知名额，不得调用 prepare/submit。

修改 `direct/store.ts`、`direct/processor.ts`：仅在原身份查询得到 queued/running/completed/failed 后确认原任务，恢复 accepted/active，审计并只恢复由系统未知状态造成的隔离。正常结果收取和结算仍走现有事务。未知响应继续持久退避。

修改 `scripts/video-worker-direct.ts`：在恢复就绪时自动领取已知原任务，优先正常已排队工作后执行恢复扫描。即使新提交关闭也能恢复；停机开关仍生效。

新增真实 PostgreSQL 测试：未知成功恢复、明确失败释放、仍运行继续轮询、无回执/错身份拒绝、查询失败退避、多个 worker 争抢、重启/过期租约、原账户错误不覆盖、旧单次请求不重投。执行 typecheck、专项测试、video:test，逐项记录实际失败与跳过。

## 线上只读证据（2026-10-28）

- 当前正式版本已为 `account-pool-20261028-01`，不同于旧摘要。
- `vc_15b38ae0…`：平台 attention/reconcile rev159，原 RH `2115273187213398017` 经原账户认证查询 HTTP 200，taskId 一致，SUCCESS，3 个结果项（video/unknown/video）；permit 仍 unknown。账户当前 health=ok，不能沿用此前 quarantined 快照。
- `req-20261028-val02` 对应 `vc_36468e…` 已 failed/render rev5，无供应商绑定。不得继续报告为 queued，也不重投。
- 原任务只读产物核验通过：720×1280 / 5.166667s / 2,956,235 bytes，SHA-256 `159ea8c66c3e7a76f3388218f617d96b5ed61e7d9857e6f69bdf2aa8371e8556`。本次探针存储为进程内存，未写客户任务/候选存储；此时仍未完成平台交付落账。

## 后续自动重试依据

官方 RH [查询合同](https://www.runninghub.ai/runninghub-api-doc-en/api-425767807) 与 [错误表](https://www.runninghub.ai/runninghub-api-doc-en/doc-8287467)：只对原 taskId 认证查询明确 FAILED 且错误码白名单（首批 1006 执行超时、1504 模型超时）建立可重试证明；804/813 仍查原任务，805 本身不能证明可重试。保留原 errorCode 的受控枚举、任务身份、观测时间，不能把任意 HTTP 错误当 FAILED。官方未找到全部 FAILED 零费用保证，供应商 usage 未到时记 unknown，不能写 0。

OpenLux [同步图片编辑](https://doc.openlux.ai/en/reference/v1/images/edits) 未记录异步查询/幂等合同；[异步指南](https://doc.openlux.ai/en/tutorials/async-task-general) 警告客户端超时盲重投可能重复计费。图片发送后不确定的状态暂不自动重投，不把 RH 恢复机制套到 OpenLux 图片上。

## 执行记录

- 第二阶段已实现且候选已验证，详见 [有限重试 SPEC](2026-10-28-video-bounded-retry.md)、[候选发布说明](../docs/deployment/2026-10-28-video-bounded-retry-stage.md)。尚未切换生产；默认通过用户复制 [WorkBuddy 工单](2026-10-28-workbuddy-bounded-retry-acceptance.md) 执行上线/宿主验收，非 Codex 直接消息。

- 第一阶段已于 2026-10-28 16:02 上线，16:11 完成生产技术验收。原任务自动恢复两次（第一次收取超时），最终 completed rev167；原供应商任务与 1 条生成 attempt 不变，unknown=0，两模式就绪。产物已落存储且独立回读验证 SHA/解码通过；`val02` 保持 failed rev5，没有重投。
- 8 个发布源文件及生产证据见 [发布记录](../docs/deployment/2026-10-28-video-auto-recovery-release.md)。新增 1 个 PostgreSQL 专项文件；typecheck、lint、Linux build 通过；新增 DB 测试 12/12；相关既有专项 41 pass/1 skip。全量 549 tests：472 pass/33 fail/44 skip，33 个失败名称与前次日志一致。
- 独立普通代码评估/测试使用实际 spawn 参数 `gpt-6-sol` / `medium`；最终安全复核使用 `gpt-6-astra` / `high`。主代理做架构、代码、原任务调查、生产切换及最终存储回读校验。
- 尚未完成：带预算的自动重新生成；RH/OpenLux 新账户身份/额度核验；至少改变产品/环境/人物之一的复刻语义验收。原恢复任务只做技术交付核验，不替代上述验收。
- 当前没有新增付费测试；客户账本 internal_test=0 不代表上游实际费用=0。首次收取超时子阶段未确定，第二次恢复成功，未虚构具体网络原因。
- 本次未触碰受限 Hypit 源码用于复刻：否。
- 不创建付费测试任务，不改密钥，不删除/覆盖其他工作区改动。
