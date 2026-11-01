# 2026-10-28 视频有限重试候选（未上线）

本轮代码、测试和发布候选已准备；**当前生产仍是 `20261028-video-recovery-01`**。用户规定 WorkBuddy 执行部分通过用户复制工单交接。本轮不新建真实付费生成、不改 schema、不 commit/push，不分发专家包。

## 最终行为

参考片和原创输入都可显式选择 `delivery_policy: "bounded_retry@1"`。无策略时逐字保持旧输入摘要和单次执行。选择后最多三次生成，退避 30/120 秒；同一客户 request_id，只扣一次约定平台费用，中途失败不退款，最终失败一次退款。WD 只创建一次平台调用，并预留三单位本地视频尝试授权。

只有原账户认证查询、原 taskId 精确匹配、明确 FAILED 且为官方超时 1006/1504 才重试。排队/运行、网络读取失败、未知身份、内容/输入/额度失败不据此重投。供应商成本未知不写零。完成观测在收取前持久保存，已完成→失败的冲突不会生成第二份；暂时写入失败可在 attention 同事务保留观测。已验证收据仍能恢复交付。

账户→任务锁、租约+revision CAS、历史绑定与原名额保留，内部 attempt0/1/2 采用不同候选命名空间。历史损坏不能降级成首次尝试。功能开关默认关闭；领取按 not_before 调度，名额预留与最终发送同时核对历史截止时间/开关/暂停状态。关闭开关的已排队重试可能每30秒领取再推迟，但不能发送新的供应商请求。

## 已验证

- `npm run typecheck`：exit 0。
- `npm run lint`：exit 0，既有 React hooks/img warnings。
- 主代理独立运行真实隔离 PostgreSQL：自动恢复+有限重试 **30 pass / 0 fail / 0 skip**。本次重试18项含并发抢占、两模式三次耗尽、一次扣款/退款、退避不可绕过、开关/暂停、后次尝试收据恢复、完成后矛盾 FAILED、完成观测首次写入失败。
- `npm run video:test`：563 tests，485 pass / 33 fail / 45 skip。33个顶层失败名称与第一阶段最终日志相同，无新增/消失；不能宣称全量通过，也不能仅凭同名证明根因相同。14项总数增量来自策略6、失败证明5、历史2及关闭时跳过的数据库套件1。
- 专家包离线验证：109 tests，108 pass / 1 skip。另代理独立重跑并逐一核对53个源文件、manifest与ZIP哈希。
- 普通独立实现/测试的实际 spawn 参数为 `gpt-6-sol` / `medium` / `fork_turns:none`；跨模块复核为 `gpt-6-astra` / `high` / `fork_turns:none`。最终复核未发现 P0/P1；完成观测冲突与写入失败建议均已落实并加入数据库回归。
- 未触碰受限 Hypit 源码用于复刻：否；无新增依赖或生产迁移；所有供应商失败测试使用模拟 transport。

## 候选与基线

服务器目录 `/srv/lampstage/releases/20261028-video-bounded-retry-01/`。镜像 `lampstage-formal-release:video-bounded-retry-20261028-01`；最终镜像 ID 与 delta manifest SHA 以该目录 `stage-verification.json` 为权威，执行前必须核对。

最终镜像 ID：`sha256:fe65ac1c66cb2e6531cc113e92069e9b8491b07345e0fe779325308cff0acdf0`；delta manifest SHA-256：`dded8c640e836f79ea6b30df6ea0e1c62fa58b48f243c396f331940261e6654f`。2026-10-28 17:37 完成最终只读核验，两模式 ready/recoveryReady=true、reasons=[]；旧任务 completed/rev167和下载未变，图片能力保留，候选生成开关关闭。最终 Linux build exit0。

固定基线 `sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32`。只覆盖16个已审阅源文件，没有将整个脏工作区带入生产。`capabilities/route.ts` 本地包含其他未提交差异，因此候选从生产基线仅加视频策略一行，保留已上线图片竖屏能力；manifest分别记录本地源与部署源 SHA。

新建模块 `direct/attempts.ts`、`direct/digest.ts`、`direct/failure.ts`；修改 direct 的 contracts/store/processor/permit-liveness/delivery/production-factory，视频 types、backend contracts、video-calls contract/original-contract/service/public-status 与 capabilities。

专家私有验收 ZIP：`workbuddy-expert/integration/stage-bounded-retry-20261028/builds/lampstage-creative-expert-0.12.1-vrd-dev.1-b05465b38661c056/lampstage-creative-expert-0.12.1-vrd-dev.1.zip`；SHA-256 `595fb8a7ad8b32d77dae66ca50874eccc9f53e70aa9fa1bc768673cee144463a`，`distribution_authorized=false`、`non_distributable=true`。本轮不改为可分发。

## 交接与限制

按 [WorkBuddy 工单](../../tasks/2026-10-28-workbuddy-bounded-retry-acceptance.md) 完成上线和宿主私有验收。候选验证只用认证只读查询，禁止生成请求；保存脚本/镜像/manifest哈希。`promote.py` 准备了空闲门禁、备份、切换与回退，Codex 未执行。

本地和服务器 `promote.py` SHA-256 均为 `8616ea614282a3232fa6c9d8e9026f6f63adc07a5e74d901bafc2dda9a44b4b6`，语法检查通过，切换逻辑未在生产执行。最后只读复核确认旧 web/worker 仍按基线运行、RestartCount=0，候选无 release.json（尚未提升）。

新合同记录产生后不能盲目退回旧代码；脚本失败时会保留新代码并关闭新生成，避免旧程序解释新策略/后次尝试。脚本只验证备份目录可列，不声称做过完整恢复演练。

仍待完成：正式切换、WorkBuddy 宿主实际 schema加载、带独立预算且至少改变产品/环境/人物之一的真实复刻验收、新增RH/OpenLux账户的真实归属与额度核验。整体供应商中断及进程在任何持久写入前骤停仍可能需要人工核查，不能承诺任何条件下必出片。

本地证据：`.codex-tmp/bounded-retry-20261028/` 中 `database-tests-final.log`、`video-test-final.log`、`regression-comparison.json`、生产基线逐文件diff、`payload/delta-manifest.json`、freeze/build/candidate/promote脚本。全部为候选证据，不是上线记录。
