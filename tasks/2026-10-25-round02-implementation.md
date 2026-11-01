[待验收]
# 第二轮代码实施：严格交付检查与正式执行隔离

01统筹依据用户“好的 继续推进吧”、A02/B02规格与D02复核派发。此卡补充round02-dispatch，明确开启以下本地源修改，不扩大为安装/上线/付费许可。已有未提交成果按开工快照保全。各窗口保持当前模型/思考配置。

## 共同边界

不commit/push、不生产/部署、不安装、不读凭据或.env、不生成付费任务、不schema/迁移，不向其他聊天发消息。不读取Hypit受限实现，不覆写冻结ZIP/安装缓存。一个文件一个写入者。源码来源pending仍需补证；本地修改不构成商用分发批准。临时证据按各批次目录隔离。

## 02：A02c，先完成可独立验收的交付检查

以tasks/2026-10-25-a02-skill-spec.md §§4.2、7及D02为实现依据。本批只实施A02c；A02a源绑定、A02b修订工程、A02d客户合流留待后续批次，不能声称已完成。若A02c依赖尚不存在的v2字段，应对现有计划可验证内容严格检查，缺新版修订批准则拒绝省略/改序；不得制造审核、父子版本或迁移事实。

权威源S=C:/Users/boss0/.codex/skills/video-replica-director。
唯一可改：S/scripts/{assemble,delivery_status,qa_media,validate_plan,expert_status}.py；新增S/scripts/review_contract.py；S/references/{expert-handoff,production-plan,expert-operations}.md。新增S/scripts/tests/{test_review_contract,test_delivery_coverage}.py；允许为真实合同变化补充既有test_acceptance_hash、test_assemble_snapshots、test_delivery_status、test_plan_validation、test_expert_status测试，保留旧安全断言，不以删断言掩盖失败。若确需其他共用文件，在报告列明具体阻塞，交统筹判断。

要求：分段同一共享reviewer/本地非空哈希证据/素材身份/当前计划及必需动作校验；assemble、尾帧引用和状态均使用。完整EDL覆盖当前计划全部段及动作，部分输出只能preview。旧无证据pass不再被标合格；最新fail/无效记录不可回退旧pass。preview不能只补五维pass升级合格。历史记录保留，可读诊断，不自动修改历史。

先保存允许文件基线/哈希到R/.codex-tmp/round02-A02c，使用无网络合成fixture和假probe/ffmpeg（能安全本地执行的合成媒体测试可用），不运行真实项目。验证相关测试和完整现有Python测试，必要时先检查副作用；Python -B禁止缓存污染。新旧来源哈希另写报告，不覆盖旧来源清单。

交付：R/tasks/reports/coordination-20261025/A02c-implementation.md，附精确改动、命令输出、负例/正例、遗留项和前后哈希。不要构建候选或改E正式专家源。

## 03：B02a，正式准入与运行/构建隔离

批准B02 r2 §3与§8 B02a三行（准入/worker、旧入口、能力/历史视图）本地实现；B02b/c和B03保持后续，不改计费合同、账本、schema。正式执行缺配置失败关闭，新任务只走明确direct；旧任务可读但正式模式不能重启旧制作。

唯一可改：apps/web/lib/video/{execution-policy,legacy-mutations,direct/route,production-config,processor,repository,queue-scheduler,job-quota,http,projects}.ts（前两项新增）；apps/web/scripts/{video-worker,video-worker-direct,video-worker-legacy}.ts；apps/web/lib/mcp-tools.ts排他归03；apps/web/app/api/v1/video-jobs/route.ts及[id]/{prepare,render,review,assemble,reconcile}/route.ts；apps/web/app/api/videos/projects/route.ts及[id]/{prepare,generate,reconcile}/route.ts；apps/web/app/api/{videos,v1}/capabilities/route.ts。旧读取[id]/route.ts和media/route.ts仅兼容必需时可改并说明。若其他底层写入入口必须加门禁，先在报告列出路径/理由并告知统筹，勿遗漏后静默声称闭合。

本卡明确批准本地构建调整infra/tencent/Dockerfile、根.dockerignore、apps/web/package.json的入口/脚本；不安装/升级依赖，不改lock、compose、真实env或生产设置。可新增一个构建检查脚本apps/web/scripts/check-video-execution-mode.mjs。必须证明正式入口依赖图不导入旧runner，构建不复制/安装Hypit；历史隔离文件仍保留在源码而不进入正式镜像。结构检查不等于镜像实际构建成功。

测试可新增apps/web/scripts/tests/video-execution-policy.test.ts、video-formal-boundary.test.ts；扩充相关既有第一方测试必须说明合同变更，保留安全断言。禁止真实worker smoke（入口会读.env），使用注入假存储/进程的离线行为测试。现有npm run video:test包含vendor测试：本卡要求执行其第一方部分并明确完整命令未执行，不读取/执行vendor测试来做再造验证；不把跳过写成全套通过。另跑typecheck与vendor-concealment。

先保存改前快照到.codex-tmp/round02-B02a。交付tasks/reports/coordination-20261025/B02a-implementation.md，附门禁矩阵（REST/MCP/旧网页/底层/队列）、正式模块图、构建边界、实跑结果与限制。缺Docker环境可记录未做，不部署代替验证。

### B02a补充边界（统筹收到范围缺口后的限定补派）

额外允许03修改apps/web/app/api/v1/video-calls/[id]/reconcile/route.ts，仅为formal模式拒绝旧调用重新入队；apps/web/app/api/v1/jobs/[id]/route.ts，仅为旧视频客户投影隐藏旧供应商报价/内部审核令牌。保留历史读取与已完成输出，不改新状态合同、计费算法、任务身份或schema；使用B02a同批隔离测试验证并记录。此补派解决B02a报告列出的两个绕过点，不开放B02b/c。

## 05：D03，C02改动独立复查

唯一写入tasks/reports/coordination-20261025/D03-C02-review.md；临时证据.codex-tmp/round02-D03。只读C02三个页面、专用测试、改前快照、C02报告与测试日志。核对会话/Key状态隔离、401/退出/跨标签/旧请求晚返、模块独立重试、中英文表述及移动布局证据；先审现有实际测试，只有发现新风险才补跑针对性离线测试。不改C源或A/B正在施工文件，不启动Next/worker或联网。C报告若未出现，先复核已落盘差异并在报告区分未获证据，随后收齐再结束。

提出可定位的缺陷与验收范围，不能只复述执行窗口结论。05不得自行发消息给04，统筹转交修复。

## 01验收与轮次出口

本轮以C02修补及复核、A02c严格交付、B02a正式隔离的本地证据为出口；更大商用目标继续保持未完成。01复核交付再更新TASKS/DECISIONS。准备阶段不会向用户索取凭据或恢复旧生成预算。

后续：本轮报告已收齐，C02限定本地修补接受，A02c/B02a转[第三轮](2026-10-25-round03-dispatch.md)收尾和补证；详见[统筹汇总](reports/coordination-20261025/COORD03-status-and-plan.md)。本卡保留原授权与执行历史，不自动开放未实施批次。
