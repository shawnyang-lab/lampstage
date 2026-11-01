[实施卡：01发送后执行；先修P3再接输入绑定]
# 长任务L2：A02a参考输入、审核与实际请求绑定

本卡是已授权长任务的后续具体范围，先备卡，未发送前不代表已开工。02唯一写入；前提为A03-1交付冻结、A02c-R独立复验无阻止项（有问题先修）。S为C:/Users/boss0/.codex/skills/video-replica-director。遵循[A02 §4–5](2026-10-25-a02-skill-spec.md)、[A03/A04](2026-10-25-a03-a04-implementation-plan.md)、最新审核修补，不改平台、构建、生产或付费。

## 独立复验接续

D05已接受原三项主修复，A03-1交付三文件SHA一致，50份源码/测试/文档冻结供05另审。先按D05-A-extra-01修delivery_status.py及test_delivery_status.py：两条证据变更降preview路径同步撤销嵌套user_acceptance.result并清evidence；若维度证据无效，当前结果不能继续声称该维度通过。保持合法完整接受正例，补精确正负回归，先独立保存这两文件增量与结果，供05快速确认后继续本卡。不得因顶层preview已安全而遗留消费者状态矛盾。

## 实现范围

业务：新增scripts/source_bindings.py；修改scripts/init_expert_project.py、validate_plan.py、cut_windows.py、lampstage_calls.py、expert_status.py、vrd_records.py。vrd_records只为共用严格JSON读取/当前新身份所需，不重构账本或锁。review_contract.py仅在@2检查接线确实需要时最小改动，保持已修三项性质。文档references/production-plan.md、expert-operations.md。

测试：新增scripts/tests/test_source_bindings.py；扩展test_init_expert_project.py、test_plan_validation.py、test_lampstage_calls.py、test_expert_status.py；新增test_guide_binding.py用于真实合成裁切。若共享fixture需要版本化，可在test_review_contract.py新增v2 fixture辅助，不改其旧@1断言/含义。全量旧调用fixture与新版准入冲突时，先列受影响测试和语义，由01限定升级；不能删除旧测试或把拒绝本身当合法新流程通过。

## 统一@2，保留旧记录

- 新计划schema=vrd-production-plan@2；明确plan_origin.kind=reference_analysis，source/source_review等字段沿A02表，不另造v2b或不同同名合同。原创original_script分支留A04接线，当前明确unsupported_origin，不伪造reference来源使其通过。
- 新工程project_id/revision_id随机生成且独立于目录名，写project.json与plan保持一致。源file/asset/SHA和真实probe证据保存；source_review初始化pending，预算仍未授权，不制造观察/听音/计划pass。新建目录原子发布、已存在目标不覆盖。
- @1可只读检查、查询、下载或按旧已受理身份恢复。旧prepared不能变成新提交；@1 prepare返回legacy_plan_requires_revision。读取旧unknown保留原身份/意图，不能自动“迁移”换ID重投。本卡不实现父子revision创建器，交给下一批A02b。
- JSON解析拒绝重复键、非对象根、NaN/Infinity；数值拒绝bool及非有限值。使用同一已验字节解析证据/计划；项目相对路径且解析后仍在root内，拒绝越界链接。错误只固定code/location。

## 输入绑定与无副作用拒绝

1. validate_plan保留原完整参考时间覆盖/动作/角色顺序/父尾规则，验证source真实字节、probe对应媒体、完整观察范围/证据/reviewer/实际方法。源无音轨、补静音和人未听音三个事实分开。代码只能验证声明与证据绑定，不能假装代替宿主完整观看。
2. 每段最终prompt是项目内严格UTF-8无BOM文件+SHA；不隐式trim或换行转换。平台限制按UTF-16 code units计算。每段最新plan_reviews事件须绑定本project/revision/segment/context、reviewer和非空证据；最新失败/缺字段不可回退旧pass。语义context包括source、window、prompt、动作、保留/变化、交付顺序；仅忽略已经约定的下游尾帧材料化字段，不忽略本段父候选变化。
3. cut_windows在lampstage_expert新制作模式仅从production-plan@2生成投影；独立segment-plan若不一致先拒绝。guide目录inputs/guides/<revision_id>，现存文件不覆盖；源/窗口/retime/fps/音频策略与结果检测/hash写不可变guide记录，聚合manifest原子更新。编码前后核源与结果一致；出错不发布可用项。只读内部research_direct旧入口保持范围，不给客户回退。命令行--fps/--out/--plan不能绕过当前已审guide_spec。
4. prepare在任何网络preview前核source/guide/最终prompt/参考图角色顺序/最新plan_review，motion必须来自本段guide条目。无效时preview/create都为0，也无新request/预算claim。合法prepare仍只是冻结准备，generation_authorized=false，不能顺便提交。
5. 新request=vrd-lampstage-call@2，绑定source_sha256、guide_manifest_entry_sha256、plan_review_event_id、revision_id、plan_context_sha256及原有input摘要/本地资产。外发body沿当前公开平台白名单，不把本地原片分析/内部脚本对象送上游。submit前复验最新上下文与冻结输入；真正已写intent后的未知结果仍按原请求查找，不能由绑定失效导致新attempt。
6. expert_status明确analysis/plan/guide/request的待完成项和legacy只读状态。assemble/delivery仍使用已修的严格规则；若@2必要兼容接线只做版本分派，不放宽动作/真实末帧/证据/完整覆盖。

## 验证与交付

A02表A-a1至A-a10全部转为测试；覆盖同名换源、guide窗口/字节漂移、另一段motion、prompt修改及非BMP上限、参考图调序、部分观察/无证据、后续尾帧补齐不使已冻结A无谓失效、换父使B失效、编码/读取中途变更、@1 unknown不重投。至少一例完整合法@2计划→真实本地合成裁切→fake preview→prepared，再独立模拟单次submit及同ID恢复；无真实服务、秘密或费用。

保存本批基线/增量/哈希/新增与既有断言说明，相关套件及必要全量Python回归。全部合成输入，Python -B/无pyc；网络用fake依赖，不执行真实模型。交付tasks/reports/coordination-20261025/A02a-input-binding.md和.codex-tmp/round06-A；停在01/05复核，由01接续A02b，不自行扩展整个产品。
