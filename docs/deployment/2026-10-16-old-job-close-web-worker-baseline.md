# 旧任务关闭：web + worker 发布基线补充

最新只读采集：**2026-10-16 18:12:48（Asia/Shanghai）**。本轮只补充证据和发布方案，未改服务、配置或数据，尚未收到冻结 manifest。初次预检和候选名单保持原样。

固定 allowlist 仍为 2026-10-16 18:07:01 采集的 10 项；ID、status、phase 和 revision 逐项一致，名单文件未重写，SHA256 为 `2b46b1f80f0d01328d0bd24424f854b68aa6fc12a3ba70319c7b5b2260aa0ff3`。完整目标账号 VideoJob 指纹与上次内部测试账号发布一致。当前仍 draft 1、active 10、history 8。

## 最终图片调用约束

| mode | 任务数 | imageCalls 合计 | 已存 opening/ending 数 | 结果 |
| --- | --- | --- | --- | --- |
| legacy_frames | 3 | 0 | 0 | 通过 |
| direct_references | 1 | 0 | 0 | 通过 |
| six_references | 6 | 0 | 0 | 通过 |

legacy 3 项分别满足 `imageCalls <= 已存 openingKey/endingKey 数`（均为 0 <= 0）；direct/sixref 共 7 项分别满足 `imageCalls == 0`。10 项全部通过，待核实为 0。其余关闭条件与首份报告一致：status 为 review/attention，双 lease 严格 null，所有关联 permit 均 released；7 个现有提交都已有候选，且按 segment+attempt 匹配 released permit。不存在依赖“released permit 单独证明上游终态”的边界项，所有 segment history 均为空。

v6 draft（ID 后缀 `…9advgue2`）仍为 draft/prepare、revision 0，完整任务指纹未变，明确排除在 10 项 allowlist 外。创建于 2026-10-16 15:47:23，按现有 24 小时 TTL，其时间边界为 2026-10-17 15:47:23；如果发布延迟跨过该时间，不得直接重启可能执行启动过期扫描的 worker，应重新核对并提出保留方式。所有 candidate、accepted、history、metering 和回执必须保留，关闭仅允许正规服务追加必要审计并转换终态；不能清空 data、删除媒体或逆改既有接受状态。

## 可重启条件与当前状态

当前全局 queued/preparing/generating/assembling 为 0；lease_owner/lease_until 非空数为 0；active/unknown/其他未释放 permit 为 0；图片在途数为 0。目标账号完整图片、视频、输出、账本指纹未变；全局视频/图片/permit 状态计数及充值计数与上次发布相同。此轮没有发起任何付费请求或上游核查。

当前 web 和 worker 均为 `VIDEO_WORKER_PAUSED=false`、付费生成有效开关 true。**当前空闲是一次快照，不能直接保证重启时仍空闲**。实际切换必须阻断新准备、渲染和其他付费入口并排空既有请求，再复核队列、租约、permit、意图与图片任务；任一项出现新活动或不可读，延后切换，不强杀在途工作、不擅自 reconcile 或清 permit。

最小变更窗口可采用短暂停止旧 web 来阻断 HTTP/API/MCP 写入口，保持 db/edge 不动；确认旧 web 已退出且所有请求已结束，再次核对无在途后停止旧 worker。必须确认旧 worker 和其处理子进程都已退出，然后才允许新版关闭功能对外可用。仅修改 `.env.prod` 不会暂停正在运行的旧进程，不能作为阻断手段。具体停止与等待步骤须写入后续冻结发布操作，当前未执行。

## 完整候选基线

| 项目 | 基线 |
| --- | --- |
| 旧 web | `sha256:e924186b66119e23449b2600f6a9674435fd2f21f82c49661619be1088a7acf6` |
| 旧 worker | `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643` |
| 服务状态 | web/worker/db/edge 与已接受发布相同，均 running、restart 0 |
| 已接受服务器源码 / web 运行源码 | 353 / 351 项，各自零差异 |
| 环境摘要 | `23c02978ce380b15e7b1c86c82190f6905c92d90fe29fded5ab304da5248ff13`，配置未变，充值 false |
| 磁盘 | 88%，可用 7,599,521,792 字节（约 7.08 GiB） |

旧 worker 的同范围 351 项实际文件哈希已只读保存。相对当前已接受 web，它有 **28 个内容差异、25 个不存在项，共 53 项**，来自之前多次只发布 web 后的版本差距。这是明确的补齐范围，不是本次发现的意外漂移；完整路径及哈希在补充 JSON。新 worker 必须基于当前已接受的全量源码再加冻结关闭变更，不能在旧 b0a8 镜像里只替换 permits.ts。

冻结方案要求：

1. 以已接受 internal-test-account 的 353 项路径/哈希作为父基线；仅应用冻结关闭功能 entries，其余逐项 preserve；补充校验 Docker 构建上下文排除规则，避免带入本地未发布差异或秘密。现有 353 项包含 Dockerfile 和 compose，351 项是应用文件范围。
2. 新 manifest 明确 `switch_services=[web, worker]`、允许 worker 更新，固定当前 web=e924、worker=b0a8 的各自旧镜像身份以及 env/config/源清单；不复用上次 `worker_must_not_restart=true` 的发布限制。db/edge、环境文件、runtime 和数据卷继续保持。
3. 按 `infra/tencent/Dockerfile` 只构建一次，固定新的不可变镜像摘要；用同一候选摘要同时指定 web 和 worker，明确 `pull_policy=never`，不依赖可变 latest。分别保留旧 e924 web 与旧 b0a8 worker 回退锚点。新镜像完整核对目标清单和 permits/关闭事务共享锁版本；若冻结包包含迁移，须另行核对兼容和备份，不能从本方案推定迁移授权。
4. 构建期间持续检查磁盘低于 90%、可用至少 5 GiB；当前仅约 7.08 GiB，触线即停止，不自动清理历史或业务数据。构建前、切换前都必须重新验证空闲与基线。
5. 在已阻断新请求、确认旧进程退出的窗口中，先启动新 worker，再启动新 web；在恢复请求前核验二者均为同一固定镜像、新 worker 心跳晚于启动时间且 readiness 完整、配置未变、账户免扣/余额和被保护 draft 未变。
6. 新版配对运行通过后，才按固定 allowlist 经正规关闭服务逐项执行；服务内重新校验 id+owner+status+revision、双 lease、全部 permit 及 current/history 提交证据。关闭后逐项验收数据仅按允许字段变化，保留 7 个候选（含 1 个既有 accepted）、历史/计量/回执和 v6 draft。预期计数 draft 1、active 0、history 18；不接受候选、不生成、不退款。

## 回退边界

在任何关闭业务写入前，且确认新版未产生新工作时，可在维护窗口按各自旧摘要成对回退 web=e924、worker=b0a8，并恢复已知源码备份。

一旦已有任务成功关闭，**不得自动恢复旧 b0a8 worker**：它缺少新增的关闭状态与 permit 行锁保护，不能仅依据“只 claim queued”推断晚到 acquire/adopt 安全。应保留带保护的 worker 或保持维护，待专项兼容核对后决定恢复路径；同时停止关闭入口并排空新进程。不得整库恢复、逆改已关闭任务回 review/attention，或覆盖之后的候选、计量、余额与账本。关闭是业务写入，镜像回退不等于业务数据回退。

独立只读审查复用了实际 spawn 为 `gpt-6-sol / medium / fork_turns=none` 的子代理；其结论与上述配对发布和回退边界一致。源码入口为 `infra/tencent/docker-compose.yml`、`infra/tencent/Dockerfile`、`apps/web/scripts/video-worker.ts`、`apps/web/lib/video/control.ts`。

完整证据：[补充 JSON](./2026-10-16-old-job-close-web-worker-baseline.json)。原始名单：[本地固定 allowlist](../../.codex-tmp/old-job-close-preflight-20261016/close-candidates.json)。
