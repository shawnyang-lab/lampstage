# [待验收] Lampstage OpenCode 自主推进总工单

> 2026-11-04首轮执行已交回：实现089f597、报告及HEAD1aa8b2a，统筹实际复核后**整单未通过**。原需求/范围保留，具体缺口见[验收报告](../docs/opencode/2026-11-04/ORCHESTRATOR-ACCEPTANCE.md)；后续由用户发送[定向返工单](2026-11-04-opencode-acceptance-rework.md)，从现有成果补缺，不照下文开工快照重建分支/从零实施。旧执行报告/state原文留存。

> 执行者：OpenCode，按下列阶段逐项实施、自检、修复、记录并继续。当前宿主有 executing-plans / verification-before-completion / code-review 等技能时可沿用方法；缺少技能不安装、不作为停工理由。用户已指定 OpenCode 执行，不再询问执行方式或每阶段是否继续。

**目标：** 接手此前在 Codex 计划推进的已确认工作，完成所有可独立实施的代码、测试、候选集成、发布准备和工作区收尾；对必须依赖真实宿主、外部权限或用户内容验收的事项给出可直接执行的接续材料，继续其他任务。

**架构：** 沿用 WorkBuddy 专家 → 自有视频生产 Skill → Lampstage API/持久 worker → 供应商 → 校验/存储。改动进入现有模块和契约，不另建产品、通用编排平台或替代框架。统筹最终验收；本工单期间 OpenCode 是列明本地文件的唯一执行者。

**技术：** Next.js 14 / TypeScript / Prisma/PostgreSQL，第一方 Python 专家客户端与 Skill，FFmpeg/FFprobe；生产腾讯云香港 Docker Compose，非 Vercel。

## 0. 用户授权、真实工作区与接管

用户最新原话：“既然opencode能用，把你刚才原计划在codex里完成的任务都整理给它跑，给它一个，让它自我检测，自主推进的长任务，让它一口气完成”。这将此前“只做一次只读试跑”的限制更新为本总工单内的实际开发、集成与收尾，不扩大为任意生产或无限费用权限。用户选择在 OpenCode 桌面人工发起；不要为此要求 Codex 继续后台代跑。

用户随后明确：“这次任务也是我来发 以后都是我来发 你整理好了 给我就行”。本次及以后任务由用户手动发送；统筹只提供工单和验收材料，不自动代发、续发或后台启动。本文件被用户实际发送后，OpenCode 在同一任务内按以下阶段自主推进，不需要每阶段重新派发。

**唯一真实开发入口：**

```text
C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next
```

已实际核验该目录是 linked worktree：git-dir 在旧仓库 `.git/worktrees/lamp-saas-mvp-next`，与 common-dir 不同，且非 submodule。**复用现有隔离，不再创建嵌套 worktree。** 当前分支 `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`；未提交成果不在该 HEAD 中。

- 旧 `lamp-saas-mvp` 是迁移原现场，不在其 master 上开发。
- Temp 下的 `audit-snapshot` 只用于两轮试跑，权限仅允许固定检查和输出；**不要在那里实现本总工单，也不要改它的权限来当正式源码。**
- 本次允许修改 `apps/web/` 中列明功能、`video-production-director/`、`workbuddy-expert/` 的第一方实现和相关测试，以及根治理/本工单/对应交接文档。按每阶段文件清单最小增量修改。
- 不改 Prisma schema/迁移、生产设置/数据、真实 env、`.git` 内部文件、受限 Hypit、认证或私人记忆。Git 正常分支/提交命令按下文范围使用，不直接编辑 Git 元数据。
- 统筹已实际通知原网站 `01a187f7-cf98-7b61-a0d1-23e1fa2f9514`、新 Skill `01a1a1cc-7f96-75f2-a486-0498b38b5300`、新专家 `01a1a1c5-2de9-7df1-b98a-e522a262132c` 暂停本工单范围的并行写入，保留其成果供本次接收。其身份保留为交接和专业咨询；当前任务执行所有权以本工单与角色表接管节为准。
- 统筹 `01a18812-e080-7762-af86-076dbd40a3ff` 保留需求裁决及最终验收。OpenCode 没有 Codex thread ID 或跨聊天工具，不伪造身份、消息已发送或回执。

## 1. 开始前必须恢复的项目事实

按顺序读 `AGENTS.md` → `PROJECT_CARD.md` → `PROJECT_GUARDRAILS.md` → `docs/THREAD-COORDINATION.md` → `docs/STATUS.md` → 根 `HANDOFF.md` → `docs/OPENCODE-HANDOFF.md`。再读本工单各阶段所列文件，不吞读全部历史归档。

主 PRD 为 `docs/product/2026-10-21-lampstage-platform-prd.md`，架构导航 `docs/SPEC.md`，决定在根 `DECISIONS.md`，恢复在 `docs/RECOVERY.md`。旧文档的迁移全面暂停、旧负责人/平台快照不能覆盖后续用户决定。

必须保持以下事实：

1. 电商参考复刻、人物/商品/场景受控调整、同片复用、商品自主策划都是方向；不是仅灯具生图，不另做专家生成器。
2. 已上线账号新增/停用/软删除、管理员平台/第三方双 ID、整数 5–15 秒、输出目标 ±1 秒含边界/有效竖屏/完整解码、诊断页改版。账号删除用户已实际验收，不再重复删除测试。
3. 三条旧六秒视频已用原供应商结果恢复技术 completed；用户拒收动作内容，候选 2 较好也未接受。不能重生成旧任务、接受旧片或补造历史供应商响应/下载 URL/账单。
4. 当前记录生产 `20261102-duration-diagnostics-01`，源码 `142f7280aaf0ff7984d27c70727e327cdcf9a061`；这是历史发布证据，不是你本轮重新核线上。失败观测新候选和 retry@2 未上线。
5. 本次目标为完整复刻参考片**看得见的动作、顺序和剪辑**。用户已看完源片、6 秒 guide、5 秒 guide 的完整画面；声音不重要，保持 unknown/本次非必需，不再求听音或捏造 heard/no_audio_track/pass。
6. 服装实测总20 Token、每段10，6＋5秒各至多一次、先前段合格才后段、无自动重试、`delivery_policy` 缺省；unknown 只查原 ID。tz-huaping 独立 Pilot 另有每段5/总10、仅一次 prepare 的范围，不混项目/资产/预算。
7. 技术、代码测试、宿主安装、生产上线、实际内容接受是不同完成层次。mock 闭环不等于真实 Provider；没有产物不写动作通过。

## 2. 自主执行循环与断点记录

开始后先建 `.codex-tmp/opencode-longrun-20261104/`，将实际运行记录放这里。正式报告放 `docs/opencode/2026-11-04/`。均不包含凭据、签名 URL、私密授权正文或原始供应商响应。

创建并持续维护：

- `state.json`：实际工作区/分支/HEAD、原生 session ID（工具未提供则 unknown）、开始/最近更新时间、当前阶段、最后完成动作、下一具体命令、各任务状态、实际调用账目摘要、阻塞。
- `tasks.json`：T0–T8 每项用 `pending/running/ready_for_review/blocked/deferred`，列文件、依赖、证据和下一步。不要代统筹将实施卡写已完成。
- `changes.json`：路径、开工 SHA、修改后 SHA、来源为原成果/本次新增/本次修复、任务 ID、测试和提交归属。
- `checks.jsonl`：每次实际命令、工作目录、开始/结束时间、退出码、通过/失败/跳过、原生日志位置、检查的源码 SHA。示例数字不能代真实结果。
- `blockers.md`：问题、证据、已尝试、影响范围、需要哪个角色提供什么、解除后的唯一下一步。
- `NEXT-ACTION.md`：压缩或换会话后可直接恢复的当前状态与下一步；真实平台操作必须写稳定 request ID/原 task ID 和是否已发生，避免重复执行。
- `external-intents.jsonl`：任何真实外部副作用调用前先记意图/项目/修订/稳定请求ID及已知原ID、工具/次数/预算和非敏感输入/quote SHA；调用后追加脱敏回执及confirmed/failed/unknown。空账不代表零调用，未结束intent按可能已发生处理，先安全核原请求，不重投。

**随时可切回 Codex 是本次及以后任务的完成条件。** 先读[长期中断与接回规约](../docs/maintenance/CONTEXT_MAINTENANCE.md#6-执行中断与随时接回长期规则)。统筹已准备 `recovery-anchor.json` 和执行前 `NEXT-ACTION.md`；它们仅是统筹接收基线，不是你已完成T0。开始时先核实际文件；若发现执行者新断点/结果，不覆盖为旧基线。

每次可写动作前记录目标文件的开工SHA/可恢复原版本和步骤ID，动作后尽快记实际差异、新SHA/验证与下一步；长检查启动前先落running及脱敏日志位置，不等阶段结束才记账。checkpoint按序号/时间写临时文件、校验后替换并保留上一有效版本；跨文件更新不算整体原子。每个可独立验收小阶段把允许的非敏感文件/差异/记录做仓库外带SHA快照，沿用锚点记录的安全本机备份父目录，不复制秘密或覆盖旧快照。

发生模型/宿主中断时无需假设能写最终总结：续接者先确认原执行不再双写，保全中断现场，再核开工基线、最后有效断点、原生结果与实际文件。未记账/半写差异标interrupted/unverified，外部结果不明先unknown查原ID；已验证且源码未变的步骤不重做。只有任务准备或没有checkpoint不能断言已经/没有发生平台调用。用户继续负责所有新派工，统筹不自动代发或后台切换执行者。

对每个可做任务遵循：理解现状/差异 → 用有意义的失败用例定位 → 最小实现 → 专项验证 → 必要集成验证 → 独立读 diff 对照需求 → 修正 → 落盘 checkpoint → 自动进入下一项。文档改动不写镜像实现测试，验证链接和事实即可。

- 读到旧错误先区分已被后续证据解除，避免重复问用户。
- 初次测试失败先保留输出，定位产品回归、原基线、缺依赖或权限。最多两轮有证据的修复尝试；仍不清楚则登记单项阻塞、继续其他任务。不要盲重试或为了绿灯改弱断言。
- 检查通过且源码没有变化时不重复全量跑；新增改动影响相应模块时再跑对应测试。
- 一个外部阻塞不结束整轮，也不写“是否继续”。所有可做独立任务均已交付，才汇总返回。
- 不用 sleep、循环查询无变化结果或虚构心跳制造“持续工作”。恢复时先读 checkpoint 和实际文件，不从头重做。
- 可用子代理时仅派独立文件、只读审查或无共享状态任务；同一文件唯一写入者。只有实际运行记录才能报告模型/推理参数；宿主无该能力就自行串行完成。

## 3. T0：接收完整现场、保全、建立本次基线

**文件/输入：** 当前 Git 工作区、`docs/maintenance/WORKSPACE_GOVERNANCE.md`、`tasks/2026-11-03-next-phase-baseline.md`、已有迁移记录；不读秘密文件正文。

- [ ] 核 cwd、Git branch/HEAD、status、staged/unstaged、untracked、worktree/stash 名单。记录当前有哪些不是本次新增，禁止覆盖或重置。
- [ ] 开工前将允许修改的现有第一方文件、tracked text/binary diff、未跟踪清单和必要被忽略测试/非敏感项目证据做可恢复归档并逐项核 SHA。只列秘密路径和配置状态，不读取/复制其值。旧外部全量备份继续保留，不为本次开发重做含秘密的分发包。
- [ ] 特别纳入被现有 ignore 覆盖的 `workbuddy-expert/validation/` 新测试、必要 `projects/kids-clothing-source-visible-test-20261103` 的非敏感计划/媒体来历/审核证据，不包含其私密预算授权正文、旧账本或 memory。保留原媒体，不重压缩、换行归一或大规模移动。
- [ ] 保存后从当前 HEAD 在**同一 linked worktree**建本次 `codex/opencode-longrun-20261104` 分支，保留全部文件内容和 staging。若同名已存在，先核本次 checkpoint/归属后恢复，不删除/覆盖分支；不能切安全新分支时保存现场并先做只读独立任务。
- [ ] 核本机 Python/Node/FFmpeg 与现有依赖。优先使用已有环境；缺依赖时使用本地锁文件安装到当前开发目录，不改变版本，不装新的业务依赖。禁止用启动本地网站脚本带起未知 worker 或连接生产数据库。
- [ ] 首轮 OpenCode session `ses_e5e071a53ffeQiLrHzgA58NBPL` 已跑24.5分钟；用户随后人工续跑已产 `outputs/RESUME-VERIFICATION.md`。其临时目录为 `C:/Users/boss0/AppData/Local/Temp/lampstage-opencode-pilot-20261103T230215/audit-snapshot`。最新实际结果：专家131运行/130通过/1因 Windows symlink 权限跳过，Skill76通过，validator exit0/errors=[]/generation_authorized=false，186源文件及7交付/16ZIP成员一致。读核这些证据后把重复只读试跑标为已接收，不无故重做全部初始审查；后续代码变动仍需新验证。

**验收：** 有来源清单、完整可恢复的允许范围备份和初始状态；真实开发根正确；先前成果没有丢失或被写成全部已提交。

## 4. T1：完成网站失败信息贯通候选的集成与发布准备

**依据：** `tasks/2026-11-03-provider-status-connectivity.md`、`tasks/2026-11-03-website-owner-receipt.md`、`tasks/2026-11-03-platform-acceptance-audit.md`。

**现有文件：**

- `apps/web/lib/video/direct/contracts.ts`
- `apps/web/lib/video/direct/processor.ts`
- `apps/web/lib/video/direct/store.ts`
- `apps/web/lib/video/admin-operations.ts`
- `apps/web/app/admin/video-operations/page.tsx`
- `apps/web/scripts/tests/admin-terminal-observation.test.ts`
- `apps/web/scripts/tests/direct-terminal-observation-postgres.test.ts`

- [ ] 比较当前7文件与网站所有者隔离分支 `codex/website-terminal-owner-20261103`（同目录 `.codex-tmp/website-terminal-owner-20261103`）及其 manifest。原所有者只在隔离测试追加5项保护，不能只带当前工作区早期版本而漏掉其测试，也不能整目录覆盖。先保存目标原字节，再选择性接收差异。
- [ ] 复核 failed 只来自认证原账号/原 taskId 精确匹配；read_error/HTTP超时/未知不能作失败；已有 completed 观测不可被后续 failed 覆盖；失败观测与结算/退款/permit/revision 原子且幂等。
- [ ] 原因仅白名单 `provider_task_failed/execution_timeout/model_timeout`；不保存原始消息/URL/秘密。`failedObservedAt` 是平台观测时间，不能标成供应商内部失败时刻。管理员区分供应商终态/平台收取/质量拒收；历史未知原因不回填。
- [ ] 已有实现符合则不重写；有实际缺陷才补最小代码及独立行为回归。检查自然失败展示与质量/收取优先级，不造付费失败任务补证据。
- [ ] 在隔离合成 PostgreSQL 跑已有终态专项和关联回归；typecheck:formal、修改文件 lint。测试数据库仅使用临时合成数据，不读取生产连接串或真实环境文件。
- [ ] 形成 `docs/opencode/2026-11-04/website-candidate.md`：最终文件/SHA、原所有者差异接收情况、实际测试、候选构建步骤、回滚对象和准确待发布项。适用时构建白名单候选并记真实产物；构建失败如实记录，不修改生产。

**完成标准：** 可复核候选及相关检查齐备；不把本地通过写上线。生产切换未由本总工单新增授权，停在可发布包/明确步骤，并继续T2。

## 5. T2：真正对齐专家与 Skill 的连续整数 5–15 秒合同

**依据：** 用户有效决定 D-20261102-02，平台已上线，而本地仍存在旧档位。

**已定位文件：**

- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/validate_plan.py`（当前有 `output not in (4, 5, 6, 8)`）及其调用/新建计划入口。
- `video-production-director/scripts/providers/registry.py`（当前Lampstage min4/max8/options4,5,6）。
- `video-production-director/adapters/lampstage/adapter.py`（同样旧能力及6秒“不可靠”历史元数据）。
- `video-production-director/scripts/planning/pilot_gate.py`、`video-production-director/tests/unit/test_engine_quality.py`、`tests/unit/test_lampstage_adapter.py`。
- 专家新增独立测试 `workbuddy-expert/validation/test_duration_contract.py`；如实际已有同名，先读并在原风格追加，不覆盖。

- [ ] 定向查全第一方新请求的校验、registry、adapter、schema、manifest、使用说明，区分通用能力、平台声明和旧任务兼容。只改本合同相关条目，不批量替换所有4/5/6数字。
- [ ] 先添加可复现的行为测试：5..15每个整数在两种输入模式下可计划/路由；4、16、5.5、负数、NaN/Infinity、bool、错误类型在新请求拒绝；历史4秒已有任务的读取/恢复路径保持。整数语义与服务端一致，不误拒JSON数值5.0。
- [ ] 最小实现一个有明确来源的合同边界或保持现有合适位置；避免registry与adapter继续分叉。请求时长范围与输出±1秒容差分开；画幅/分辨率使用当前平台合同，不能凭开放范围声称任意模型能力。
- [ ] “6秒不可靠/仅5秒稳定/模型上限5.17秒”只保留为被后续证据修正的历史；不能作为强迫本次降成5秒的全局门禁。`availability/external-unverified`、真实Provider/宿主尚未验收的状态保留，不把新档位支持写成全部实测通过。
- [ ] 如果改动触及旧断言，明确说明旧合同已由用户新决定替代，增加独立新覆盖；不得削弱QA证据/晋升断言。跑相关专家测试和Skill完整回归，记录数量变化。
- [ ] 更新模块内合同/交接；产 `docs/opencode/2026-11-04/duration-alignment.md`。

**完成标准：** 实际代码和测试对齐5–15，历史兼容保留；不是只改文档或预检输出。

## 6. T3：完成动作实测的可执行接续材料，条件满足即继续原授权实测

**依据/输入：** `tasks/2026-11-03-source-visible-realtest.md`、`tasks/2026-11-03-source-visible-replica.md`、`video-production-director/docs/QA-EVIDENCE-CONTRACT.md`、新Skill `docs/2026-11-03-audio-visual-contract-review.md`；专家 `workbuddy-expert/reports/source-visible-realtest-20261103/takeover-20261103/REPORT.md`、7文件manifest、final-local-bindings、16成员review ZIP和`workbuddy-resume-scoped-audio-20261103.txt`。

**冻结对象：** 本地project `project-6e5ad373465f46a9bd987c71d8f9d060` / revision `revision-02b33c16f36e47b8923f04b41d465315`，目录`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103`。source/guide1/guide2 SHA以最终证据为准；两prompt原CRLF SHA `dc2d072c…b9dd0d` / `09f02d22…7076f`。原两段plan_context `b50b436b9edd7107622c59d1b6e1ef367c831040c02f75eeb1479bfbe482d135`。

- [ ] 读核7文件manifest、两条最终plan_review及真实证据，source_audio_scope局部例外继续严格绑定project/revision/三媒体/真人消息；默认项目听音不放宽。T2改变运行代码不能静默更改冻结计划；如确须更改计划内容，真实重新审阅、重算上下文、追加新事件，旧记录保留。
- [ ] 核review-only ZIP不是安装包。定位真正客户MCP/运行包的显式构建manifest与许可/来源白名单，将新增helper和修改运行文件列入最小staging候选；补缺模块/打包声明的真实缺陷。只能在独立staging构建和验证，不覆盖现用WorkBuddy安装或客户配置，不整包替换旧未知文件。
- [ ] 为本次prepare形成一个可直接照做的宿主接续文件：准确项目路径、包/两运行文件SHA、validator命令、latest_plan_review检查、稳定request ID、两guide的已核SHA/当前真实平台ID状态、六参考顺序、完整prompt、20/10上限、未知恢复、停止条件和回执格式。不再要求用户重新听音、确认观看或重复批同一预算。
- [ ] 核正确客户工具 `vrd_prepare_platform_video` 等是否在当前宿主真实可用。旧 `create_video_job/prepare_video_job/render_video_job` 不是替代入口；公开health/capabilities不证明认证。缺工具时写准确工具清单/宿主缺口并交WorkBuddy现有路径；不通过拼HTTP、提取密钥、改接口或模拟回执绕过。
- [ ] **原本次20/10、每段一次授权不因换宿主失效。** 若确有正确已认证客户工具、现有本项目支持的授权记录、输入审核/包版本/权利前置都真实满足，可以在原范围推进；缺任一则只把本项外部执行标blocked，继续T4等独立任务。秘密通过原生入口配置，不读取私密授权正文或旧账本来猜状态。
- [ ] guide先核同账户、同SHA的真实可复用ID；确无ID时仅按原实施卡M09/M10各至多一次必要上传。成功或unknown不重传，不混用tz-huaping已用完的上传许可。准确quote和request_sha256必须来自真实客户prepare，报价超单段10/总20停止，不能拿本地manifest或plan_context冒充。
- [ ] 原授权实测按seg1一次→完整视觉/技术/人物商品/可见动作E01–E06-S1/切镜/近景末态→对照原guide2无实质冲突→seg2一次。`delivery_policy`不出现，不用bounded_retry@1/@2。unknown只查原ID，绝不重投。动作阶段独立continue/stop绑定真实artifact/version/SHA及证据；声音unknown本身不阻断本次后段，最终六层不伪写pass/accepted。
- [ ] 没有真实播放/观察能力时不把抽帧、ASR或读metadata冒充完整播放；如已有真人确认只覆盖输入，不推导输出动作通过。前段动作/技术/末态/人物商品不合格或unknown即停后段，不为凑整片消费。
- [ ] 组合片另核独立版本/SHA/完整时轴，不拼两段QA当整片pass。用户最终是否接受只由真实反馈记录；不自动accepted。输出不完整也要保留结果和失败证据。
- [ ] 产 `docs/opencode/2026-11-04/action-realtest-status.md`，精确分开本地代码、候选包、宿主、prepare、生成、审片、实际费用与unknown；不能把待发宿主指令记作已执行。

**完成标准：** 可做的代码/构建/接续材料全部交付；真实调用若具条件则在原授权内做，若不具条件留明确外部动作并继续。原始7文件SHA只用于接收基线，后续必要修复必须有差异理由、版本和新测试，不能无记录改坏已验收保护。

## 7. T4：修齐 retry@2 / 持久告警候选的实现与关键回归

**依据：** `tasks/2026-11-03-retry-v2-review.md`、`tasks/2026-10-28-video-bounded-retry.md`、原@2候选/迁移manifest；当前线上@1最多3次。

**候选来源：** 旧工作区`.codex-tmp/retry-v2-20261102`、分支`codex/20261102-retry-v2`；备份`C:/Users/boss0/Lampstage-Migration/lampstage-20261102-175123/audit/worktree-09-working.patch`。只读取实际审查需要的第一方代码/测试；不读其env或受限目录，不直接执行整份旧补丁覆盖T1。

**主要模块：** `apps/web/lib/video/direct/`、`apps/web/lib/video/backend-runtime/`的重试/状态变迁、管理员告警API/UI；测试`retry-v2-policy.test.ts`、`retry-v2-postgres.test.ts`、`admin-retry-alerts.test.ts`、`admin-retry-alerts-ui.test.ts`。确切源清单先从候选diff提取并归属，不凭猜测把整个分支作为新基线。

- [ ] 保存T1后当前文件，逐文件按候选原base三方比较接收@2增量，保留已验收失败观测、5–15/质量门、原@1与旧任务兼容；冲突按语义解决，不整文件复制或对受限历史盲cherry-pick。
- [ ] 用合成供应商、隔离PG和独立临时worker验证：submission_unknown、read_error、未知状态均不重投，保留permit/账号隔离，恢复只GET原taskId。
- [ ] 验供应商completed＋collector/download抛错：保留真实成功观测，收取失败不能改成供应商失败/另起生成，账务/退款按原合同，不误收或误退。
- [ ] 验两模式 A,A,A,B,B,B,B,B 上限、账号耗尽/unknown名额及有C时的合法选择；原请求一次计费、最终失败仅一次退款、成功不退款、同request重复和改策略冲突、告警持久幂等及独立UI展示。
- [ ] 验30/120退避的实际计算、持久nextAttemptAt、开关关闭不发送；用隔离进程真实退出/重启或等价可证明的worker生命周期夹具核重启恢复，不把手改lease后再call叙述成进程重启。
- [ ] 先让缺失边界测试真实失败，修最小实现再验证；不得用真实供应商跑8次补证据，不把已有通用agent-core测试代替direct PG专项。
- [ ] 跑T1和相关时长/质量/恢复回归，核@1与默认单次未变。专家若支持@2，必须选择@2才一次预留8单位，预算/恢复/幂等全覆盖；本次6＋5动作实测仍禁止它。
- [ ] 产精确候选manifest/文件SHA、测试/构建/隔离重启证据和上线阻塞表 `docs/opencode/2026-11-04/retry-v2-candidate.md`。无新schema/任意依赖。

**完成标准：** 关键缺口被实际代码及隔离证据解决，或具体不可独立解除的环境阻塞已定位。@2仍候选，不因本地全绿自动部署/改变既有任务策略。

## 8. T5：结果驱动的专家通用能力与 Provider 闭环

**依据：** `tasks/2026-11-03-source-visible-realtest.md`阶段3、现有专家源分析/计划/审核/复用实现、Skill模块PRD/SPEC、`adapters/lampstage/adapter.py`。

- [ ] 先对照已暴露的真实缺口，检查任务开始时是否预检“能否完整正常播放/是否有可用真人审阅路径”，避免生成前才发现。能用现有入口表达就复用，不重造框架；需补代码时独立测试能力缺失/真实人类绑定/方法不得冒名。
- [ ] **动作通用优化的业务行为必须等待本次T3真实输出证据。** 有输出则把源可见事件/切镜建模、plan-prompt一致性、分段末态/衔接、逐事件输出核查的实际改善与失败逐项映射成规则、最小实现及回归；无输出则交可执行验证设计和明确依赖，不提前硬编码本例或宣称已沉淀成功。
- [ ] 不将儿童、连体衣、具体7切点、固定项目ID/SHA当通用规则。本次audio_scope固定白名单是局部补丁；若实现通用范围契约，必须保留当前有效绑定且新增缺证据/跨项目/变更媒体/撤销/过期等独立行为测试，不能直接取消绑定。
- [ ] 对现有正式Provider接入按已有SPEC补本地可做的请求归一、状态分类、unknown恢复、来源/版本与预算一致性；使用注入合成transport测试，不把它写成真实供应商闭环。缺契约的功能只列具体接口差异，不扩业务、引新供应商或执行付费“探测”。
- [ ] 同片复用要区分复用分析与新素材/结果仍需审核；用独立非敏感合成或已有可用参考设计泛化回归。第二条参考片新增生成没有本次预算授权，不启动；记录所需范围留下一阶段。
- [ ] 交付模块文档/必要代码/测试及 `docs/opencode/2026-11-04/expert-capability.md`，按“已实现/离线验证/宿主安装/真实内容/泛化”分层，不把部分完成写商用。

## 9. T6：未提交成果分类、可恢复整理和选择性提交

用户先前明确要求：大量未提交内容由统筹按方向判断，合适的提交，不一致的去掉，实在无法判断用通俗语言交用户。本次把可独立判断与执行转交OpenCode，保留未知成果。

- [ ] 以T0初始清单＋本轮changes台账逐项区分：可发布代码、候选代码、测试/治理文档、本地配置数据、大型媒体、可再生成缓存、待决重要成果。按实际内容与引用判断，不按文件名删除。
- [ ] 已确认合方向且相关验证通过的代码/文档可在本次独立`codex/`分支分批选择性本地提交；沿用用户原有“提交或保全整理”的授权。先审暂存差异/秘密/范围，不`git add .`、不夹带未验@2或媒体/授权。每批记录实际commit、测试和所含任务，不改master/main、不push、不rewrite历史。
- [ ] 旧被忽略但必要的新测试/源码不能漏交：逐个记录并选明确路径暂存，必要时仅为这些第一方源文件加窄例外；不放开整个projects/validation/integration忽略，更不能提交真实媒体或配置。
- [ ] 与方向不一致、来源未核、测试未证或冲突无法安全分离的内容保留可恢复归档与原路径；给清晰通俗说明“改了什么、影响什么、为什么保留/暂不合入”。未经内容及引用核实不删除源文件，不对原工作区/备份作不可逆清理。
- [ ] 允许清理本轮新建、已明确可重建且可恢复的临时生成物；Windows删除前核绝对路径在本轮允许目录内，不跨shell拼递归删除。诊断证据和原成果不能为了Git干净而删掉。
- [ ] 查看stash/worktree/未推送提交记录，不自动pop、merge或移除分支。远程master已知有分叉成果，不能覆盖；GitHub同步如需后续做，先核私有与远程，另交reviewable候选，不把本次本地整理当已上传或跨设备已恢复。
- [ ] 产 `docs/opencode/2026-11-04/workspace-disposition.md`：每批保留/本地提交/归档/待决清单、实际commit、忽略的必要资产、秘密配置仅路径状态、尚未消除的数据风险。

**完成标准：** 每项重要未提交成果都有可恢复归属和去向；可安全本地提交的已实际提交，无法判断的仅列真实少数待决。不声称旧所有worktree都干净或全部资产已迁移。

## 10. T7：全局文档与交接收尾

允许按本次授权更新`AGENTS.md`、`DECISIONS.md`、`HANDOFF.md`、`docs/STATUS.md`、`docs/OPENCODE-HANDOFF.md`和本工单的执行事实；不改用户目标，不复制PRD造成新权威。角色表的身份/授权变化只登记真实发生，不编造统筹批准或回执。

- [ ] 将当前入口中仍误写“本机全面迁移暂停/只读试跑/等待重复听音/预算未批”的状态改为新事实，原历史保留清晰日期/取代说明。
- [ ] 分项目区分服装20/10与tz-huaping10/5，仅prepare的Pilot不得被混成可生成。旧失败观测/未部署候选不能写已上线。
- [ ] 更新根HANDOFF，使完全没有聊天的新会话能识别真实工作区、当前分支/commit/未提交项、任务状态、报告/日志、配置恢复和下一项具体动作。
- [ ] 检查本次新文档内链接/文件存在、SHA及数量，秘密仅写配置状态；不为文档修订重复跑无关全部测试。

## 11. T8：最终独立验收、自检与交付

按实际改动选择必要检查；以下是当前仓库真实命令，**不存在的`typecheck`/`video:test`不能虚报执行或擅自创建空脚本过关**：

```powershell
# 在 apps/web；优先使用 npm.cmd，避免PowerShell脚本策略影响
npm.cmd run typecheck:formal
# 同一 PowerShell 会话：启用现有隔离夹具所需的已存在迁移字段，非生产 migrate
$env:ADMIN_RELEASE_FIXTURE_SCHEMA = '1'
$env:ADMIN_RELEASE_FIXTURE_POOL = '1'
npx.cmd tsx --test scripts/tests/admin-terminal-observation.test.ts scripts/tests/direct-terminal-observation-postgres.test.ts
# T4候选集成后使用真实存在的retry专项文件
npx.cmd tsx --test scripts/tests/retry-v2-policy.test.ts scripts/tests/retry-v2-postgres.test.ts scripts/tests/admin-retry-alerts.test.ts scripts/tests/admin-retry-alerts-ui.test.ts
npm.cmd run lint

# 在仓库根
C:/Python314/python.exe -X utf8 -B -m unittest discover -s workbuddy-expert/validation -p 'test_*.py' -v
# 在 video-production-director
C:/Python314/python.exe -X utf8 -B -m unittest discover -s tests -q
```

- [ ] 先确认命令文件实际存在及PG夹具只用隔离数据库；缺项修真实任务所需环境或写准确阻塞，不连接生产代测。
- [ ] 全量lint已知3个历史错误、旧视频回归历史33失败是基线线索，须按当前实际名称区分新旧。新增回归必须修；已有小范围且可独立验证的问题可单独最小修复，不能无关大重构、删断言或为绿灯篡改产品规则。
- [ ] 最终回读需求→diff→测试→报告，验证无意间扩大重试/扣款/权限、无秘密/受限依赖、无丢弃原现场。适用的正式构建必须用第一方白名单和隔离输入，不能打包整个脏目录；没有真实成功不写构建通过。
- [ ] 完成`docs/opencode/2026-11-04/FINAL-REPORT.md`与`NEXT-ACTION.md`：已实现/实际验证/已提交/候选/未上线/外部阻塞/需用户决定分别列，附commit或逐文件SHA、实际命令、失败/跳过理由、下一角色/具体动作。
- [ ] 核`tasks.json`无可独立执行却仍pending的项目；若还有，继续做。blocked必须有可复现证据、已尝试和明确解除条件；未生成、未付费、未上线的项目保持真实状态，不以“总工单结束”抹掉它们。
- [ ] 所有可做工作均已交付后在OpenCode聊天一次性用通俗中文汇报：做成什么、真实测试结果、还缺谁做哪一步、用户是否真的要决定。不要再提出“要不要继续”。

## 12. 外部边界与最终结束条件

下列动作不能仅由“长任务”推导授权：生产切换/生产数据修改、任意数据库迁移、未批准的新依赖协议、原预算外新生成/自动重试、覆盖远程/force push、删除未知成果、改认证配置或提取密钥、接受用户未接受的候选。

已经存在的明确授权在其原范围继续有效，例如本次服装20/10各一次、tz-huaping仅一次prepare；不要因OpenCode接管重复申请，也不能把两个授权相加或串用。工具/宿主/原生凭据入口缺失时给具体可执行交接，继续其他任务；无法完成最终人类审片时保留候选和验收清单。

**结束条件：** T0–T8所有可独立执行的部分均已实现并有实际检查和可恢复交付；剩余只是真实外部依赖/用户内容裁决，并已给准确下一步。不是“写了计划/跑了一个测试/CLI退出0/所有项目都标DONE”就完成。

## 统筹准备与转交记录

本工单由统筹编制并完成只读范围复核；当前真实开发所有权已通过工具实际同步原三个执行对话，不代表OpenCode已接单或总任务已执行。用户将在OpenCode中打开真实`lamp-saas-mvp-next`并发送执行本文件的指令；接单、原生session、实际代码和结果由OpenCode写入上述state/报告后才登记。统筹本次只写治理、总工单和交接，不代写业务实现。
