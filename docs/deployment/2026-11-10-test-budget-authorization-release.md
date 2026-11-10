# 2026-11-10 test budget authorization release

- 状态：未上线（发布前置检查阻塞）
- 候选 commit：`ab84dd8` (`release/20261110-test-budget-01`)
- 候选范围：仅预算接口、预算服务、Prisma schema/migration、相关测试，共 6 个已提交文件
- 迁移：`20261110143000_test_budget_authorizations`
- 当前生产版本：`20261108-crlf-prompt-01`
- 当前 web/worker 镜像摘要：`sha256:2b4620a07fac6e23128d2331d998bd1a9844d8e308d5c94fedaedca5eaf8f77e`
- 回滚版本：`20261108-crlf-prompt-01`，同上当前镜像摘要

## 发布前只读检查

- 腾讯云香港 Compose 服务：web、worker、db、edge 均运行。
- 生产 health：HTTP 200，database ready，api_keys ready。
- 生产 Prisma migrate status：当前数据库与生产容器内迁移清单一致，候选新迁移尚未进入生产。
- 生产磁盘：根分区 59G，总使用 50G，剩余 6.8G。发布手册要求至少 10GiB，因此在备份和构建前停止。

## 未执行

- 未备份生产数据库。原因是磁盘前置门禁未通过，避免在空间不足时生成不可验证的备份。
- 未执行 Prisma migration。
- 未构建或切换 web/worker 镜像。
- 未生成真实 authorization_id 或 budget_root。
- 未调用供应商、prepare、submit、生成、下载、重试或扣款。

## 人工发布步骤

1. 由发布负责人先在服务器安全清理或扩容到至少 10GiB 可用空间，并保留删除清单和回滚点。
2. 按 `docs/deployment/release-runbook.md` 执行数据库备份及完整性验证。
3. 将 tag `release/20261110-test-budget-01` 对应的 commit `ab84dd8` 布置到服务器，构建同一 web/worker 镜像。
4. 先执行迁移 `20261110143000_test_budget_authorizations`，再切换 web/worker。
5. 完成 health/readiness 和只读预算接口验收后，用管理员会话创建 seg-2 授权，再把新 authorization_id 交给 WorkBuddy 建立全新 budget_root。

没有执行猜测性的 Docker、kubectl 或服务器清理命令。

## 发布尝试结果

- 数据库备份：成功。新本地备份 `lampstage-20261110-170716.dump` / `.sql` 已生成，备份脚本自检 31 个表数据段。
- 备份恢复验证：成功。临时 PostgreSQL 恢复检查通过，证据日志已脱敏保存。
- 候选 tag：`release/20261110-test-budget-02`，commit `588a2024276798e1dfeb51f9b67964ea25e5674f`。
- Git 远端非交互 fetch 不可用，服务器仓库存在大量未提交生产改动，因此未 checkout 覆盖。改为对本次目标文件做受限 before 归档，并通过校验 tar 叠加候选文件。
- Docker 构建失败，退出码 1。失败位置是服务器既有生产源码的 `app/api/videos/projects/[id]/media/route.ts` 类型错误，`job.source_asset` 可能为空。构建同时报告服务器当前 auth 代码没有 `isAdminUser` 导出，已在候选 tag 02 修正为兼容的 `isAdmin`，但既有 media 类型错误仍阻断完整构建。
- 构建失败后已删除本次叠加的新文件，并从 before 归档恢复服务器原有 `schema.prisma`。当前生产容器未切换，web/worker/db/edge 仍保持原版本。
- 迁移未执行，预算接口未上线，未创建 authorization_id 或 budget_root。
- 失败尝试生成了约 3.076GB Docker 构建缓存，当前根分区仍有 28GiB 可用，超过 10GiB 门禁。未删除数据库卷或未知缓存。

本次发布在构建步骤停止，生产运行状态未改变。

## 第二次构建尝试

- 为了只修复已定位的空值错误，补充叠加服务器现有 `app/api/account/video-jobs/[id]/media/route.ts` 的安全 404 版本。
- 构建越过空值错误后，在服务器当前源码与本地候选之间发现新的既有漂移，失败为 `Module not found: Can't resolve '@/lib/video/direct/delivery'`。
- 该依赖不在服务器当前仓库，补齐它会扩大本次修复范围，因此停止，没有猜测复制依赖。
- 已恢复服务器原有 account media route、projects media route、schema 和预算候选文件。运行中的容器未改变。

本次仍未执行迁移、web/worker 切换或预算授权创建。

## 完整候选目录构建尝试

- 已将服务器当前未提交源码和非敏感配置做受限归档：`/srv/lampstage/releases/20261110-test-budget-02/server-baseline/repo-before.tar.gz`，SHA256 `1d304ef7e09deeb2e8f8f61702eebe4a02d7c6036086bf2117eecfd30a0d1b4e`，同时保存 541 条文件哈希。环境文件、密钥文件、node_modules、.next 和 Git 元数据未进入普通归档。
- 已将 tag `release/20261110-test-budget-02` 的完整 Git 源码物化到独立目录 `/srv/lampstage/releases/20261110-test-budget-02/candidate`，没有叠加到 `/srv/lampstage/repo`。
- 独立候选目录的依赖图检查通过，列出 250 个 formal modules，包含预算接口和 `lib/video/direct/delivery.ts`。
- 独立候选 Docker build 失败，位置是 formal packaging gate，错误为 `Missing approved file: next-env.d.ts`。该文件不在候选 tag 的 Git 树中，说明候选提交本身不是可独立构建的完整正式输入闭包。
- 因候选目录构建失败，没有迁移、镜像切换或容器启动。原 repo、运行容器和数据库卷未覆盖。

本轮停止在候选完整性校验失败。

## 正式 staging 复核

- 候选树在独立目录安装依赖后，使用 `scripts/stage-formal-build.mjs` 生成正式输入。
- 已完成 `next-env.d.ts` 生成逻辑的本地修复，正式图检查可生成该固定 stub。
- 独立 staging 继续失败，错误为 `Missing approved file: apps/web/app/api/v1/video-calls/[id]/output/route.ts`。该文件也不在候选 Git 树中，而被候选 formal policy 列为 approved input。
- 这是候选 tag 的完整输入闭包缺失，已停止，没有从服务器复制该文件，也没有扩大修复范围。
- 未执行迁移、镜像切换、候选容器启动或授权创建。

## Stale policy 修复后的 staging 结果

- 从 `infra/tencent/formal-input-policy.json` 移除了已确认不存在的 `apps/web/app/api/v1/video-calls/[id]/output/route.ts`，提交为 `be2afe1`，tag `release/20261110-test-budget-09`。
- 独立 staging 重新运行后继续失败，错误为 `Formal dependency not approved by allowlist: lib/video/duration.ts`。
- 该错误表明 formal policy 还存在其他缺失闭包项。本轮按“staging 失败立即停止”要求结束，没有继续猜测或扩大策略修改。
- 未执行迁移、镜像切换、授权或供应商动作。

## 独立 formal 镜像与迁移结果

- formal staging：通过，381 个受控输入，manifest SHA `b79171c771277395d3bac521fbb53eed2a5038ae3807af52f2f04c67a24b2933`。
- 独立 Dockerfile.formal 构建：通过。
- 候选镜像：`lampstage-formal-release:test-budget-20261110-14`，镜像摘要 `sha256:869ab4f0c1d12dcae8a036a14f1f0079478a68205e7ed0c7b7946256ccad14d5`，大小约 3.34 GB。
- 迁移首次试运行因 formal 镜像不含 migrations 目录而无操作，数据库未变化。
- 随后将候选提交中的 `20261110143000_test_budget_authorizations/migration.sql` 只读挂载到同一候选镜像，迁移成功应用。
- 切换前置检查发现 `VideoPermit` 有 2 条 `unknown` 状态名额。按照发布手册，unknown 名额存在时停止切换，web/worker 未切换。
- 当前运行版本仍为 `20261108-crlf-prompt-01`，数据库已保留新增表迁移，未创建授权。

## Reconciliation 候选发布结果（2026-11-10）

- 候选分支：`codex/reconciliation-queue-candidate-20261110`
- 候选 commit：`e7927d2`
- 候选 tag：`release/20261110-reconciliation-queue-01`
- formal staging：通过，382 个受控输入，manifest SHA `559e80f291472e75f29d2db8bcd9fbd2eafd4bd7079ee9911c768333c26623b9`
- 服务器 Docker build：通过。
- 候选镜像摘要：`sha256:6efe8bdf79be33a07e433425cd399274ab0862ee99df20a86ebc21b99ad7718e`
- web/worker 已切换为同一候选镜像，旧 `20261108-crlf-prompt-01` 容器已停止，未删除旧镜像。
- web/worker 状态：running，RestartCount=0。
- health：HTTP 200。
- 首页、developers、account、capabilities：HTTP 200。
- web/worker 最近日志未发现 uncaughtException、unhandledRejection、PrismaClientKnownRequestError 或 fatal。
- 当前根分区：59G 总，约 12G 可用，仍满足 10GiB 门禁。
- 迁移 `20261110143000_test_budget_authorizations`：已应用，finished_at `2026-11-10T11:06:48.522Z`。
- 2 条历史 unknown permit 保持 unknown、attention、quarantined，未释放、未换号、未重试。

## 预算授权验收

- 已为 seg-2 创建 1 条新的测试预算授权。
- authorization_id：`tb_0c98b69cfe7b443398ddcddd577cf21f`
- project：`kids-clothing-source-visible-test-20261103`
- revision：`revision-f4390a5cc3be0233c1f00c2429ef3cc8`
- request：`kids-source-visible-20261109-seg-2-v1`
- 上限：10 platform_credits，1 次视频尝试。
- 已占用账户额度：10，已使用：0，剩余尝试：1。
- 只创建授权，尚未 prepare、submit、generation、download 或 retry。
- 已将新 authorization_id 和一次性 prepare 限制交给 WorkBuddy 对话，等待其创建新的 budget_root 并执行单次 prepare。

## 本轮未完成

- WorkBuddy 的新 budget_root 和单次 prepare 尚未收到回执。
- 未执行 submit、generation、download、retry。
- 未处理两条历史 unknown permit。
- 专家包和专家宿主未由网站负责人部署。

## WorkBuddy prepare 回执

- WorkBuddy 已使用新 authorization_id 创建独立 budget_root，并仅执行 1 次 seg-2 prepare。
- budget_root：`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103-seg2-offline-revision-f4390a5cc3be0233c1f00c2429ef3cc8/budget-tb_0c98b69cfe7b443398ddcddd577cf21f`
- 授权证据 SHA256：`deaf76201fcd2149e84cc7252e7d24ce32ff327749da0c3414a4b00605eae8da`
- prepare 状态：`prepared`。
- project_id：`project-6e5ad373465f46a9bd987c71d8f9d060`。
- revision/request/segment：`revision-f4390a5cc3be0233c1f00c2429ef3cc8` / `kids-source-visible-20261109-seg-2-v1` / `seg-2`。
- 预算只读收尾：max/remaining 10 Token，committed/reserved 0，used 0，尝试次数 1/1 remaining。
- preview quote：10 platform_credits，request_sha256 `b91cb61ff40775b8770a81f040746229fa7395b2cde69028ba8871d71a952a08`。
- video_call_id 和 remote_status 为空，表示尚未提交或生成。
- 本回执不能写成已生成或已扣费。后续禁止 submit、generation、download、retry、reupload、换号，历史 unknown 不变。
