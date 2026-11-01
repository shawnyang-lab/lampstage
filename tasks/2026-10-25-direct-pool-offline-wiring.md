[待验收]
# WO-003 合入与单次调用直连/号池离线接线

用户授权：合入 WO-003 最小补丁并验证，推进直连与号池离线接线，保留 Claude / Open Design 工作；不部署、不付费。

## 本次执行范围

1. WO-003 仅应用后台导航链接到当前工作目录，不操作 Git 索引或历史。
2. 按 S3 阶段 A 增加版本化任务路由、独立单次调用适配器，保持历史无路由任务的旧分发。
3. 持久绑定与占槽同事务；一次性提交意图核验租约、版本、输入、扣款与账号；恢复只读原回执。
4. 通过注入假后端完成离线提交、轮询、收取与交付验证；池满排队，unknown 隔离，不自动换号重投。
5. 当前真实应用映射与 v2 入口缺少完整证据。生产默认仍是旧路径，直连公开受理与实际工厂保持关闭，不补造节点映射。

## 验证与保护

执行前保存 266 文件快照于 `.codex-tmp/direct-pool-wiring-20261025/`。完成后核对改动白名单，检查类型、针对性测试、全部视频测试。新核心用隔离 PostgreSQL 测试事务回滚、竞争与恢复，不连接生产数据库。保留已有测试断言，不改 Prisma schema，不新增第三方依赖，不读取密钥或 Hypit 源码。

## 执行记录

### 本轮结果

WO-003 最小补丁已经合入当前工作目录 `apps/web/app/admin/page.tsx`，只增加视频账号池入口及对应容器，原返回首页链接保留。当前文件与审查草稿归一化换行后完全一致；使用当前文件打包的隔离 Chromium 点击导航通过，无异常页面错误或额外请求。不是 Git merge/commit，也没有修改两个历史工单草稿。

单次调用离线接线已形成可运行的持久链路：新任务固定后端路由；旧任务保持原分发；选号后冻结精确账号后端身份；占槽和绑定同事务；提交门禁、三态结果、轮询排队、安全收取、账本退款和交付已连接。池满不报生成失败；unknown 保留名额并隔离账号，隔离成功后其他账号继续工作；失去租约或无法持久化时停工。已知回执即使首次写库失败也会在隔离事务中保留。

没有把 Agent 的 Run/Approval 伪造到单次调用上。单次调用使用自己现有的服务端受理、扣款和输入快照授权；复用后端协议与 CandidateCollector。没有扩大供应商明确拒绝码白名单，没有自动重试 POST 或自动换号重投。

### 修改清单

| 文件 | 本次变化 |
| --- | --- |
| `apps/web/app/admin/page.tsx` | WO-003 导航最小补丁 |
| `apps/web/lib/video-calls/service.ts` | 创建时固定默认路由；真实直连未装配时公开受理关闭 |
| `apps/web/lib/video/types.ts` | 增加可选版本化路由和直连绑定 JSON 类型 |
| `apps/web/lib/video/processor.ts` | 按已存路由分发；非法显式路由不回落旧后端 |
| `apps/web/lib/video/account-pool-store.ts` | 可选事务绑定回调、精确后端身份、账号锁内复核与中断扫描；旧调用保持兼容 |
| `apps/web/lib/video/direct/{route,contracts,store,processor,permit-liveness}.ts` | 新增独立直连适配和持久化实现 |
| `apps/web/lib/video/permits.ts`、`backend-runtime/transitions.ts`、`backend-runtime/prisma-runtime.ts` | 共用直连等待态判定，避免把已受理轮询任务误当孤儿 |
| `apps/web/lib/video/direct/README.md` | 接线约定和未装配的生产边界 |
| `apps/web/scripts/tests/video-direct-pool-postgres.test.ts`、`helpers/direct-postgres.ts` | 新增独立临时数据库及离线故障/协议验收 |
| 本记录、S2/S3 执行记录、HANDOFF、tasks/README、WO 看板/报告 | 更新进度，保留历史结论 |

`backends/runninghub-v2*`、Claude 原测试、Open Design 页面及样式、WO-002 修复均保留。Prisma schema、部署配置、生产数据、真实凭据和 Git 索引未改。

### 实际验证

全部日志、命令参数、结果 JSON 位于 `.codex-tmp/direct-pool-wiring-20261025/`。

- 实际当前页面浏览器检查：`working-ui-result.json`，导航/原链接均通过。
- `npm run typecheck`：`typecheck-verified`，退出码 0。
- 新直连 PostgreSQL 测试：`direct-protocol`，19 tests / 19 pass / 0 fail / 0 skip。包括真实 `createRunningHubV2Backend` + 假 HTTP transport + PostgreSQL gate + 既有 collector 的完整交付；节点纯虚构，不是应用核验证据。
- 相关 Agent 后端/持久运行时回归：`runtime-related`，102 tests / 102 pass / 0 fail / 0 skip。
- PostgreSQL 故障场景：2 账号各 2 名额/10 并发只占 4 槽；绑定失败回滚；断电后隔离；unknown 携带回执；accepted 写入回滚后保留回执；恢复只查询；已落盘收据恢复；停用/无凭据/授权变化/租约失效；明确失败真实账本退款。
- 第一轮 `npm run video:test`（`video-final`）364 + 13 pass，0 fail，2 个既有 Windows 跳过。新增两个故障/协议测试后的 `video-verified` 为 365 pass / 1 fail / 2 skip；失败是旧 `video-sixref-processor` 并发夹具预期 3 个提交而实测 1 个。旧测试与处理器均未改；检查显示首个 unknown 可先于其他任务准备完成，停止新付费提交。该文件单独复验（`sixref-diagnose`）8/8 通过。保留失败日志，不改断言；完整复跑结果另记下方。

### 独立审查与修正

最终完整复跑 `video-recheck` 退出码 **0**，实际输出：

```text
# tests 368
# pass 366
# fail 0
# skipped 2
# tests 13
# pass 13
# fail 0
# skipped 0
```

即视频命令两阶段共 **379 通过、0 失败、2 跳过**；相对前一轮 360 通过新增 19 项直连测试，既有断言没有改动。两项跳过仍为 POSIX signal / Windows child termination 差异。一次旧六参考并发夹具时序失败及其单独复验/全量复跑均保留，不以复跑覆盖失败记录。

最终完整性检查 `final-integrity.json`：266 个初始备份完整、253 个修改白名单外的保护文件哈希一致、无意外新增路径；HEAD 和 Git 索引未变，`git diff --check` 通过。未修改任何真实环境配置。

实际 spawn 参数：`direct_mapping_evidence` 与 `direct_runtime_integration_review` 均为 `fork_turns=none, model=gpt-6-astra, reasoning_effort=high`，只读调查/审查；`direct_pg_fixture` 为 `fork_turns=none, model=gpt-6-sol, reasoning_effort=medium`，仅新增隔离测试 fixture。主代理保持会话模型并负责整合和实测。

审查指出并已修复：提交落盘后断电未及时隔离、unknown 回执丢失、等待态被旧孤儿扫描误判、退款锁序反转、accepted 写库失败后已知回执丢失。最后一轮只读复核确认此前阻断消除；该结论不冒充测试结果。

### 限制与后续

S3 阶段 A 的离线内核已接线，**真实生产工厂尚未装配，不能标记 S3 全部完成**。`single_call=runninghub-direct` 目前使公开受理返回不可用；Worker 遇到显式直连任务而未注入 runtime 时进入待核对。没有开放真实 `enabledModes`，未修改生产默认配置或 worker readiness。

下一步需要完整真实应用映射证据，再装配素材上传、凭据解析、私有存储和 readiness。公开[AI 应用提交文档](https://www.runninghub.cn/runninghub-api-doc-cn/api-425749010)描述旧入口；[v2 上传文档](https://www.runninghub.cn/runninghub-api-doc-cn/api-425749007)将 `fileName` 用于 ComfyUI 节点、`download_url` 用于标准模型 API，并说明下载链接有效一天。没有找到上传免费或底层文件保存期的明确承诺，故不将上传当免费验证。现有 v2 草稿对字段和映射的断言保留为历史实现，不能据此直接启用真实单次调用。未来可使用[应用参数只读查询文档](https://www.runninghub.cn/runninghub-api-doc-cn/api-425749011)核验；本轮没有调用。

本轮不需要新的业务决策。真实付费验收另按阶段 B 明确预算、次数、素材；密钥应通过受支持的原生凭据界面配置，不在聊天输入。

用于复刻目的触碰 Hypit 源码：**否**。没有新增第三方依赖。按仓库已有视频测试命令运行原 vendor 测试，不读取其实现作开发参考。未 commit、push、部署、发起真实供应商调用或付费任务。
