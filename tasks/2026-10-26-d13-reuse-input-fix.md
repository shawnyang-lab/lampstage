[执行中：D13两项均已实证，01已核定修补]
# A02b-R：实际输入与复用参数一致性

01已读固定A02b-r2的实现、D13独立见证源码与结果。允许02先修下述已确认缺口，不用等D13全部报告；A04实现仍未开始。05继续只读r2，不与02共写S。

## 已确认问题 D13-P1-01

证据为 `.codex-tmp/round09-D13/run_fixed.py::witness_stale_parameter` 和 `witness-stale-parameter.json`。实际替换A段人物图字节，但current_parameters保持档案旧值，`_parameter_inputs_match`因old==new直接跳过。实际结果为created、partial_calls=0、recheck_ids空、旧观察全部继承；新的synthetic计划/适配审核后analysis/revision_errors空，真实Calls到达Fake preview并prepared。父文件未改，未发生外部create；问题是复用漏补查，不是已经真实生成或继承预算。

## 独占修补范围

仅修改S/scripts/analysis_reuse.py及scripts/tests/test_analysis_reuse.py、test_analysis_project_reuse.py中的新增回归；必要新增测试可放同文件。保留原有测试方法/断言。references/expert-operations.md、expert-handoff.md仅在实际行为需要澄清时最小增补。不改平台/E/metrics/store/customer模块，不先动revision_creation.py；祖先unknown边界仍待05有效见证，01随后单独核定。

修补要求：

- current_parameters不能仅靠调用者声称“未变”跳过实际计划输入核对。对已绑定product/character/scene参数的实际角色、所属段、引用字节进行一致性核验；参数资料缺失或不匹配时明确needs_review/拒绝，不默默按旧观察复用。
- 同时覆盖初始化及analysis_use_errors重新准入，不让新计划写入后仅凭旧已存参数摘要绕过。
- 保留实际一致的复用正例、仅改scene而product不变、正确更新character参数并完成局部补查，以及此前已验产品完整fit与跨段角色绑定门禁。普通非参数编辑不可被无依据扩大为所有类别都变；未知映射失败关闭。
- 明确选用“拒绝不一致，要求宿主提供当前参数及补查”的行为即可，不伪造observer或自动生成语义审核。保留预算隔离、父文件不变及新计划审核。

先重现该固定见证的旧错误结果，然后在最终S修后执行同一场景证明未发布子项目/未preview，或在明确更新参数并实际完成所需补查后才准入。增加实际商品/人物/场景同源代表正反例，不写纯镜像断言。重放此前参数/产品fit关键回归及必要相关套件；不机械重跑全部430旧宽回归。

交 `tasks/reports/coordination-20261025/A02b-R-D13-fixes.md`，证据放 `.codex-tmp/round09-A-fix/`，列精确增量、最终SHA、原失败与修后结果。D13其余实际结论由01补卡；若收到新增问题不得盲目扩修。全部收口后01另冻结给05复验。

## 01补充核定：D13-P2-01及首项完整边界

01随后已全文读取 `run_witness_r2.py`、`witness-ancestor-unknown-r2.json` 和 `evidence-check.json`。真实父→子→孙创建成功且原状态均clear，祖先随后追加submission_unknown后，子为pending并有parent_recovery_required，孙仍clear且revision_errors为空。首次empty_change只是05见证夹具第二次动作重复，已保留；修正为不同动作后才取得上述业务证据。复制中取消亦已复核无目标/无staging、父不变、其他目录保留，常驻锁文件可重新取得，不是缺陷。

因此从本补充起，另允许修改S/scripts/revision_creation.py及scripts/tests/test_revision_creation.py新增回归，必要时test_analysis_project_reuse.py集成证明。父链中任一现存祖先的未决调用或仍需人工继续声明都必须传递到当前后代准入；仅验证祖先快照不等于祖先恢复状态clear。保留环/深度拒绝、原request/attempt身份、无自动预算/重提，以及正常祖先clear时的多层正例。原调用终态与当前风险审阅必须按真实已有规则处理，不在子/孙伪造祖先完成或绕过其人工继续要求。

对首项，05又明确：只删除old==new早退仍不足，原actual收集可能混入同段别角色图片，声明assets为空也可能真空通过。修补应共享核对父/子按parameter_refs具体ID及对应role提取的实际素材变化；实际角色图片改变而current参数未体现必须拒绝或要求完整更新/补查。保留实际角色图片未变时合法空assets的既有语义，不把所有空assets一概判非法；unknown mapping仍失败关闭。以上是同源缺陷必要范围，不扩成新产品能力。

01已接受D13这两项缺陷结论，A02b/A03整批仍暂缓。02完成两项后统一冻结，05只对固定修后版重放原见证及必要相关正例，避免重复无关宽套件。
