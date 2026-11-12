# OpenCode 返工交付再验收

时间：2026-11-04（Asia/Shanghai）。统筹 `01a18812-e080-7762-af86-076dbd40a3ff`；用户明确告知“已完成”后恢复验收。当前工作区 `lamp-saas-mvp-next`，分支 `codex/opencode-longrun-20261104`，HEAD `83c4bafe229a513d59dd17842b15082fceb66f18`；实现提交 `13d3b50`、`ec4775f`，报告提交 `83c4baf`。

**结论：部分成果通过，整单仍未通过；不能按现有接续文件直接进入宿主实测或发布。** 原首轮入口与 QA 问题已有实质修复；新候选存在明确失败结算回归，宿主指令与当前审核事实冲突，运行包、隔离构建、重启验证和逐项治理仍需补齐。下一轮复用[原返工单顶部补缺清单](../../../tasks/2026-11-04-opencode-acceptance-rework.md)，不要重做全部 R0–R7。

本轮角色只允许只读业务审查、隔离检查、保全与治理文件；未修改业务实现、测试、运行包、生产、数据库 schema 或迁移，未调用供应商或创建付费任务，未代用户发送任务。原三执行对话仍为本范围只读交接，OpenCode 保持实现所有者。

## 实际验证与可接收成果

| 检查 | 结果与范围 |
|---|---|
| formal 类型检查 | 主代理实跑 `npm.cmd run typecheck:formal`，exit0 |
| 管理员终态与隔离 PG | 主代理实跑两个既有专项，17/17、exit0；没有连接生产 |
| retry/policy/admin/UI 四专项 | 只读子代理实跑，12/12、exit0；网站源码在收尾文档提交前后未变 |
| 新容量终态探针 | 3 个行为用例：2 失败、1 通过，exit1；TAP 含父测试为 pass1/fail3，不能写成业务 3 个失败 |
| 专家时长、Skill adapter | 子代理实跑 4/4、6/6，exit0；不包含下列伪造 prepared 提交入口探针 |
| QA 干净导出 | 独立导出中 44/44、exit0。QA schema、review/qa/evidence/delivery、media/delivery 及两份相关测试共7文件与 HEAD 一致，QA 核心闭包可接收；导出另6文件与当前 HEAD 不同，不能据此证明最终时长修改的完整干净检出 |
| 当前冻结输入 | validator 实跑 exit0、ok=true，两段 ready_for_review；source_review 已 complete、音频 unknown/本次非必需；两段计划审核已有 pass。原两份 prompt SHA、待补请求中的原文保持一致，guide 的待接远端 ID 仍应据实核验 |
| R0 路径保真 | 清单1569条、1569唯一相对路径；本轮排除 budget 路径正文，实核其余1567文件在 archive/extract-check 的大小与SHA，0不符。排除说明与实际路径仍有冲突，见下文 |

本轮不重复全套专家、Skill 或 lint；执行者报告专家135通过/1权限跳过、Skill78/78和3个既有 lint 错误仅作为其报告记录，不能写成本轮统筹独立重跑。

主代理原生日志：`.codex-tmp/orchestrator-rework-acceptance-20261104T102444/`，其中 `formal-result.json`、`terminal-tests-result.json`、`metadata-audit.json` 记录命令、时间、源码和结果。子代理原生日志及只读探针保存于本目录下 `review-evidence/`；探针仅使用合成供应商和独立 embedded PG。

实际委派参数：网站审查 `/root/rework_retry_acceptance` 为 `gpt-6-astra/high/fork_turns=none`；专家/Skill 审查 `/root/rework_expert_acceptance` 为 `gpt-6-sol/medium/fork_turns=none`，暂停后经 followup 恢复。二者均只读业务范围，不能当作其他执行对话已接新任务。

## 必须补齐的行为与交付

1. **P1：明确容量失败被误隔离，未退款。** `apps/web/lib/video/direct/processor.ts:83` 在不重试时把 `model_capacity` 证明交给 `finish`；`store.ts:173` 禁止 @1 对此重试，但 `store.ts:311` 的终态原因白名单又拒绝它。隔离实测 @1、@2 开关关闭均得到 `attention / permit unknown / submits=0 / refunds=0 / balance=90`；预期明确失败、不重投、释放名额并仅退款一次到100。`MODEL_AT_CAPACITY` / `Model at capacity.` 可触发；未分类 `MODEL_OVERLOADED` 走通用 FAILED 的测试正常，不能把所有“overload”都说成已复现。必须补失败→修复→通过与幂等/unknown/completed 保护测试。
2. **P1：宿主指令过期。** `staging/workbuddy-instruction.txt:18` 仍称 source_review pending、validator exit2，19行强制 heard，21行称无 plan pass；这些与当前计划、用户三段完整视觉观看及音频非目标裁定相反。会重复阻塞或改写有效审核、使上下文失效。`workbuddy-staging-instruction.md:29` 也有 pending 说法。应从真实当前计划重写完整接续，保留 prompt 原字节与预算20/10、6+5各一次、前段合格才后段、不重试；本地准备不需要真实平台调用。
3. **P1：宿主运行闭包未交付。** staging manifest 仅7补丁文件、candidateOnly=true；ZIP `92ded1f7…6ef6a` 不能独立安装，历史0.12.0 manifest 的 invalid_source 也不能替代当前包定位。必须定位当前已批准宿主版本，交完整独立 staging 或严格有基线/目标SHA/导入及回滚步骤的补丁运行方案，离线验证闭包，不覆盖现用专家、不把 private_review 包当商用发行。
4. **P1：本地构建与重启验证未完成。** `website-seven-file-manifest.json` 的 processor/store/admin-operations/page 共4/7 SHA已过期。实际 `planFormalBuild()` 报 `Missing approved file: apps/web/app/api/v1/video-calls/[id]/output/route.ts`，旧白名单路径已失效。需按已批准一方来源核对清单和安全隔离输入，不能把三次 guard 报错当最终发布准备。retry 测试目前只是改时间/lease后函数重入，未做自己启动的隔离 worker 子进程退出→新进程恢复；embedded PG 已可用，尚无必须等待外部角色的证据。本轮仍不部署。
5. **P2：最后一道时长入口与诊断展示回归。** `video-production-director/adapters/lampstage/adapter.py:154` 的 submit 信任外部 prepared 映射；合成 `prepared=True`、payload.duration=4 仍实际调用一次 transport。需在 submit 复核当前时长合同，合法5..15与非法值均测，不能只测 prepare。`apps/web/app/admin/video-operations/page.tsx:94`、95行重复渲染“第三方尝试”，一段还显示英文原始观测；应合并为一份中文解释，增加有真实合成 job/attempt 的 UI 回归。
6. **P1 交付治理：台账、安全范围与恢复证据不完整。** 再验收前 Git 展开154路径，而 changes.json 仅21条、与当前154项交集为0；这是提交列表，不是未提交成果逐项处置。source_bindings 修改与 source_audio_scope、专项仍未形成可追溯运行依赖归属。checks 已补10条、state/tasks已到R7，较中途快照有进步，但多项原生日志仍仅写 terminal、源码写 working-tree/clean-export、时间只有日期，不能追溯为当前包已验。R0 清单含 `budget/authorization.json` 及 `budget/.vrd-locks/submission.lock`，与声明排除所有私密授权/预算不一致；本轮只核路径，不读取正文。原归档保持本机受限、不上传、不删除，补真正排除这些路径的普通恢复副本，核已批准媒体的独立备份位置。播放/真人审阅能力预检还只有概述，须给实际已用入口与可用/不可用证据，不伪造观看。

## 保全和唯一下一步

写治理前已保存 `C:/Users/boss0/Lampstage-Migration/continuity-post-rework-20261104T102444`：72份选择性一方源码/文档/checkpoint原件逐项SHA一致，新增三提交bundle验证exit0，bundle SHA256 `45abf6a64bdd66c217d422fd3b7d2d9de833a82ab22abc9f6bbee86045e0695a`。此bundle需原仓库基线1aa8b2a；此快照不含媒体、真实配置、凭据、私密授权或账本，不是全量迁移完成证明。验收与治理结束后另保存增量报告快照，不覆盖原件。

用户下一次手动发送返工单顶部 C0–C5 后，OpenCode 从83c4baf及实际未提交成果补上述缺口；未变化已通过检查复用，真实宿主只阻塞真实调用。完成并通知统筹后再次验收。当前不应发送已有过期 WorkBuddy 指令，不发布 retry@2，不重投unknown或旧片、不新增付费。原生产记录142f728没有在本轮重新联网验证，不能把本地候选写成上线。
