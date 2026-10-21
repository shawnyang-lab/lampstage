[待验收]

# Agent 内核 Wave 1：可恢复循环与授权预算契约

依据：用户已批准自有 Agent 方案并要求统筹分派实施。先读 `AGENTS.md`、`tasks/LAMP-AGENT-CONTROL.md`、总方案第 4/7/8 节。当前只实现新增、隔离的内核，不接生产入口。

## 独占范围

`apps/web/lib/agent/**`、`apps/web/scripts/tests/agent-core-*.test.ts`、本任务单、`.codex-tmp/commerce-agent/core/`。其他文件不得改动；不用 package、Prisma、真实 provider、现有 routes 或 Expert 包。

## 任务

1. 在 `contracts.ts` 定义 ActorContext、Run/Step/Approval/Reservation、私有恢复记录与公开事件的边界。身份由调用方服务端注入；金额单位和次数单位明确；字段名保持整个模块一致。
2. 在 `state-machine.ts` 实现合法转移：queued/running/waiting_approval/waiting_job/waiting_review/attention/completed/failed/cancel_requested/cancelled。非法/终态转移拒绝，不能只写类型。
3. 在 `policy.ts` / `approvals.ts` 实现 planDigest、输入变化、到期、撤销、tool 权限、有限次数/预算、并发占用规则。模型构造 approved=true 不能代替真实审批记录。
4. 定义有原子语义的 repository port 和内存参考实现。不能把多步先查后写拼成事务；引用实际行为测试证明同一 step、同一 attempt、同一剩余额度的唯一性。内存实现明确仅用于测试，不作为生产持久化。
5. 在 `runner.ts` 接注入的 FakeModel/ToolRegistry，实现一次有界运行或恢复：保存完整模型工具意图 → 原子预留与唯一提交门槛 → 调用工具 → 保存结构化结果 → 回填模型。崩溃恢复不得重新采样已提交回合；unknown 保留占用并暂停。
6. 持有 lease/fencing 版本的执行者才可进入提交窗口；新执行者遇到已开始提交的 attempt 仅恢复查询或 attention。取消阻止新提交，不把已发请求声明为退款。
7. 给出数据库 adapter 需要的原子操作、唯一键/锁顺序的简短接线说明，写在本任务执行记录；不自行改 schema。

## 验证

必须有行为测试：重复 step 只执行一次；预算最后一次额度并发竞争只放行一个；输入/报价/审批变化拒绝；伪造身份拒绝；工具成功后 runner 重启仍回填同一个结果；已进入提交窗口的旧 Worker 失去 lease 后恢复不再提交；unknown 不释放预算；等待 job 不重启生成；取消与终态不继续工具循环；公开事件不含私有输入/凭据。

测试文件以 `agent-core-` 开头，用现有 `tsx --test` 运行并记录实际命令、通过/失败数量。不运行真实 LLM；不把内存成功称为持久化完成。

## 完成记录

交付实际模块、测试及关键导出列表，说明未来 DB/API/图片/视频接线尚缺什么。任务改 `[待验收]`。本对话只做独占模块，不替统筹修改公共文件。

## 执行记录（2026-10-16）

### 实际实现与文件

仅在本单独占范围写入，新增 10 个模块与 3 个测试文件；未修改任何既有测试断言或公共入口。

| 文件（应用根 `apps/web/`） | 实现/关键导出 |
|---|---|
| `lib/agent/contracts.ts` | `ActorContext`、`Plan`、`AgentRun`、`AgentStep`、`Approval`、`Reservation`、`LeaseToken`、`ToolOutcome`、`SubmissionAbsenceEvidence`、`RunSnapshot`、`PublicEvent`、`ToolDefinition`、`AgentError` |
| `lib/agent/state-machine.ts` | `transitionRun`、`isTerminal`；全部 10 种 run 状态，非法边与终态自迁移拒绝 |
| `lib/agent/policy.ts` | `digest`、`validatePlan`、`validateBudget`、`validatePrivateJson`、`assertActor`、`assertStepPolicy`、`assertApproval`、`assertCapacity`；稳定摘要、独立单位、整数预算、作用域/过期/撤销检查 |
| `lib/agent/approvals.ts` | `createApprovalRecord`；只接受可信 session Actor，由 repository 保存真实审批记录 |
| `lib/agent/events.ts` | `projectEvent`；只输出状态枚举与序号，不展开私有输入/结果/模型文本 |
| `lib/agent/repository.ts` | `AgentRepository`、`CreateRunRequest`、`SubmissionDecision`；原子写操作与 DB adapter 契约 |
| `lib/agent/memory-repository.ts` | `MemoryAgentRepository`；单进程同步 clone-and-commit、异常全回滚、幂等、租约/fence、预算/次数预留和结果结算；仅离线参考 |
| `lib/agent/model-client.ts` | `ModelClient`、`FakeModel`、`parseModelReply`、`buildModelRequest`；完整回合解析、原结果回填，无真实模型配置 |
| `lib/agent/tools/registry.ts` | `ToolRegistry`；显式注入、参数/冻结动作/审批属性匹配；无自动加载 provider |
| `lib/agent/runner.ts` | `runAgent`、`RunnerDependencies`、`RunnerOptions`、`RunnerResult`；有界执行、等待、恢复、取消与存储失败停止 |
| `scripts/tests/agent-core-policy.test.ts` | 4 项状态/摘要/隐私字段/单位测试 |
| `scripts/tests/agent-core-repository.test.ts` | 18 项原子性、身份、授权、fence、结算与快照隔离测试 |
| `scripts/tests/agent-core-runner.test.ts` | 22 项循环、恢复、故障窗口、取消、计划变化及 adapter 映射测试 |

补充产物：`.codex-tmp/commerce-agent/core/baseline-status.txt` 为开工 dirty 清单，`test-output.txt` 为最终完整 TAP 输出；本任务单追加交付和接线记录。

### 运行与恢复语义

- 服务端冻结计划动作、输入、报价版本和 `actionKey`。模型只能选择已有动作；`stepKey` 取该服务端动作键。重复选择同一动作重放结果，不能通过新 `toolCallId` 重置预算。新的付费重试需显式新动作与授权；本批不自动重试失败生成。
- 模型完整回合与全部意图原子保存后才执行工具；坏回合的第二条调用失败时第一条也不会部分落盘。已保存回合不会重新采样。尚未完整保存的采样恢复复用 `turnId`，每次采样都累计模型调用次数。
- 提交前在一个原子方法内核对身份、plan/input/quote、真实审批、tool 权限、run/approval 剩余次数和各单位预算，然后建立唯一 attempt 提交意图与预留。没有“先查余额、稍后再写”的窗口。
- `beginSubmission` 成功返回 `dispatch` 是提交开始的线性化点，此后统一视为可能已发送。`assertDispatch` 在调用工具前额外检查当前 lease/fence、取消和审批。数据库检查与外部网络发送不可能成为一个事务：检查之后才到达的取消/撤销，不能承诺撤回已经开启的窗口。该 attempt 只收敛原结果，不新开窗口、不虚报退款；测试显式覆盖此边界。
- 已开始的 `submitting/unknown/pending` 只能调用 `recover` 查询同一 attempt/job。没有恢复器或查询失败时保持 unknown/attention。pending 保存稳定 jobId 与 nextCheckAt、释放 Worker lease，未到检查时间不查询，也不消耗生成次数。
- 未知/待处理结果持续占用预算。缺实际 usage 时以 `settlementBasis=ceiling` 保守占用报价上界，不把它当作实际账单。已知 job 不接受 `not_submitted`。释放未知提交的占用必须由可信 adapter 给出绑定 attempt 的 `authoritative_lookup` 证据；本地预检证据只能用于当前 fence 尚未得到外部结果的初次窗口。重复结算不回补尝试次数。
- `cancel_requested` 禁止新工具和模型回合，已开启请求继续核对，全部收敛后才 cancelled。`waiting_review` 不自动恢复，由可信 session `resumeRun` 通过 revision/CAS 恢复；恢复不清空步骤、结果、预算或次数。
- 公开事件只有状态/序号，读取时再次校验 run 归属；私有恢复快照对外返回副本。参数拒绝身份/审批/凭据字段及常见签名 URL，媒体适配器仍须只持久化资产引用。该检查不是通用秘密检测器，调用方不得将任意凭据放进自由文本。

### 实际验证

工作目录：`apps/web/`。

最终离线测试直接使用现有安装的 tsx，与此前的 `npx --no-install tsx --test ...` 为同一执行器：

```powershell
.\node_modules\.bin\tsx.cmd --test scripts/tests/agent-core-policy.test.ts scripts/tests/agent-core-repository.test.ts scripts/tests/agent-core-runner.test.ts
```

实际退出码 **0**，最终输出：

```text
1..44
# tests 44
# suites 0
# pass 44
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 578.4773
```

完整输出已保存到 `.codex-tmp/commerce-agent/core/test-output.txt`。其中 `[agent] ...` 固定警告为有意注入的模型错误、未知提交、存储故障和坏结果场景，没有原始异常或私有 payload。测试数量从本批初始 0 增至 44，全部为新模块的行为/故障测试；首次交付为 41 项，统筹 P2 复核修复新增 3 项，见文末。

按统筹反馈修复联合类型被 JSON assertion 误收窄和测试 union 的可选 undefined 字段后，执行了**只包含本批文件**的严格检查，没有读取项目 tsconfig 或写共享构建缓存：

```powershell
.\node_modules\.bin\tsc.cmd --noEmit --strict --skipLibCheck --target es2022 --module commonjs --moduleResolution node --esModuleInterop --types node lib/agent/contracts.ts lib/agent/state-machine.ts lib/agent/policy.ts lib/agent/approvals.ts lib/agent/events.ts lib/agent/repository.ts lib/agent/memory-repository.ts lib/agent/model-client.ts lib/agent/tools/registry.ts lib/agent/runner.ts scripts/tests/agent-core-policy.test.ts scripts/tests/agent-core-repository.test.ts scripts/tests/agent-core-runner.test.ts
```

实际退出码 **0**，无诊断输出。全局 `npm run typecheck` 与视频回归留给统筹串行执行，本工作流没有运行或宣称它们通过。

测试过程的实际失败与修复：

- 首次新测试在模块尚未实现时因缺模块失败；随后逐步实现。
- 初始 runner 有 4 项暂停路径测试失败：`finally` 先释放 lease。修复为等待暂停状态写入完成后退出，后续通过。
- 审查新增的“已知 job 不能降为未提交”与“成功结果必须有 output”两项断言先失败，增加证据/结果校验后通过。
- 新增人工 review 恢复测试先失败，增加 session + revision/CAS 的 `resumeRun` 后通过。
- 凭据字段/Google 签名 URL 的新增断言先失败，扩展拒绝规则后通过。
- 一次将 npx 输出收集到 PowerShell 变量的包装调用报 `could not determine executable to run`，未进入测试；改用已安装的 `tsx.cmd` 后成功执行并保存最终输出，未安装依赖。

独立只读审查实际子代理启动参数为 `model=gpt-6-sol`、`reasoning_effort=medium`、`fork_turns=none`。其发现的未提交释放证据问题已修复；提交窗口/取消边界经主代理复核明确，并补了行为测试。复核未发现新的实质性遗漏，不替代统筹验收。

### 下一批数据库与业务 adapter 接线要求

1. **可信边界：** API/session 鉴权模块构造 ActorContext，禁止把请求 body 或模型 JSON 转为 ActorContext/ApprovalRequest。当前 source=session 是可信服务端上下文的契约，不是独立认证实现。工具 adapter 必须用该 userId 再核对资产、人物版本、业务 job 的归属；本内核只校验 run/审批/步骤归属和权限，不伪造媒体资产查询。
2. **原子提交：** `beginSubmission` 的 DB 实现必须在同一事务完成当前身份/权限与审批有效性、计划与报价匹配、lease/fence、次数与预算检查、唯一 step/attempt、预算占用、业务 job 创建、一次业务扣费及 step-job 映射。禁止先调用 core 预留、再调用 image 另起事务创建/扣费的串联方式。外部 provider 调用和文件 IO 在事务外。
3. **一份预算、一笔业务扣费：** Agent Reservation 与 ImageJob.reservation 映射同一占用记录，以 `runId/attemptId/unit` 关联，不复制一份预算；`image_credit` 与图片模块 `platform_credits` 的单位换算由统筹冻结，未确认前不能相加或猜测等价。业务 job 自身账本是唯一扣费来源，Agent Reservation 只限制授权上界，不能再扣一次。端口返回的 `step.jobId` 会传入 `ToolContext.jobId`，execute 必须复用该 job/attempt；当前已有传递行为测试，尚无真实数据库扣费测试。
4. **唯一约束：** run `(userId, threadId, clientRequestId)`；step `(runId, stepKey)` 与 `(runId, attemptId)`；model turn `(runId, index)`；call `(modelTurnId, toolCallId)`；reservation `(runId, attemptId, unit)`；提交意图 `(runId, attemptId)`；业务创建幂等键绑定同一 attempt；业务扣费键 `(jobId, debitKind)`；event `(runId, seq)`。同 key 不同输入冲突，同 key 同输入返回已存结果，不能重新扣费。
5. **锁顺序：** 所有提交/撤销/取消/结算路径统一按账户额度行 → run 行 → approval 行 → step/attempt 行 → 按 unit 排序的 reservation 行 → 业务 job/账本行锁定；实现中必须核实与现有图片/视频仓库兼容，由统筹统一锁序。使用 DB 时间检查 lease/审批期限，CAS 更新 revision/fence；预算比较与插入必须处于同一事务或等价的可串行化原子操作。
6. **结果落盘与幂等结算：** `recordOutcome` 在事务中校验当前 fence、attempt 和稳定 jobId，保存结构化结果、更新占用及事件。重复终态结果只重放，冲突结果拒绝；旧 fence 不允许写。业务实际扣费/退款由业务账本按唯一键结算，Agent 不因 cancelled/unknown 推断退款。缺 usage 保守保留上界；超出预留的 usage 进入 attention，由人工核账。
7. **恢复：** 调度器仅唤醒同一 run；结果不明时从持久 job/attempt 映射查询原提交。若供应商没有查询/幂等能力，保持 attention 并人工核对。不能把 DB 唯一键宣称为外部网络 exactly-once。模型采样提交前的次数递增与回合保存、run claim/release、人工 CAS 恢复、事件序号均需真正事务实现和隔离库并发/故障测试。

### 未做与限制

- 无 Prisma/schema/migration、生产数据库、持久 Worker、API/session route、SSE 或前端接线。内存仓库跨进程重启会丢失，测试的“重启”是新 runner 在同一仓库状态上恢复，不能称为进程持久化通过。
- 无真实模型/图片/视频 provider 调用、真实费用、业务 job 扣费/退款或供应商认证验证；FakeModel 和工具均为注入实现。模型预算本批只限制调用次数，token/供应商实际费用需下一批 provider usage 与账本 adapter 验证。
- 当前计划动作执行期间不会原地改写已保存意图；计划变化进入 attention（原状态为 waiting_review 时保留待审阅），旧意图因摘要不匹配被拒。旧计划的未完成回合不能人工直接恢复或再次采样，需要后续明确处理或创建新 run；自动重规划、失败重试、动态新增动作及会话上下文压缩不在本批范围。
- 没有改动 package/lockfile、公共工具目录、现有路由、generation/video processor、Expert、部署配置；没有切分支、commit、push、部署或启动真实 Worker。保留共享工作区其他修改。
- 为复刻目的触碰 Hypit 上游源码：**否**。没有复制第三方代码、增加依赖或读取/输出凭据值。

### 需要用户拍板的问题

本批无新增待确认事项。DB adapter、公共单位映射和原子业务接线由统筹在下一批冻结与分派；本单保持 `[待验收]`，不自行标记完成。

### 统筹 P2 复核收口（2026-10-16，仍属 W1）

统筹在首次 41/41 通过后发现两处计划变化状态问题，本轮仅修改独占文件 `memory-repository.ts`、`runner.ts`、`repository.ts`（契约注释）、`agent-core-runner.test.ts`、本任务单及测试输出记录，没有启动 CORE-W2。

1. **旧 sampling 回合重复消耗预算：** 原实现允许 replacePlan 后 resumeRun 回到 running，再次 beginModelTurn 沿用旧摘要并先累计次数，之后保存必然 turn_conflict。现在 `resumeRun` 与 `beginModelTurn` 共用未完成回合摘要校验，明确返回 `plan_changed`；人工恢复失败时原 attention 不变。即使旧调用方绕过人工恢复直接设置 running，runner 也在请求模型之前接住该拒绝并进入 attention。旧 turnId/planDigest 保留，modelCalls 不增加，没有自动重规划。
2. **waiting_review 修改计划非法迁移：** 选择最小语义，保留 waiting_review，不新增状态机边。计划更新后仍等待人工审阅；自动唤醒不采样、不执行工具。

新增 3 项回归分别验证人工恢复拒绝、旧调用方绕过恢复时的采样门槛、待审阅计划更新。修改实现前实际结果为 runner **19 通过 / 3 失败**，失败分别为缺少预期拒绝、`turn_conflict`、`invalid_transition`。修复后完整独占测试 **44 通过 / 0 失败，退出码 0**；上述局部严格 tsc 重跑 **退出码 0，无诊断输出**。全局检查仍由统筹执行。

后续 DB adapter 必须在原子恢复/开始模型采样操作中执行相同摘要检查，不能先增加计数再拒绝。W1 对旧计划未完成回合的处理明确为停止等待，不尝试迁移、删除或重写意图；继续业务需新 run 或后续经授权的重规划能力。
