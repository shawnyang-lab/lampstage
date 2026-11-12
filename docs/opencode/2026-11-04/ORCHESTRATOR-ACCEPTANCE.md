# OpenCode 长任务统筹验收

> 本文保留首轮1aa8b2a的历史结论。返工已交到83c4baf，当前以[返工再验收](ORCHESTRATOR-REWORK-ACCEPTANCE.md)和[原工单顶部C0–C5](../../../tasks/2026-11-04-opencode-acceptance-rework.md)为准；不照本文旧缺陷清单重做已完成修复。

时间：2026-11-04（Asia/Shanghai）；统筹 `01a18812-e080-7762-af86-076dbd40a3ff`。用户告知长任务已完成后，统筹独立读差异、复跑相关检查并核对任务范围。原执行报告及 checkpoint 已原字节备份，不覆盖其当时结论。

**结论：阶段成果可保留，整张总工单未通过最终验收，需要定向返工。** 当前分支 `codex/opencode-longrun-20261104`，HEAD `1aa8b2a4aba28aea06752dc35b828f7b8b6e581a`；实现提交 `089f597`，报告提交 `1aa8b2a`。未将本轮候选批准上线；统筹未执行部署、付费调用、业务代码修改或任务代发。

## 已独立验证的成果

| 检查 | 统筹本轮实际结果 | 能证明的范围 |
|---|---|---|
| `npm.cmd run typecheck:formal` | exit0 | 当前工作区 formal 类型检查 |
| 管理员终态 + 隔离PG专项 | 17/17，exit0 | 当前网站候选及五项原所有者保护已带入 |
| 专家全套 | Ran133，132通过、1因Windows符号链接权限跳过，0失败 | 当前工作区既有覆盖；执行报告“133通过＋1跳过”的计数应更正 |
| Skill全套 | 76/76，exit0 | 当前工作区；不证明只检出提交也通过 |

原生日志与源码摘要：`.codex-tmp/orchestrator-acceptance-20261104T075117/verification-results.json` 及同目录 `typecheck.log`、`website-tests.log`、`expert-tests.log`、`skill-tests.log`。未重复无改动的历史lint；执行者报告3个既有错误，不能称lint通过。上述检查没有覆盖下列真实入口与提交依赖问题，测试全绿不能替代需求逐项核对。

## 需求与行为：必须修正的缺口

1. **P1：原创模式未完成5–15秒。** `original_call_contract.py:101` 仍要求5/6/8，`original_bindings.py:148,194`同样保留旧档位。统筹实际调用纯本地 `parse_original_input(..., preview=True)`：5/6/8及5.0可用，7和9–15全为 `invalid_duration`。原计划新helper与2项测试未覆盖真实原创入口、初始化/计划/prepare路径。证据 `duration-entry-probes.json`，无网络调用。
2. **P2：历史4秒读取发生回归。** 当前 `validate_plan.py:311` 将新范围用于legacy @1，导致 `expert_status.py:73`提前返回空分段。相同合成4秒计划：基线validator/status均ok且1分段；当前output_duration、status不ok且0分段。只读状态/恢复指引须保留，不能因此放开新4秒提交。原ID直接recover路径尚未发现被阻断，不夸大为所有恢复均失效。证据 `legacy-and-commit-closure-probes.json`。
3. **P2：Skill入口校验不一致。** 两种operation下字符串`"5"`被registry拒绝，却因 `pilot_gate.py:46`先float()而ready=True；adapter.prepare/submit对4/16/5.5/bool/NaN/Infinity/字符串/None均调用了合成transport。它是本次要求补齐但仍保留的缺口，不冒称新引入。需真实入口的正负行为测试，非法输入在transport前拒绝。证据同 `duration-entry-probes.json`。
4. **T4不是已证明的外部阻塞。** `retry-v2-candidate.md`列出的三方集成、unknown/download/进程重启/退避/开关/manifest缺证据，正是总工单T4要求本地完成的工作。候选来源可读，尚无实际尝试失败或不可解除环境限制，不能只转交网站负责人就结束。生产不切换是正确边界，与本地未实施分开。
5. **T3真实生成可阻塞，但本地交接未交全。** 现有3条概述缺最小staging/构建白名单、包及实际运行文件SHA、精确validator/plan_review检查、稳定本地请求标识和远端ID状态、六参考顺序/原字节prompt、停止及回执格式。真实宿主工具不在当前会话不妨碍先完成这些本地内容。不能再把历史review-only ZIP当安装包。
6. **T5仅部分可接收。** 无真实输出时暂不沉淀动作通用规则是正确的；但开工时的播放/真人审阅能力预检、已有Provider合同本地闭环核对仍缺实施或明确已有实现证据。保留真实输出依赖，只补独立部分。
7. **T1离线代码可保留，发布准备不完整。** 五个运行文件与原网站所有者核定内容一致，五项保护均接入；但缺最终七文件SHA、明确安全构建输入/步骤/实际产物或真实环境限制，回滚缺冻结compose/收据/镜像定位。不能当可直接发布包。

## 成果保护与可恢复性：必须修正的缺口

1. **P2：提交依赖闭包不成立。** 已提交 `test_engine_quality.py:67`期待fail/userAcceptance，HEAD内 `scripts/review/qa.py`却仍返回unknown/acceptance；新QA实现及evidence helper仍在未提交现场。统筹只把HEAD的真实QA源码加载进内存，运行该已提交测试，实际1失败（unknown != fail）。这不是完整clean clone测试，却足以证明该提交依赖工作区外的未提交实现。应保全、审查并选择性接收真正依赖，不能改弱断言。证据 `head-qa-closure-probe.log`。
2. **P2：OpenCode T0归档不具路径保真恢复条件。** ZIP完整性及整体SHA可读，但886成员仅796唯一名，49种重名，所有成员均被扁平化，如12个README。未见逐文件源路径映射/解包比对；必要ignored测试、正式项目计划/媒体不在所需成员路径中。整体SHA不是逐项恢复证明。原文件和此前独立备份仍保留，目前未确认数据丢失；重做安全范围的路径保真归档并实解核SHA，旧ZIP不删除。证据 `archive-and-checkpoint-audit.json`。
3. **P2：T6没有逐项处置，T7/T8断点冲突。** `changes.json=[]`；state把T6/T7写ready，tasks仍running；运行目录NEXT-ACTION停T0，正式NEXT-ACTION却写交付结束；检查账目无开始/结束时间、原生日志或确定源码，仅`working-tree`。大量未提交成果仍笼统保留，缺路径级归属/去向及必要ignored测试闭包。不能宣称工作区已处理干净或接回保障验收通过。

## 任务验收状态

| 任务 | 统筹判定 | 下一步 |
|---|---|---|
| T0 | 归档待修正 | 先保全现状，路径保真＋逐项SHA/恢复验证 |
| T1 | 离线候选限定范围通过，发布准备待补 | 保留运行实现，补manifest/安全构建/准确回滚 |
| T2 | 未通过 | 修真实两模式入口、legacy兼容及入口边界 |
| T3 | 本地交接未完成；真实宿主执行外部待办 | 先交本地staging与完整接续，不重复批预算 |
| T4 | 本地工作未完成 | 实际补实现和隔离证据，不直接列外部blocked |
| T5 | 部分完成 | 先补预检/本地合同；通用动作优化等真实结果 |
| T6 | 部分完成 | 路径级分类/依赖闭包/选择性本地提交 |
| T7/T8 | 未通过最终收尾 | 统一事实、精确日志/源码与接回入口后再验 |

## 后续唯一入口与边界

统筹已整理[定向返工单](../../../tasks/2026-11-04-opencode-acceptance-rework.md)，由用户自行发送给OpenCode；尚未自动派发或启动返工。不重跑已经通过且源码未变的工作，不从T0重置项目，不重复消费或回填历史供应商原因。

当前执行者报告未新外呼/生成/上线，统筹本次也未进行上述操作；这不是新的生产/供应商账单审计。实际认证、宿主包、quote、输出与用户内容验收仍独立待办。报告“已完成”、CLI结束和两次本地提交均不等于整单验收或全部成果已上传。

只读辅助实际spawn参数：duration_acceptance=`gpt-6-astra/high/fork_turns=none`，website_acceptance及longrun_scope_acceptance=`gpt-6-sol/medium/fork_turns=none`；均未修改业务。统筹复核并另行实际执行了表中检查与关键离线复现，严重程度以本报告为准。未触碰受限Hypit源码。
