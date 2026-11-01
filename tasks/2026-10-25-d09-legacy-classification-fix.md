[实施卡：B04交付后由03顺序执行]
# D09-R01：旧项目出口与关闭写入统一单次标记分类

01已全文阅读D09-B02b-R-review.md及其新P2定位，接受缺口结论。B04仍由03独占执行，本卡排在其后，避免中途混改与覆盖原冻结。新账户/Key/交付/反馈已修部分分项保留；本项不能只改显示。

仅允许apps/web/app/api/videos/projects/route.ts、lib/video/projects.ts、lib/video/job-lifecycle.ts、lib/video/job-quota.ts中的单次保守分类接线，以及新video-legacy-single-call-markers.test.ts和必要既有定向测试。若B04最终源改变上述依赖，按最终联合类型兼容v1/v2，报告精确基线，不覆盖B04工作。用hasSingleCallMarker作拒绝/过滤，不把它冒充有效singleCall类型断言，保留isSingleCallJob类型含义。

旧列表、ownedVideoJob及由它保护的旧详情/output/candidate须对任一单次残留标记失败关闭；包括singleCall缺失、generationMode缺失、仅backendId/directBinding残留的组合，不回落旧outputKey/candidateKey。继续owner/beta鉴权，真正历史整片正例保留。

关闭资格与实际closeVideoJob锁外/锁内重新读取均用同一分类；即使预读合法旧任务、锁内新出现单次标记也必须拒绝。保留原租约/permit/状态/版本门禁，不扩大draft取消或任何旧执行能力。不要仅让can_close=false却仍可直接调用写入。

先独立复现D09原r3证据：同owner/beta合成会话、backend/directBinding残留、旧output/candidate合成字节；新增实际关闭函数或新隔离PG写入见证，证明坏对象无状态/账本改变。正常旧任务仍可合法关闭；新v1/v2单次及未知/损坏标记均拒绝。测试日志说明fake和真实数据库界限，不把纯函数当实写。

报告B02b-R2-legacy-classification.md，证据.codex-tmp/d09-legacy-classification-fix，保存前后SHA与增量。仅相关旧项目/任务生命周期/关闭/单次投影回归及类型检查，不机械重跑全套。禁止schema/账本金额/配置/生产/实际生成变更。完成交01固定版本复验，不覆盖D09与B04报告。
