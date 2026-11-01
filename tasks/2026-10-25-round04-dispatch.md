[执行中]
# 长任务L1：核心修补、自检与独立复验

用户已授权[持续长任务](2026-10-25-long-task.md)。本卡先完成具体首批；各窗口交付后由01复核并接续，不由窗口擅自扩范围。R为lamp-saas-mvp，S=C:/Users/boss0/.codex/skills/video-replica-director。公共规则按长任务；报告写tasks/reports/coordination-20261025，证据各自.codex-tmp/round04-{A,B,C,D}。保存当前而非旧轮基线；不写旧冻结快照、原日志、其他窗口报告及TASKS/DECISIONS。

## 02：A02c-R修复三项审核问题

先读D04-A01/A02/A03及原A02c规格、当前代码。唯一允许业务文件：S/scripts/review_contract.py、delivery_status.py；必要接线可改assemble.py、expert_status.py、validate_plan.py，但必须说明必要性、保持其它语义。测试允许scripts/tests/test_review_contract.py、test_delivery_coverage.py、test_delivery_status.py、test_plan_validation.py。不再调整已收尾的local_pipeline/team_gate测试，不删旧安全断言。

1. 父尾：校验子依赖与实际EDL父候选、字节SHA及实际可见终点，考虑裁切/速度/fps；不同父候选或未输出依赖尾帧要重新绑定审阅。不能简单只比out_frame-1而忽略重采样，也不能因审核麻烦全面禁止已有合法变速。
2. 报告：读取一次字节，用同字节计算SHA并解析，所有技术报告消费者共用。不得信任缓存路径重开另一份JSON；声明当前文件未变时还须核快照变化。不得放宽真实技术证据要求。
3. 畸形计划：形状无效时结构化失败，保留明确原因；不靠宽泛异常吞掉编程缺陷。

完成后按旧隔离方法跑相关用例和完整Python套件，禁真实网络/凭据/工程，不生成pyc；测试使用合成文件及确需的本地FFmpeg。记录新增用例数量、合法流程及拒绝场景。交付A02c-R-review-fixes.md，含精确文件diff/哈希/日志/待验。然后只读审定A03-1三文件实施设计有无接口变化，在报告末给下一批建议；本卡不实现档案库或构建专家包。

## 03：B02a-R共同修复恢复范围和就绪条件

先读D04-B01/B02及B02合同。只做防御性修补与修复后最小回归，不运行被拒绝的旧代码动态复现，不派发相同复现子任务。若工具拒绝停止该操作，保存原始错误，不能转其他通道绕过。

允许业务文件：apps/web/scripts/video-worker-direct.ts、lib/video/direct/{processor,store,production-factory,contracts,production-transport}.ts、app/api/v1/video-calls/[id]/reconcile/route.ts。production-transport仅为分离已有只读认证结果与新提交schema匹配结果，保留固定URL/取消/脱敏/拒绝跳转，不新增未核实认证端点。只在确需重用谓词时可改lib/video/control.ts，不改repository身份/CAS规则或计费算法/schema。测试允许新增scripts/tests/video-direct-recovery-policy.test.ts，并补既有video-execution-policy.test.ts、video-direct-pool-postgres.test.ts中针对本次修复的正负例；禁止删旧断言或在旧代码上执行触发首次提交的复现。

目标：
- 新生成资格与原任务查询资格分开，recoveryOnly只领取direct/reconcile；付费关闭但原凭据有效仍可查原任务。维护暂停完全不领取/扫描；安全halt语义保持，不能直接无条件领取。
- 01中途审阅补充：recoveryReady/recoveryConfigured不能仍调用要求direct enabled/新提交schema的readyForSubmission。既有生产SPEC要求关闭直连新提交仍可核对原任务；schema对新提交不匹配但原查询认证成功时也须区别。真正原凭据无效、原身份不匹配、受控存储/下载策略不可用仍保守失败，不把“无需新提交schema”解释为跳过认证或输出校验。记录query与collect是否具备不同前提。
- 恢复入口无可查询原回执不得排新生成；processor恢复阶段无taskId保持attention且不prepare/submit；store事务内首次提交只允许render，防止其它调用入口遗漏。不能因查询恢复改账号或绕过凭据。
- 修复后先用内存模拟接口记录行为：有原ID只查原ID、新生成调用数0、无原ID不生成、维护暂停零处理；合法新render单独正例，全部模拟且无外部请求。入口/launcher接线也要验证，不能只验证纯谓词。

若上述离线检查获准且通过，可使用round03已审隔离runner/既有临时PostgreSQL helper执行修复后相关事务回归；仅新随机回环临时库、最小环境/测试DDL/假transport，不读取真实环境、不得启动真实worker。清理仅使用已获准且验证路径归属的helper；不要重试此前被拒绝的缓存递归清理。跑typecheck与相关第一方测试，明确未跑项。

另做构建准备只读调查：Docker/Podman命令与daemon是否存在、已安装依赖/缓存和现有构建SPEC前提；不启动daemon、不安装、不拉镜像、不build。列出自有历史执行源进入COPY的路径及Next静态导入对排除的影响。正式包目标是不携带Hypit上游运行依赖和可执行旧制作链；历史只读兼容允许的第一方数据类型/投影须逐项列清，不能将全部历史文件一概删掉。具体构建修改另卡。

交付B02a-R-recovery-fixes.md及构建前提附表，停在待01/05复验。

## 04：C04结果标识最小修补与合同准备

本批允许修改apps/web/components/account/VideoJobManager.tsx、VideoDeliveryPanel.tsx及新增scripts/tests/video-delivery-kind.test.ts（仅在有意义的行为回归需要时）。只读当前job-lifecycle、delivery-service及接口。使用现有可信kind=single_call传到交付面板，将单次输出标为生成素材/待本地审阅，保留播放/下载/任务身份；旧整片保持。未知kind不能默认宣布质量已验收；不得通过开放满意反馈补齐状态。保留布局和其它交互，不改后台、账户页、样式、费用组件。

先自行检查可信kind是否真的到达组件，若必需后台字段缺失仅定位依赖，完成可独立部分，不造假字段。中英文及移动宽度、旧整片/单次/缺输出/缺元数据/权限错误用离线组件验证；最小环境，拒绝外网，不跑真实服务。typecheck与相关lint/vendor-concealment；不要新建只重复文案字面值的测试。

另外只读核对两说明页“恢复不重新生成”的承诺与本轮B预期修复。交付后待B报告确认，不能自行标线上已具备。整理下一批媒体投影/Token流水关联最小字段和精确页面/组件文件，沿用B02规格，不修改或定义冲突后台合同。报告C04-result-kind.md。

## 05：D05来源/候选准备及新补丁独立复验

首阶段只读source-evidence-status.md、A02来源表、已允许的第一方历史提交/构建清单/我方研究说明，逐项把41pending分类为已有可定位创作记录、确需非秘密外部证明、可排除/独立替换。只核来源记录和我方代码，不读取受限Hypit上游实现，不把git提交/哈希相等当作授权。输出新文件D05-source-and-candidate.md，不改原origins清单、来源状态索引或作者声明；没有证据保持pending。

同时审阅A03/A04设计及本轮卡，列出客户可信owner接线、合法motion来源、正式专家合流、构建排除最小缺口；不要重复写泛泛清单，要有文件/记录/可执行下一步。没有收到A/B/C新交付前先完成这些独立工作。

第二阶段收到01通知后审固定新交付（01会冻结快照），只读不写源码。A查三项拒绝与合法流程；B查修复后只有原ID查询、无首次提交、维护暂停、原凭据、真实launcher接线；C查kind来源和历史兼容。不要运行已被拒绝的旧动态复现或再派相同子任务。只审允许的修复后回归及证据；必要的新复验先说明具体安全范围，遇拒绝停止该操作。交付D05-round04-review.md。

## 01自检和接续

统筹保存派发回执，核对实际开工；独立调查原创motion能力和客户合流约束，精确安排L2。先收A/B/C后冻结给05，发现问题限文件修复。每项验收用最新补丁和证据；已通过无关项不重复大规模测试。真实生产、真实模型、安装/付费不属于本卡。
