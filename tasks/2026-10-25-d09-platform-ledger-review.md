[验收卡：D08完成后接续]
# D09：客户出口修补及Token账本独立验收

05只读F=R/.codex-tmp/round06-review/B03-B02b-R-r2。主manifest259项SHA=b924b64dd99d6d4fc392f7590ae895dbed0f0b23a0fce47ab2d27fdb4c64d2ae。01已全文读B03/B02b-R两报告和核心settlement/associations/迁移/交付源码，复算两交付清单42条全部吻合后冻结。主清单扩展自上一237路径及本批新文件/两构建依赖/报告，包含已列旧代码供兼容测试，不代表正式构建allowlist。

首次冻结目录B03-B02b-R因01路径校验把合法Next[...path]误当穿越而中止，保留不作为证据版本；r2改为路径段判断，仅新增明确的已有公开schema文档白名单，全部复制前后SHA稳定。只用r2。

为避免03后续B04重新生成客户端干扰验收，01另冻结当前既有生成客户端18项到F/generated-prisma，其manifest SHA=47bc245606737b400c37149b9d3bea1564ebf375211a5098f5a468510962af7e。只含明确js/d.ts/schema/Windows引擎及wasm，排除临时副本/.wtest/Linux未使用引擎。它是本地测试依赖证据，不是分发文件。实际独立测试须将@prisma/client映射到这份生成入口，并只让其runtime/library解析到既有apps/web/node_modules/@prisma/client/runtime，不读取未来移动.prisma/client。记录加载SHA。无需生成、安装或修改现有客户端。

## 顺序

先B02b-R：重用D06两个原反例的触发条件，改为固定F加载，保留原见证。核无品牌自由诊断不外露、标记残留/缺对象不降级整片、通用v1/jobs 404、共享Key/账户output/candidate/交付都拒绝坏对象、实际反馈预读及锁内拒绝。再验正常当前/历史单次及真正整片正例，费用不一致不撤独立有效输出。可选字段嵌套对象只能省略/null。无需跑全部宽回归。

再B03：核同一事务扣退/Job/settlement/CAS/permit，锁序、typed owner/call/FK、稳定receipt/revision、免扣无0流水、known/unknown/unavailable、历史只读不回填、半退不补退、账户关联有界且不从note猜。独立新隔离PG实际抽验同请求并发、重复退款、至少一个扣款中断和一个退款/permit中断、RR快照、串owner/call、坏持久事实与缺settlement，保留原合法断言；不把原报告51/29/14/40行相加。

仅复用已有嵌入Postgres，自己的新随机ASCII目录与随机回环端口，显式合成datasource/最小环境；不读真实.env/凭据、不连已有库、不启动真实worker/Next/容器。测试口令不进输出。源schema/SQL来自F；若模块解析或手写DDL缺项，先证明是复核环境问题，改05自有runner/副本而不是F或业务断言。不使用后续B04的nullable/source_mode字段或新客户端。

核firstparty-final444通过/34skip、末次标量增量39通过/1skip及最终typecheck真实日志，分清并发版本时点，不重新跑不相关全量或把skip算通过。若安全工具拒绝某动态项，不绕过，记录真实拒绝与影响；已授权正常隔离PG不需要另等01口头确认。

仅新增D09-B02b-R-review.md、D09-B03-review.md和.codex-tmp/round09-D/platform自有证据。固定报告已落盘，完成前者即可先写结论再做后者。发现问题给固定行号/实际证据/最小修补范围；不要求03停止其不同版本B04工作，不向其他chat发信。最后由01判断接受；不宣布生产账单、真实费用、商用、安装或长任务完成。
