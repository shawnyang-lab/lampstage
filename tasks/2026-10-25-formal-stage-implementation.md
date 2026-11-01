[待执行：01独立分配构建准备]
# 正式构建输入：严格清单、类型隔离与本地验证

本卡属于已授权持续长任务，提前完成不依赖业务合同稳定的构建工具。为避免03客户接口工作中断，01将本卡独立文件交给原生子任务formal_build_scope执行，01负责验收。03仍唯一写round05后台业务；本卡不改其service/delivery/usage及刚冻结的direct恢复源码。不得多个任务写同一文件。

## 范围与目标

当前直接COPY apps/web仍含8个旧执行模块、local脚本和开发测试；运行图擦除了worker-loop对旧processor的类型引用。要建立可审查的正式输入目录，仓库开发测试保持，不把Windows静态验证冒充Linux镜像。

允许新增：scripts/stage-formal-build.mjs、infra/tencent/formal-input-policy.json、infra/tencent/Dockerfile.formal、apps/web/scripts/check-formal-stage.mjs、apps/web/tsconfig.production.json、scripts/tests/formal-stage.test.mjs。允许修改：apps/web/scripts/check-video-execution-mode.mjs、apps/web/lib/video/worker-loop.ts、apps/web/next.config.mjs、apps/web/package.json（只加typecheck:formal，不重解依赖）、tasks/2026-10-25-formal-build-verification-spec.md（只追加当前补充，不改原证据）。报告新建tasks/reports/coordination-20261025/COORD-formal-stage-implementation.md，证据.codex-tmp/formal-stage-prep。

本批不改现用infra/tencent/Dockerfile、根.dockerignore、compose/bootstrap/生产配置。新增Dockerfile.formal只消费生成器的formal-input命名空间；生成器在新隔离上下文输出该正式Dockerfile及严格.dockerignore。实际正式目标接入和旧默认构建替换留后续明确卡，本报告必须说明现有默认COPY尚未改变，不能虚报已完全排除。

## 必需行为

1. policy是版本化逐文件allowlist及禁止清单，区分源码/配置/运行资源/公开资产，记录清单依据。不能运行时rglob然后全放行。已知8模块、旧worker、tests/local脚本/vendor/.env/私有媒体/日志/缓存/.vercel等硬拒绝；不读取被排除秘密内容。禁止符号链接/reparse point、越界、大小写冲突、缺文件、文件复制期间变化。输出只能新建目录且显式归属，不覆盖已有目录；失败保留可诊断状态且不标ready。
2. 先验证清单，流式复制并核原/结果SHA，形成source与derived分别的manifest；package投影、Dockerfile/ignore和生成清单的特殊项有明确规则，避免自包含哈希。后续业务新文件必须显式更新policy，不自动继承发行资格。本批policy只是当前开发基线候选，03仍在改源码；本批不得把它登记为最终候选冻结清单。
3. stage package仅保留明确build/start/video:worker/typecheck:formal/lint/db:generate入口，删除seed/local/test/dev/仓库外命令；不包含迁移执行入口。依赖声明与锁文件保持原样，不安装、不修改lock。build依序模式/完整图/stage检查、Prisma generate、Next build；start/worker保持formal校验。
4. worker-loop移除对旧processor的type import，在该公共纯模块定义同形VideoJobOutcome（safe|needs_review），不改循环执行逻辑、旧processor或测试语义。
5. 专用production tsconfig严格继承现有编译选项，入口限Next app/components、必要配置、两个正式worker及构建生成类型；exclude不作为导入防火墙。next.config仅在显式正式stage环境下选择它，不忽略类型/lint错误。全量源码图补齐8模块禁入、页面/布局/特殊入口/worker，运行边与类型/资源边分开记录；保留现有formalModuleGraph/apiEntries调用接口，避免破坏03现有回归。
6. 首批正式scripts仅4个：check-video-execution-mode.mjs、check-formal-stage.mjs、video-worker.ts、video-worker-direct.ts。若确需共用小模块先报01。CSS/字体/图标/brand-kits磁盘资源/批准public资产要逐文件列清，不把public当来源已审。保留必要Prisma schema仅为生成客户端，不改schema、不复制seed/个人运行库、不执行迁移。

## 离线验证

只使用当前安装的Node/TS依赖，最小合成环境，无真实.env读取，无真实worker/DB/网络。用合成树测试缺文件、未知/禁止文件、类型导入旧processor、资源缺失、大小写冲突、外部链接、路径逃逸、输入变更、同目标拒绝和合法清单；不读受限上游实现。真实当前源可作清单/图验证但保存其时间和SHA，因03移动源码导致缺失时要如实说需最终刷新。

正式类型检查须限制第一方解析到stage allowlist，不能回落仓库缺失模块；第三方既有Windows依赖可作为类型前提，保留真实编译结果。旧.next/types不可冒充新构建生成类型。至少跑原video-worker-loop相关第一方测试/模式图测试和新的stage测试，确认公共循环语义未变；有新失败诊断一次并报01，不削弱断言。

不运行Docker/Next实际构建、不启动daemon、不安装/升级/拉镜像、不连接生产/付费/WorkBuddy、不清理原缓存、不commit/push。Linux安装/Prisma引擎/完整Next/镜像每层/真实启动另验。临时文件只写本卡目录，递归清理非必要，保留证据。

交付实际代码+增量diff/哈希+日志+未验项，主代理review后决定正式源接入及实际构建；不能只再交一份设计。
