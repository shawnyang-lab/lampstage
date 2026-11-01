[实施卡：A03-R收口后顺序执行]
# A02a-R：输入审核失效时撤销编辑资格

01独立子任务a02a_independent_review在57项冻结源确认P2，01已读expert_status.py相关控制流接受。只允许02在当前A03-R收口后修改S/scripts/expert_status.py、scripts/tests/test_expert_status.py；独立基线/报告A02a-R-status.md，证据.codex-tmp/round06-A02a-R。原A02a冻结19文件不覆盖，先报A03修补再做本卡，其他原审核与budget/calls不改。

问题：185–187先设accepted_for_edit并加入accepted集合；200–207若latest_plan_review fail或guide字节变化只把input_status留pending；216之后只重写prepare_request。因此前段仍显示可编辑且可能让后段依赖判断使用错误accepted集合。已有unknown/query_existing_call优先级不得因此被新输入准入拦住。

先复现独立见证：真实合成A→B及合法父候选后追加本段最新plan_review fail，或改本段guide.mp4，当前summarize仍ok=true/errors=[]/accepted_for_edit。修补应在决定编辑资格及添加accepted之前结合@2当前source/plan/guide绑定结果，或以等价的明确二阶段计算撤销资格和下游依赖。不要只改显示文字而继续把父段放入accepted集合。

失效时next_action指向相应审核/guide补齐/计划处理，input_status和整体ok/errors保持一致且诊断安全；不自动撤销或删除旧媒体/QA记录。@1只读历史、合法已审编辑、尾帧材料化保留、已有unknown原ID查询均保持。无需让状态查询触发preview、生成、预算授权或费用核销。

使用原生报告/independent-results.json及新自有fixture复验两个触发、合法对照、子段不会依错误父accepted继续、旧unknown仍query_existing_call。有限相关expert_status/review/plan调用回归即可，不机械重跑全354。交精确增量/实际日志/哈希，01复验通过后才接A02b/A03复用整合。
