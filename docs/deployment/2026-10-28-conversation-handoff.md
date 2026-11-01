# Lampstage 视频稳定交付工作交接

日期：2026-10-28（上海）  
用途：把本对话的工作交给新的对话继续执行。

## 用户最终目标

客户提交视频需求后，平台可以稳定交付可下载、符合要求的视频。后台必须自动处理排队、供应商任务查询、结果收取、存储回读、重复 worker、进程重启和明确失败；不能依赖 WorkBuddy 对话窗口人工轮询。

视频供应商固定为 **RunningHub（RH）**。图片供应商固定为 **OpenLux**。RH 视频任务不能故障切换到 OpenLux；两套账号池、能力、并发和恢复策略独立。用户会继续新增 RH API 和 OpenLux API，但新增 Key 不能直接当成新增独立账号或新增并发，必须核对真实账户归属和配额。

复刻验收要求：下一次测试至少改变产品、环境、人物中的一项。只比较 SHA 不算视觉变化，也不能把几乎复制参考视频的结果当作通过。

## 已完成并上线

第一阶段已经上线：已知供应商任务的持久自动恢复。它只查询并收取原任务，不重新提交、不调用新的 prepare/submit。

生产发布：

- Compose：`/srv/lampstage/releases/20261028-video-recovery-01/compose.yml`
- 项目：`20261028-video-recovery-01`
- 镜像：`lampstage-formal-release:video-recovery-20261028-01`
- 镜像 ID：`sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32`
- 基线镜像：`lampstage-formal-release:account-pool-20261028-01`，ID `sha256:55638de60bc5e1b1a2790a1d6c4551206537405e0d490bdb820ddd29dc7cb301`
- 当前容器：`20261028-video-recovery-01-web-1`、`20261028-video-recovery-01-worker-1`
- 当前生产域名：`https://lampstage.com`
- 健康检查：`https://lampstage.com/api/v1/health`
- 发布证据：[2026-10-28-video-auto-recovery-release.md](2026-10-28-video-auto-recovery-release.md)

实现覆盖 8 个发布文件：

- `apps/web/lib/video/direct/recovery.ts`
- `apps/web/lib/video/direct/contracts.ts`
- `apps/web/lib/video/direct/store.ts`
- `apps/web/lib/video/direct/processor.ts`
- `apps/web/lib/video/direct/permit-liveness.ts`
- `apps/web/lib/video/types.ts`
- `apps/web/lib/video-calls/public-projection.ts`
- `apps/web/scripts/video-worker-direct.ts`

线上已启用 `VIDEO_DIRECT_AUTO_RECOVERY_ENABLED=true`。恢复规则：冻结输入、原 taskId、账户凭据引用、permit 归属全部匹配；最多 12 次探测；30 秒起步、最多 5 分钟退避；使用 revision CAS 和 Account → Job 锁顺序；无 taskId、身份冲突、管理员隔离不自动恢复；不会 prepare/submit；已存储的合法收据可优先恢复；原创模式 permit 已纳入存活检查。

## 已恢复的真实任务

任务：`vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2`  
原 RunningHub task：`2115273187213398017`  
原状态：平台 `attention/reconcile` revision 159；供应商查询为 `SUCCESS`。供应商返回 3 项，其中 2 项视频，1 项未知类型。

恢复结果：

- 原供应商 taskId 未变。
- 生成 attempt 仍只有 1 条。
- 第一次结果收取超时，后台自动恢复后第二次收取成功。
- 平台最终 `completed` revision 167。
- permit 已 `released`，全库 `unknown=0`。
- 输出：720×1280，5.166667 秒，2,956,235 bytes。
- SHA-256：`159ea8c66c3e7a76f3388218f617d96b5ed61e7d9857e6f69bdf2aa8371e8556`
- 私有存储回读、收据、尺寸、时长和完整解码均通过。
- 客户账户下载路径：`/api/account/video-jobs/vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2/media?kind=output&download=1`

另一个测试任务 `vc_36468eecbec5e136c30844712ccc0741a51956dfed5d0ee2f6e661ff0599d24b`（`req-20261028-val02`）已是 `failed/render` revision 5，没有供应商绑定；不要重投，也不要再报告为 queued。

## 验证结果

- `npm run typecheck`：退出 0。
- `npm run lint`：退出 0；保留已有 React/img 警告。
- 新增 PostgreSQL 恢复专项：12 tests，12 pass，0 fail，0 skipped。
- 相关既有专项：42 tests，41 pass，0 fail，1 skipped。
- 全量视频回归：549 tests，472 pass，33 fail，44 skipped。33 个失败项名称与帐号池发布前日志相同；不能声称全量通过。
- Linux 源图校验、Prisma generate、Next build：退出 0。
- 线上 health：200，database/api_keys ready；web/worker restart_count=0；关键致命日志检查为 0。
- 未做完整数据库还原演练；备份为 570507 bytes，SHA-256 `e0c79f66f3389774b015d4e9e16a10cd9cb136d8e9d326ab6070ca63a826e138`。

## 尚未完成

1. **有限的自动重新生成**尚未实现。当前系统只做原任务恢复，不会在 RH 明确失败后自动创建第二个尝试。
2. 自动重试必须先增加每次尝试独立身份、permit、退避、次数上限、同一客户请求的一次账单、迟到结果处理和审计。
3. RH 只有在原 taskId 查询明确为 `FAILED` 且错误码属于白名单时才可以考虑重试。官方资料支持执行超时 `1006`、模型超时 `1504` 等候选；`QUEUED/RUNNING` 要继续查询；`805` 不能单独证明可重试。不能把任意 HTTP 错误、unknown、查询超时当作失败。
4. 没有确认“所有 RH FAILED 都绝不计费”的完整官方保证；供应商费用未知时不能写成 0。
5. OpenLux 图片接口没有可依赖的同等异步查询/幂等合同；图片 POST 后状态不确定时不能盲目自动重投。
6. 新 RH/OpenLux API 尚未完成真实账户归属、额度和并发验收。
7. 下一次复刻视频尚未完成“产品/环境/人物至少一项变化”的实际视觉验收。

## 继续工作的优先顺序

1. 先读取 `AGENTS.md`、本文件、`docs/deployment/2026-10-28-video-auto-recovery-release.md`、`tasks/2026-10-28-video-reliability.md`。
2. 只读确认线上当前发布、worker、数据库任务和 unknown 数量；不要重复恢复已经 completed 的任务，不要重投 `val02`。
3. 设计并实现 RH 明确失败的有限自动重试，优先加失败分类和失败证据，再加第二次尝试；保持旧单次合同行为不变。
4. 为自动重试新增 PostgreSQL 事务测试：重试上限、同一客户只扣一次、明确失败后释放旧 permit、unknown 不换号、重复 worker CAS、迟到结果、重启恢复、账户隔离。
5. 增加一条复刻验收任务，明确改变环境（推荐把米白车库门改为深色摄影棚）或产品/人物之一，并保存参考片位置、输出位置及人工可查看的对照记录。
6. 新增 API 凭据时使用产品已有的加密账号表单，不要让用户在聊天中粘贴密钥，不要打印或读取密钥明文。
7. 生产部署仍由 WorkBuddy 执行；不要使用 Vercel，不要直接启动仓库基础 compose，不要同时运行两批 web/worker。

## 不可违反的边界

- 不把 OpenLux 当作 RH 视频备用通道。
- 不对 unknown、queued、running 或查询超时盲目重投。
- 不把客户账单 `internal_test=0` 推断为供应商成本为 0。
- 不修改已有测试来制造通过；全量失败要如实报告。
- 不读/打印/复制密钥，不要求用户在聊天中发送密钥。
- 不触碰 Hypit 受限源码用于复刻。
- 工作区存在大量其他未提交改动；不要覆盖或清理他人改动，不要 commit/push，除非用户另行明确授权。

## 新对话接手指令（直接复制）

```text
你接手 Lampstage 视频稳定交付工作。先完整阅读：
1. C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\AGENTS.md
2. C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\docs\deployment\2026-10-28-conversation-handoff.md
3. C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\docs\deployment\2026-10-28-video-auto-recovery-release.md
4. C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\tasks\2026-10-28-video-reliability.md

最终目标：客户提交视频需求后稳定收到可下载、符合要求的视频。

架构边界：RunningHub 只生成视频；OpenLux 只生成图片；绝不做 RH 视频切换到 OpenLux。新增 API Key 必须通过产品加密账号表单，不能在聊天中索要或打印密钥，也不能把同一账户的多个 Key 当成独立并发。

当前线上：腾讯云香港，项目 20261028-video-recovery-01，Compose `/srv/lampstage/releases/20261028-video-recovery-01/compose.yml`，镜像 `lampstage-formal-release:video-recovery-20261028-01`，image ID `sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32`。已启用 `VIDEO_DIRECT_AUTO_RECOVERY_ENABLED=true`。

已完成：已知原 RH taskId 的后台自动恢复、持久退避、CAS、账户/permit 身份核对、结果收取回读、原创模式 permit 存活检查。真实任务 `vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2` 已 completed rev167，原 RH taskId `2115273187213398017` 未改变，输出 SHA `159ea8c66c3e7a76f3388218f617d96b5ed61e7d9857e6f69bdf2aa8371e8556`，720x1280 / 5.166667s / 2956235 bytes，permit released，unknown=0。`val02` 对应 `vc_36468eecbec5e136c30844712ccc0741a51956dfed5d0ee2f6e661ff0599d24b` 已 failed rev5，无绑定，不得重投。

下一步请直接推进：
1. 只读检查线上当前状态，不重复处理 completed 任务。
2. 设计并实现 RH 明确 FAILED + 可重试错误码的有限自动重新生成；queued/running/unknown/查询超时一律继续查询或转人工。先补错误码证据与类型，再补独立 attempt/permit、退避、上限、单次客户账单和迟到结果保护。
3. 添加真实 PostgreSQL 回归测试，保留现有旧单次行为。
4. 安排下一次复刻验收，至少改变产品、环境或人物之一，推荐把米白车库门换成深色摄影棚，并把参考片和输出位置写入证据。
5. 通过 typecheck、相关测试、Linux build 后再按发布手册做生产候选。生产部署由 WorkBuddy 执行；不要用 Vercel，不要重启基础 compose，不要同时运行两个 web/worker 发布。

不要把“失败不计费”当成未经证实的供应商保证；费用未知时写 unknown。不要用 SHA 差异替代视觉验收。不要把全量视频回归写成通过：当前基线为 549 tests / 472 pass / 33 fail / 44 skipped。
``` 
