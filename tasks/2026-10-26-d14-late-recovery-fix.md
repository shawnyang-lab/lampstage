[执行中：01已读取有效见证，隔离副本修补]
# D14-P2-01：创建后新增unknown的终态风险审核

01已全文读 `.codex-tmp/round10-D14/confirmed-issues.md`、run_witnesses.py、original-ancestor-extended.json及合法追加/旧字节改写见证，确认残余P2。真实P→C→G创建时均clear；后来P追加新orphan attempt的unknown使C/G pending；同一attempt/hash转completed后C/G未经任何风险审核自动clear。G预算仍null、无请求，故不夸大为实际扣费绕过。

## 独立范围与交付

原生子任务只在 `.codex-tmp/d14-late-recovery-fix/work` 工作，依赖基线为01固定 `.codex-tmp/round10-review/D13-fixed-r1` 31文件，manifest SHA `aed631d7132465a6595dbe32b7d630ba95327db13111547fd7a81803471ac0e7`。先逐项核哈希，再复制成独立work；不得写固定源或S。仅修改work/scripts/revision_creation.py，新增work/scripts/tests/test_d14_recovery.py；原测试/其他依赖保持。不要让import或subprocess落入移动S，禁止读取受限providers及个人配置。

02同时仅写S中新product_creation_plan.py及对应测试，不与本任务重叠。此子任务不拥有S最终写权限；完成后01审代码/测试并固定，通知02后由01转入S或明确交02接管。不能自称整批接受。

## 要解决的行为

- 创建以后祖先新增的unknown/submitting等未决原调用，即使在两次读取之间已转终态，后代仍需原身份/本次终态事实绑定的显式风险继续审核。结果不能依赖进程是否曾观察过pending，状态查询保持只读。
- risk集合必须从持久事实确定，不能只看创建时unresolved_calls。新创建快照可增加有限向后兼容的日志基线/原身份记录以区分创建前已终态历史与后续风险；必须绑定真实字节/版本并验证，不能只信任可伪造的时间或自报数组。不得改旧已冻结快照，旧快照资料不足时采用可解释的保守处理并保留合法人工继续路径。
- 正常创建前已经终态且没有新增风险的历史不应被新逻辑无依据地全部重新判未决。现有创建时unknown→终态→显式继续、正常多层、合法恢复账本精确前缀追加、旧字节改写拒绝继续有效。
- 不改父项目，不复制父请求/授权/QA/费用为子事实；不建新request/attempt，不自动POST/预算授权。恢复只保留原ID。终态事实/风险集合再变化使旧审核失效。
- 缺日志、损坏/回写基线、冲突身份不能静默clear；错误必须可解释、不会在只读状态中写所谓已观察记录。不要扩大重构或新增依赖。

至少实际验证原D14场景及继续审核后恢复正链、从未读取pending就直接读取终态、创建前已终态无新增风险正例、已有创建时unknown正链、旧恢复账本追加及改写、后来再次风险/终态变化使旧审核失效。保留原D14见证不改；新测试可用已有真实合成媒体fixture，Fake标识明确、socket禁用，不跑无关宽套件。

报告 `.codex-tmp/d14-late-recovery-fix/report.md`，列根因/取舍、精确两文件SHA、差异、测试命令与实际结果、闭包/原测试未改审计、旧快照兼容限制。若需求/资料存在关键不确定性，立即报告01，不用盲目多轮尝试掩盖。主代理决定是否修改数据合同并最终接受。
