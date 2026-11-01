[执行中：独立纯模块，主线程派原生子任务]
# 原创合同跨语言纯模块

目的：将已接受B04的纯输入/摘要合同提供给后续A04，不提前实现原创工作流。S=`C:/Users/boss0/.codex/skills/video-replica-director`。仅新增S/scripts/original_call_contract.py及scripts/tests/test_original_call_contract.py；报告/证据仅 `.codex-tmp/coord-original-python/`。不改任何已有S/E/平台文件。02正在修analysis_reuse/revision_creation，与本任务无共写文件。

只依Python标准库，纯数据无网络/文件/预算/生成/副作用；不导入lampstage_calls、transport、provider、研究账本或可变S业务模块。以固定 `.codex-tmp/round08-review/B04-r3/apps/web/lib/video-calls/original-contract.ts` 与contract.ts的纯定义为唯一合同。所有异常用中性固定代码，不携带原输入内容。

提供清楚的小API：parse_original_input(value, preview=False)、original_frozen_input_digest(input, refs)、original_input_digest(input, refs)。语义对应固定TS三个export，返回规范化新对象而不修改入参。精确字段、ID/摘要、图片数量/有序ID及实际SHA互异、类型（Python bool不是JS number）、safe integer、UTF-16长度及控制字符规则均按TS；preview不接受提交字段。JSON.stringify的属性顺序、可选字段仅存在时纳入、Unicode/换行/引号/反斜线与孤立代理项编码需跨语言一致，不能用sort_keys摘要替代。无需实现整个平台投影或状态机。

主线程已实际运行固定TS生成6组正向向量及4项长度/字符边界：`.codex-tmp/coord-original-vectors/vectors.json`，SHA `f90c4711e2a2a1e3a47c228ed91664cd9d79e268dbd30e18fcb7b36e7374ead5`，生成器同目录。先核SHA，再用这些实际TS期望值验证Python。测试不能依赖个人绝对repo路径：可以在该新增测试文件内仅内嵌必要合成向量（含来源SHA/生成器说明），或从本任务证据目录额外验证，但不要新加第三个S文件。补少量有意义边界：3张次序改变、同字节/同ID拒绝、角色标签不匹配、额外字段、错误review_binding、非法bool/float/NaN、10000 UTF-16边界。保留无角色/标签正例。

本任务不读取/修改凭据、访问生产、安装、操作WorkBuddy、联网或生成媒体；不运行A04/客户代码，不修改旧测试。报告实际新增两文件SHA、执行命令/结果、向量来源与未验证边界。发生实质不确定或验证失败先定位并升级主线程，不反复盲试。实现交主线程全文审阅及TS独立对照后，才转02独占接入。
