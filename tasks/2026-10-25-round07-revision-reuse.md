[实施卡：A03-R与A02a-R已由01独立接受，01发送后执行]
# A02b/A03接续：真实新修订与同片复用接线

A02a57文件已冻结独立复验，随后A03-R元数据/提交取消两项与A02a-R编辑资格P2均由01固定源码重放原见证接受。沿用户批准长任务；本卡是实际接续实施，不证明已实现。S为技能源，R为平台根。02唯一写本卡文件；analysis_metrics.py已由独立子任务交付后01接管修正并接受，按COORD-analysis-metrics-review.md最终接口只读接入，接口调整须协调、不并行覆盖。customer_receipt.py及对应新测试由另一个原生子任务交付、仍在01复核，本卡不使用、不改动；全目录保护清单可记录为明确他方新增。

## 源码与接口

新增S/scripts/revision_creation.py、analysis_reuse.py；修改init_expert_project.py、variant_impact.py、expert_status.py、source_bindings.py、validate_plan.py、vrd_records.py中实现新身份/父快照/本次analysis-use所需部分。analysis_store.py仅为D06明确修补或受信内部接线最小变化，不能添加public trusted工厂。文档references/production-plan.md、expert-operations.md、expert-handoff.md。新test_revision_creation.py、test_analysis_reuse.py、test_analysis_project_reuse.py，扩展test_variant_impact/init_expert_project/plan_validation/expert_status及必要已列fixture；旧断言保留，@1历史和@2新制作分开。

按A02§6、A03§3/4/7，不另造plan@3。initialize_revision(dest,parent_project,change_file)可由独立模块实现并从initializer CLI分派；CLI明确--parent-project/--change，与旧--parent备注分开。新增assess_reuse(analysis,previous_parameters,current_parameters,plan)保持纯函数。源不同必须新分析，不依名字/感知近似缓存。

## 真实修订

1. 显式父ID/revision/plan/选中候选/相关审核证据形成parent_snapshot；只读校验实际文件。父无整片只能按合法accepted_segment引用，不能伪称整片已接受。原@1可读来源资料但不能复制旧资格，若缺可验证父身份仅新建计划并明确legacy来源不可作为严格revision证明。
2. 新project/revision/request独立。白名单change_set含段、语义字段、before/after摘要、理由/证据；禁止改身份、预算授权、request/attempt/QA结果。父子语义逐字段比较，任何未声明变化拒绝。locked_set真实原值核验，影响闭包碰锁拒绝，不自动解除。
3. 依赖包括start_from_segment、连续性及共享图像/产品事实引用。以实际引用映射求固定点；不信调用者affected数组。未知映射不能宣称未受影响，列具体补查或阻塞。product_swap继续完整产品动作适配；人物/场景可local_edit但身体接触/尺度等实际限制必须进入补查。
4. 只复制明确选择的输入和候选资产，复制前后SHA核验。候选reuse_manifest初态pending_review，不能继承selections/qa/accepted。父尾变动使后代绑定失效；合法未变输入可保留观察和guide，但都核完整key/实际字节并重新绑定子计划审核。
5. 子预算未授权amount/unit=null，不复制jobs/requests/cost/budget或旧callID作为新请求。父unknown继续原ID核查；子规划可以保存，但新提交前须明确解决重复风险及独立授权，不能“换版本”清除旧未知。无模型/付费调用由创建器触发。
6. 同级独占初始化锁+staging原子发布，同dest已有返回固定冲突或可证明同revision幂等；进程争用无覆盖。读父/复制期间变更即失败，父字节不变；失败不发布可使用子工程，不清理非本任务目录。

## 复用连接

本批提供受信owner参数的内部函数供后续customer adapter调用，不把owner/trusted暴露为CLI用户自证。无真实owner CLI返回owner_context_unavailable。lookup同源档案→重新核源/证据/方法/版本→assess_reuse→显式用户补查材料→独立新制作。保存analysis-use.json的analysis_id/recordSHA/sourceSHA、继承观察ID、补查ID、失效原因/参数摘要；它不等于新视频QA。

变化映射产品、人物、场景、组合、时长/速度/裁切/画幅/音频；不相关且已验证观察可复用，相关范围必须补查。guide键包含source/window/retime/fps/fit/dimensions/audio/encoder版本；键或字节任一变化不可复用。未审新prompt/计划不能因为库hit通过A02a门禁。

接入已验analysis_metrics记录真实函数/调度边界，FakeObserver在测试明确synthetic；首次完整分析操作1、同源合格局部复用完整分析调度0可作为离线调度证据，不当真实模型API数或宿主提速。真实host未暴露调用ID时model_api_calls未知。不要把cache hit自行等同所有分析次数0；局部检查、失败取消必须计入。

## 验收

A-b1至b10全覆盖，另R01–R08同片产品/人物/场景/组合、换源、证据/方法失效、锁冲突及跨两进程新会话。使用真实本地合成媒体做完整新项目→档案→改变参数→子项目→fake prepare正例；不只比较手写JSON。证明父工程全哈希不变、子无旧预算任务QA、坏输入无preview/create、同dest并发原子、未变观察保留/变更观察待审。包括改变实际父候选及父尾后代失效。新的合法流程在@2下通过，不删除旧@1只读测试。

报告R/tasks/reports/coordination-20261025/A02b-A03-revision-reuse.md及.codex-tmp/round07-A。记录增量/版本/独占范围/测试/实际计时来源，运行相关套件和必要全量第一方Python回归；不碰平台/客户包/原生配置，不安装/联网/真实生成/WorkBuddy。交付冻结后由05复验，之后才接原创与客户适配。
