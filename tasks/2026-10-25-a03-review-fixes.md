[实施卡：在当前A02a收口后执行，01已授权]
# A03-R：观察元数据与档案提交点修补

05对冻结A03-1源码的独立见证确认两项P2；01已读analysis_store.py确认缺口，依据D06-A03-review.md及其见证修补。02先完成当前A02a报告/哈希和独立自审，再只修改S/scripts/analysis_store.py、tests/test_analysis_store.py及references/expert-operations.md相关说明。禁止同时开展A02b/A03整合或客户owner接线。

## 观察与实际检视报告

_inspection现只绑定源SHA、解码帧数、synthetic，未把duration_s和has_audio绑定实际报告。因此4秒有音轨媒体可声明2秒或无音轨并得到hit。支持的两种报告结构必须分别提取并校验实际有限正时长与音轨事实。不能从用户record回填报告缺字段，也不能将missing音轨当false。时长规范或容差必须有实际报告/探测语义依据；容差不能允许少一段观察。保留原报告字节SHA与同一次解析使用；save/find/load/rebuild均经过同一验证。探测与全解码只能证明技术事实，不据此补造播放、听音、内容审核。

既有不完整检视档案明确needs_review/inspection_invalid，无自动升级或旧pass回退。合法报告的完整覆盖保留；任何合法报告适配扩展须用当前自有inspect_media输出构造真实本地合成媒体正例。

## 索引提交后的取消

当前_write_index内os.replace提交后，到外层committed=True之间发生BaseException，外层finally可能删除已被索引引用的新不可变版本。明确提交点与异常恢复协议：提交后保留完整版本；提交前失败原索引/旧版不变。不能仅移动一个布尔赋值后宣布覆盖取消间隙。

在本次持有锁且可验证index指向本次UUID/recordSHA的情况下保留提交版本；不能确认是否提交时保留可诊断目录/锁并阻止普通操作，绝不能删除可能仍被索引引用的版本。按实际实现也可采用有明确恢复协议的事务标记，但不新增复杂后台恢复或自动抢锁。取消可以向调用方传播，底层索引及档案必须可证明一致或明确阻塞。未来重试不得在未知提交状态下自动生成重复档案。

## 验收与交付

先重现05两个见证，再覆盖两种报告的duration/audio缺失、bool/NaN/无穷/非数字/巨大数、实际不符、合法有/无音轨；每个公开读写入口一致。提交前取消、replace已生效后包装函数抛KeyboardInterrupt/其他BaseException、返回外层前取消均须验证不会留下指向已删除版本的索引；正常新版本/并发锁/失败回滚/跨进程命中/坏版本不回退保留。

保存独立基线、最小增量、实际日志、最终SHA，报告A03-1-R-analysis-store.md，证据.codex-tmp/round06-A03-R。运行档案及必要相关回归，不重跑无关调用媒体全套；若现有证据不能支持某取消点就如实列限制。完成后01冻结给05复验，再发修订复用卡；不自行扩大源修改范围、不安装/联网/真实生成/WorkBuddy。
