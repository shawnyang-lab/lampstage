# 旧任务关闭功能发布前只读预检

采集时间：**2026-10-16 18:07:01（Asia/Shanghai）**。目标账号：`<OWNER_EMAIL>`。本轮仅只读预检，未修改任何任务或账户。完整任务 ID、时间、revision、segment/attempt 和 permit 状态保存在同名脱敏 JSON；不包含凭据、媒体 URL、提示词或上游回执值。

当前 **draft 1/10、active 10/10、history 8**，共 19 项。active 仍为原先 **7 review + 3 attention**，history 为 2 completed + 6 cancelled；没有新增或变化。该结论来自目标账号全部 VideoJob 行的完整指纹与刚完成的内部测试账号发布锚点一致，且查询前后业务指纹一致，而非仅对比数量。

10 项均可列入后续正规关闭服务候选，**待核实项为 0**。当前线上取消接口只支持未启动 draft，不能据此直接取消这些任务；本报告未执行关闭。后续需使用冻结功能包和明确的任务 ID 名单，在服务事务内再次核对状态、revision、lease 与 permit。若全部正常关闭，预计 active 从 10 变为 0、history 从 8 变为 18，draft 仍为 1；此处是预期值，尚未发生。

| 任务 ID 后缀 | 状态 / 阶段 | revision | mode | segment / 已有候选 | permit | 分类 |
| --- | --- | --- | --- | --- | --- | --- |
| …fqgq74pk | attention / prepare | 3 | legacy_frames | 0 / 0 | 0，全部 released | 可进入后续关闭服务 |
| …295ldhfv | attention / prepare | 3 | legacy_frames | 0 / 0 | 0，全部 released | 可进入后续关闭服务 |
| …xu0ovl93 | attention / prepare | 4 | legacy_frames | 0 / 0 | 0，全部 released | 可进入后续关闭服务 |
| …n80gfx4f | review / prepare_references | 11 | direct_references | 3 / 0 | 0，全部 released | 可进入后续关闭服务 |
| …tbh80a9m | review / render | 15 | six_references | 3 / 1 | 1，全部 released | 可进入后续关闭服务 |
| …8edofl4e | review / prepare_sixref | 7 | six_references | 3 / 0 | 0，全部 released | 可进入后续关闭服务 |
| …1b80ttii | review / render | 22 | six_references | 3 / 3 | 3，全部 released | 可进入后续关闭服务 |
| …f9sabsgf | review / render | 14 | six_references | 3 / 1 | 1，全部 released | 可进入后续关闭服务 |
| …i2rwgip3 | review / render | 14 | six_references | 3 / 1 | 1，全部 released | 可进入后续关闭服务 |
| …3jq8et5c | review / render | 14 | six_references | 3 / 1 | 1，全部 released | 可进入后续关闭服务 |

所有 10 项 lease_owner 和 lease_until 均为空。3 个 attention 都停留在 prepare，segments 为空、imageCalls=0、没有 permit；2 个 review 已准备动作片段但没有提交意图/回执/permit；另外 5 个 review 已保存共 7 个候选片段，每个已有提交意图和回执均对应已保存候选及同 segment、同 attempt 的 released permit，released_at 均有记录。所有 21 个 segment 均为 attempt 0，history 均为空。没有“已有提交意图但无回执/候选”或 active/unknown permit。所有选中任务 imageCalls=0，无图片生成意图残留。

既有候选中 **1 个此前已经 accepted、6 个尚未 accepted**；本轮未改变接受状态。后续关闭必须保留全部已付费候选、来源、回执和审计记录，不自动接受、不删除成果、不补造退款或消费流水。分类依据是数据库中已保存的结果；本轮未访问上游状态接口或媒体存储，也未发起 reconcile。

全局 queued/preparing/generating/assembling 为 0，非空视频 lease 为 0，未释放 permit 为 0，正在处理图片任务为 0。未发现正在处理迹象。

| 发布前基线 | 结果 |
| --- | --- |
| 版本 | 20261016-internal-test-account-01 |
| web 镜像 | `sha256:e924186b66119e23449b2600f6a9674435fd2f21f82c49661619be1088a7acf6` |
| worker 镜像 | `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643` |
| 源码 / 运行镜像源码 | 353 / 351 项，均零差异 |
| 环境 SHA256 | `23c02978ce380b15e7b1c86c82190f6905c92d90fe29fded5ab304da5248ff13`，一致 |
| 配置和容器 | 全部配置一致；web/worker/db/edge 的 ID、镜像及重启计数与发布验收一致，均 running、restart 0 |
| 迁移 | 14 条；credits_unlimited 迁移恰好一次，默认 false、非空 boolean |
| worker | 心跳 2026-10-16T10:06:51.854 UTC，采集时距当前 10 秒，三项 readiness 均 true |
| 磁盘 | 88%，可用 7,600,316,416 字节（约 7.08 GiB）；未触及 90% 或不足 5 GiB 的停止线 |
| 账户 | 余额 5 Token、角色 USER、credits_unlimited=true；其他账号免扣数为 0 |
| 历史 | 7 图片任务、13 输出、19 视频任务、8 账本记录均未变化 |
| 充值 | RECHARGE_ENABLED 精确为 false |

独立源码审查实际 spawn 参数为 `gpt-6-sol` / `medium` / `fork_turns=none`。计数定义来自 `apps/web/lib/video/job-lifecycle.ts` 和 `job-quota.ts`：除 draft/completed/failed/cancelled 外均占 active；draft 和 active 各上限 10，history 仅 completed/failed/cancelled。关闭判据同时参照 `processor.ts`、`sixref-processor.ts` 和 `permits.ts`，不能仅依赖 permit 已释放或任务时间久远。

本轮没有生产文件写入、数据库写入、生成请求、上游核查、reconcile、候选接受、删除或清理。Vercel 清退不属于本次腾讯云预检范围。

完整证据：[脱敏 JSON](./2026-10-16-old-job-close-readonly-preflight.json)。任务 ID 和 revision 清单另见本地 `.codex-tmp/old-job-close-preflight-20261016/close-candidates.json`，其用途仅为后续审核和精确授权。

补充：本次关闭功能需同时更新 web 与 worker，不能沿用此前 web-only 限制。见 [web + worker 发布基线补充](./2026-10-16-old-job-close-web-worker-baseline.md)，其中含固定名单复核、最终 imageCalls 约束、旧 worker 全量哈希、安全停止条件及回退边界。
