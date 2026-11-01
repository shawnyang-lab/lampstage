[待验收]
# A03同片复用与A04产品自主创作实施设计

> 后续执行者按 executing-plans 逐批实施，02为唯一技能源写入者。本文件只批准设计交付，不开放业务源；具体源码批次须01另发范围卡。不commit、不安装、不调用付费服务。

**Goal:** 跨会话复用同一参考片的有效观察，独立绑定新制作；允许已审原创脚本作为另一种合法制作依据，完成产品策划到完整成片。
**Architecture:** 新增本地不可变分析档案与可重建检索索引；观察事实与每次制作参数分开。计划用显式来源联合类型，参考复刻和原创脚本各自验证来源，共用输入冻结、费用、分段审核及完整交付门禁。平台现有上传/单次调用只消费既有字段。
**Tech Stack:** Python标准库、JSON/JSONL、已有FFmpeg/ffprobe、现有客户端FakeTransport离线测试；不新增数据库、依赖或服务接口。

依据：[主PRD1.3](../docs/product/2026-10-21-lampstage-platform-prd.md)、[CR10/CR11规格](2026-10-25-reuse-and-product-creation-spec.md)、[A02设计](2026-10-25-a02-skill-spec.md)、[第三轮卡](2026-10-25-round03-dispatch.md)。S指C:/Users/boss0/.codex/skills/video-replica-director；下表文件均相对S。本轮仅另改获准两个旧测试fixture，不把以下设计记为实现。

## 1. 当前能力与最小接线缺口

| 当前文件/能力 | 可沿用 | 不应误认为已具备 |
| --- | --- | --- |
| scripts/inspect_media.py | 完整本地解码、帧/时间证据、末帧报告 | 正常播放/听音或动作理解自动通过 |
| scripts/init_expert_project.py | 新工程原子创建、复制素材与记录 | 跨项目档案库、可验证父子修订；当前仍要求参考片 |
| scripts/validate_plan.py | @1计划时序/动作/依赖结构、plan_context归一 | 无参考脚本来源；已审提示词与motion来源绑定（A02a仍缺） |
| scripts/review_contract.py、assemble.py、delivery_status.py | A02c严格审核、全部段/动作和最终五维 | 观察跨项目复用或旧QA继承 |
| scripts/variant_impact.py | 只读变更/依赖后代/锁定与商品适配分析 | 真实创建子工程和复制权限 |
| scripts/template_recipe.py、family_recipe.py | 从明确选择的已接受样本归纳规则草案 | 同片内容索引、授权缓存或跨会话观察档案 |
| scripts/lampstage_calls.py、lampstage_mcp.py | 现有上传、预览、单次调用与恢复状态机 | A02d客户专用边界和新B02合同已完成 |

优先顺序：A03-1档案保存检索→A03-2影响与计时→A02a输入绑定及A02b新制作身份→A03-3接入当前制作→A04-1原创计划→A04-2生成适配/内容验收→A02d客户合流。A03前两批可纯离线先验证；客户包、真实生成不能越过后续依赖。

## 2. A03持久化与归属合同

### 2.1 路径与不可变版本

CLI显式接收`--library-root <用户选定本地库>`，不扫描磁盘或个人配置，不自动上传。目录结构：

```text
<library-root>/<account_namespace>/index.json
<library-root>/<account_namespace>/analyses/<source_sha256>/<analysis_id>/record.json
<library-root>/<account_namespace>/analyses/<source_sha256>/<analysis_id>/evidence/<sha256>.<ext>
<library-root>/<account_namespace>/analyses/<source_sha256>/<analysis_id>/source/reference.<ext>
<project>/records/analysis-use.json
<project>/records/analysis-metrics.jsonl
```

analysis_id为新随机UUID，record一旦发布不覆盖；补查产生新版本并记录parent_analysis_id/parent_record_sha256。同SHA有多版本，索引只作为候选定位，读取时重新验证record与每份证据。写入同库staging目录、复制前后校验、flush/fsync、原子rename；同目标存在则冲突。损坏索引可由显式本namespace的记录重建，不扫描别的账号。原项目删除后库内源片和证据仍可验证；用户未授权长期保存媒体则仅项目引用，源文件消失返回source_unavailable而非假命中。

归属不能由用户传入owner字符串证明。客户模式namespace由宿主已验证连接上下文提供稳定主体标识的本地摘要，不存Token/账号秘密；当前缺此宿主信任接线时返回owner_context_unavailable，禁用跨会话私有库，仍可在本次新项目分析。离线测试用显式FakeOwnerContext，不能宣称服务端授权验证。不同账号切换清除内存索引；不列举其他namespace命中信息。所有路径解析后须仍在授权根目录，拒绝穿越/外部symlink；库沿用当前OS账户权限，本地文件可被用户编辑，摘要不是防恶意篡改签名。服务器仍必须独立验证上传资产/任务归属，不相信本地owner字段。

### 2.2 record.json（拟定vrd-analysis@1）

| 字段 | 约束 |
| --- | --- |
| analysis_id、schema、analysis_version、created_at | ID唯一；schema/主版本白名单，未知版本不猜兼容 |
| owner_namespace、origin_project_id | 与可信连接上下文及原项目引用一致；不能跨客户命中 |
| source | file、sha256、size_bytes、media_metadata、inspection_report={file,sha256}；文件名仅展示，不参与身份 |
| provenance | source_asset_id或本地导入声明、rights_status、evidence；复用不等于版权清除；缺来源证据禁止客户发行/外传，保留本地待审 |
| observations | observed_ranges_s、actions、shots、rhythm、audio_facts；每项稳定id、区间、事实/推断/未知、证据引用、reviewer及method |
| applicability | 商品结构/人体接触/场景尺度限制、不可证明项；不能把旧产品特征直接变新产品事实 |
| review | 完整观察结论、证据SHA、分析器/宿主/方法版本；静态帧不能标已播放或已听音 |
| parent | 可空；补查版本的父ID及父摘要，不覆盖父事实 |

首次建立索引前核实源SHA、完整解码、所需观察区间覆盖、证据真实存在/非空/哈希相符、版本与归属；不为填满记录自动补观察。schema兼容采用显式读版本表；方法变化影响可信观察时重新补查，不自动转成新版本pass。

### 2.3 查询与使用回执

新增analysis_store.py接口：

| 函数 | 输入与职责 |
| --- | --- |
| save_analysis(root, owner_context, source, record, evidence_files) | 校验§2.2完整对象和本地文件，复制到staging并原子发布新analysis_id，更新索引 |
| find_analysis(root, owner_context, source) | 流式计算本次源文件SHA，在该可信namespace检索，再调用load验证候选；不按文件名或相似画面命中 |
| load_analysis(root, owner_context, analysis_id, source_sha256) | 校验归属、源/记录/证据指纹和版本，返回可复用对象或固定失败码 |

均返回`{status, analysis_id, record_sha256, reasons}`，status限hit/miss/needs_review/blocked；错误用固定码，不回显证据正文/秘密路径。find按实际文件流SHA查询；改名同字节命中，同名换字节miss；只支持字节相同，不做感知相似自动复用。load核源、证据、来源、主体、版本，任一不符不选更宽松旧pass回退。

项目analysis-use.json记录parent_analysis_id、record_sha256、source_sha256、继承观察ID、补查ID、失效原因、本次参数摘要、created_at。它只表示引用观察，不是新片QA。复用观察保留原reviewer/时间，不能伪造成本次又完整观看了一遍。

## 3. 变化影响与独立制作

新增analysis_reuse.py：`assess_reuse(analysis, previous_parameters, current_parameters, plan)`返回reusable_observations、recheck_items、affected_segments、blocked_reasons。参数均以本地资产SHA+语义字段规范摘要比较，文件名不是身份。

| 变化 | 直接补查 | 传播范围 |
| --- | --- | --- |
| 产品 | 结构、开合、件数、尺度、使用动作、卖点真实性 | 引用该商品事实/动作的段，再沿start_from_segment、连续性及共享引用依赖传播 |
| 人物 | 外观、服装适配、手部/身体接触、动作可执行性 | 有该人物的段及承接其尾态的后代 |
| 场景 | 尺度、接触平面、遮挡、光影、出入画 | 受影响镜头与连续空间后代 |
| 时长/速度/裁切/画幅/音频 | 时序、动作是否截断、构图、口播/节奏匹配 | 对应guide和EDL；声音变化不自动改无关视觉事实 |
| 未知参数/丢失映射 | 不能证明不受影响 | needs_review，保守扩至相关段；全局缺证据才完整重分析，并记录原因 |

实现固定点闭包直到无新增段；锁定项与影响集合相交则blocked，不能自动解除锁。变化仅局部且原观察有效时full_analysis_calls应为0；局部补查可以非零，但每次记录原因和观察范围。分析中的实际动作与新版要求不相容时修改已审计划，不能悄悄删动作。

guide复用键为source_sha256+source_window+retime+fps+fit+dimensions+audio_policy+编码方法版本，输出文件SHA与清单都需验证；任一参数改变只使相应guide失效。生成片段另需所有输入/提示词/上下文/使用权一致和新项目显式审核，默认不继承QA。原片分析复用与生成片段复用是两个决定。

新制作使用独立project_id、revision_id、新请求身份，预算初始未授权；不复制jobs/requests/selections/qa/cost/budget账本作为新事实。父引用仅追溯。父有unknown调用不被新制作“解决”，继续原ID恢复；明确选择新制作也不能复制旧批准。A02b创建器负责staging和身份，A03只交引用及影响结果，不另造第二套创建器。

## 4. 测量与验收

analysis_metrics.py写追加事件：run_id、project_id、analysis_id、阶段、start/end、monotonic_elapsed_ms、mode(first/reuse)、full_analysis_calls、partial_analysis_calls、observed_ranges、cache_lookup_ms、failure_reason、human_intervention、声明的计量来源。模型/宿主分析调用在实际派发点计数，不以缓存hit自行填写0；记录不完整标unknown。

阶段至少lookup、完整分析、局部适配、方案准备、素材准备、生成等待、审片、返工、总耗时；本地耗时用单调时钟，跨进程用各阶段独立事件，不用墙钟相减掩盖时钟跳变。失败及取消也记录。比较同源、相同质量标准/参数变更类别下首次与复用两次，分别报告分析次数、准备时间、总时间及质量结果。只证明少做了重复分析，不承诺生成模型更快或固定节省百分比。

记录接口为`record_analysis_event(project, event)`：必填event_id/operation_id、phase、started_at、elapsed_ms、outcome、observation_mode及measurement_origin，拒绝重复ID内容冲突、负耗时和bool冒充数字。实际分析目前由宿主专家完成，因此必须在宿主发起完整观察/局部检查的动作边界写start/end，并关联宿主可提供的调用ID；若宿主未暴露模型调用计数，只报告已记录的分析操作次数，model_api_calls保持unknown，不能将逻辑操作次数冒充API次数。离线FakeObserver证明命中后完整分析调度次数0；真实宿主是否避免重复完整分析须由操作记录、观察范围和实际耗时共同验收。

## 5. A04双来源计划与真实制作阻塞

拟定统一`vrd-production-plan@2`使用`plan_origin.kind=reference_analysis|original_script`，共用project/revision、output_requirements、required_actions、segments、delivery_plan、未解决冲突及review绑定。与A02a设计统一为一个schema演进，不在两个文件各造@2。

reference_analysis分支必须有source绑定、analysis-use和源时间窗，继续验证完整原片覆盖；original_script分支必须有product_fact_card、selected_concept、script及各自文件/SHA/审核记录，使用`script_window_s`和`target_duration_s`，不得出现伪造source_review或虚构source_duration。此分支验证脚本时间轴完整覆盖、每项已确认动作/卖点/字幕/口播恰好映射到交付段。禁止用`if no source: skip validation`绕过门禁。

product-brief.json事实按verified/uncertain/prohibited分类，每条fact_id、证据、适用型号、来源和确认人；价格、销量、功效无证据则不能进入脚本。audience/hook均为策划假设，不冒充市场数据。concepts.json记录多个创意的受众假设、开头、产品价值展示、行动引导、事实引用与可拍性；数量跟随本次任务，用户选择或明确委托选择后固定selected_concept_id。script.json逐镜头含前态/动作/后态/人物/场景/相机、产品锁定点、口播字幕、音频、事实ID、时长与CTA，审核绑定脚本SHA。

当前单次视频路线需要motion视频，不能因为原创模式就向现有API发送不存在的新字段、空motion或假原片。A04-1可完成合法脚本计划和离线交付验证，真实生成另有明确门槛：

1. 用户已有动作素材时，它是原创脚本的motion_input，按A02a核验动作/时长/权利；不记成参考复刻分析。
2. 图片/人物技能可准备已审分镜图。若使用本地animatic生成guide，必须真实输出符合现有预检的视频/音轨，声明为脚本生成指引并审查是否足以表达动作；静态平移不能证明复杂商品操作已可生成。
3. 若需图生/文生视频制作motion，先验证宿主实际已安装能力与现有合同，并单列费用授权；本设计不宣称已有该能力。能力缺失返回motion_generation_unavailable，保留事实/脚本/素材，禁止偷偷退回旧制作器。03若需新增服务能力另发合同及源码卡，本设计不自行实现。

原创成片共用A02c候选解码、reviewer、动作帧范围、完整EDL、最终五维及用户接受。新增content_checks验证商品事实/已审卖点、CTA、字幕口播和脚本兑现；结构验证不替代真实观看听音。反馈修改脚本后用A02b影响闭包，新上下文重审，不覆盖旧版本。没有发布数据标creative_reviewed/performance_unverified；可选效果记录要平台、观察周期、指标定义、分母与来源，不能以播放量替代成交、不混入本地QA，不授权发布/投流。

## 6. 已有技能规则复用与来源条件

本轮只读4份本地SKILL规则，未调用外部服务、未复制整包。后续拟参考的是需求规则，具体纳入前仍需来源补证和逐项转换清单；本地存在不等于第一方权利已核实。

| 本地技能（C:/Users/boss0/.codex/skills/下） | 可参考规则 | 不能据此宣称 |
| --- | --- | --- |
| product-audience-insight/SKILL.md | 产品定位/场景→人群假设→创意角度 | 文件是公开metadata适配；受众规模/兴趣ID需实际授权数据，不能离线编造 |
| viral-creative-rewrite/SKILL.md | 产品事实为锚、清理继承品牌/无依据主张、分析后再生成 | 要求参考广告，不能作为无参考创作引擎；metadata不是官方完整包或素材授权 |
| wall-panel-promo-generator/SKILL.md | verified/uncertain/prohibited、型号事实、几何尺度锁和商品QA | 只覆盖特定墙板六图活动，不能直接当通用视频完整链 |
| video-prompt-variator/SKILL.md | 基线锁定、差异/漂移检查、产品资料优先 | 要求original_prompt且限小幅变体，不承担从零脚本或生成 |

四者均无跨会话内容索引/归属/计划重新绑定/预算隔离。保留S现有image-generation对接规则可准备参考素材，成片生成及审核仍按本设计接线；不把未核权的技能纳入客户包。

## 7. 精确批次、文件与可运行验证

以下均为后续建议授权范围，不是本轮改动；每批先快照、补失败用例、跑红、实现最小变化、跑对应及完整套件、提交独立报告。后续源修改若影响表外文件，列路径与原因交01，不直接扩写。测试统一在S运行`python -B -m unittest discover -s scripts/tests -p '<指定文件>' -v`，子进程禁止pyc；全量用`test_*.py`，无真实网络。

### A03-1：先交可测的档案保存检索（不依赖生成）

新增scripts/analysis_store.py、scripts/tests/test_analysis_store.py；修改references/expert-operations.md。职责及API按§2，不改initializer、平台或当前严格门禁。

- [ ] 写测试：同字节改名hit；同名换字节miss；不同FakeOwnerContext blocked；证据缺失/空/错SHA、未知schema、损坏索引、外部路径均失败关闭；原子发布失败不留可命中记录。
- [ ] 跑test_analysis_store.py确认新增接口缺失导致红；实现流式SHA、namespace校验、不可变存储、原子索引、重新加载验证。
- [ ] 重跑正负例；结束一次Python进程后在第二进程命中同档案，证明不依赖内存或聊天历史。
- [ ] 保存实际调用/耗时证据与来源清单；本批出口只是可验证分析档案，不称新版视频已完成。

测试接口示例（FakeOwnerContext与temporary_library为测试本地构造，拒绝访问真实账号）：

```python
saved = save_analysis(root, owner, source, complete_record, evidence_files)
renamed.write_bytes(source.read_bytes())
assert find_analysis(root, owner, renamed)['analysis_id'] == saved['analysis_id']
renamed.write_bytes(b'different source')
assert find_analysis(root, owner, renamed)['status'] == 'miss'
assert find_analysis(root, other_owner, source)['status'] != 'hit'
```

### A03-2：参数影响、复用决策与计时

新增scripts/analysis_reuse.py、analysis_metrics.py及tests/test_analysis_reuse.py、test_analysis_metrics.py；修改scripts/variant_impact.py（仅抽取复用已有闭包，不引入执行）、references/production-plan.md。

- [ ] 写A→B→C依赖、独立D用例：A产品变更影响ABC不影响D；锁C则blocked；未知依赖保守needs_review；音频变化不扩大无关商品事实。
- [ ] 写guide键参数逐项变化失效、完整分析次数0而局部补查计数真实、跨进程计时/失败事件保留用例。
- [ ] 运行两个新增测试红→实现§3固定点闭包与§4事件接口→重跑两个测试及test_variant_impact.py。
- [ ] 生成合成首次/复用对比报告，明确它证明计量逻辑，不是实机提速比例。

### A02a/b接线批：必须先于A03新制作执行

沿用A02已列的scripts/init_expert_project.py、validate_plan.py、cut_windows.py、lampstage_calls.py、expert_status.py、variant_impact.py、vrd_records.py及对应test_source_bindings.py、test_revision_creation.py、test_plan_validation.py、test_lampstage_calls.py；references/production-plan.md、expert-operations.md。只在新派单中合并具体子范围，不一次开放所有文件。

- [ ] 先冻结统一@2来源分支字段；参考来源绑定真实source/guide/prompt/review摘要，prepare/submit逐项核对，不从输入参数猜分析已完成。
- [ ] 父子创建复用现有原子初始化；按§3预算/请求/QA隔离，反馈与锁定冲突负例必须先红。
- [ ] fake transport断言不匹配时无preview/create调用，unknown旧请求不重投；参考分支@1旧历史继续可读，不能自动迁移。

### A03-3：跨会话入口与新项目绑定

修改scripts/init_expert_project.py、expert_status.py；新增scripts/tests/test_analysis_project_reuse.py；修改references/expert-handoff.md、expert-operations.md。analysis_store/reuse必要接线仍02唯一写入。

- [ ] 新入口参数为analysis_id/source/parameters，新项目写analysis-use回执而非复制旧QA；模拟关闭会话后只给已选择参考文件和新参数即可找回档案。
- [ ] 依次验收R01–R08：产品、人物、场景、组合变更；换源/失权/版本失效；新ID与未授权预算；保持未变观察而重审新输入/计划/候选。
- [ ] 验证父工程全部哈希不变、无旧请求/预算账本复制；运行test_analysis_project_reuse.py与全部Python测试。

### A04-1：合法原创脚本来源与策划交接

新增scripts/product_creation_plan.py、tests/test_product_creation_plan.py、tests/test_plan_origins.py；修改scripts/init_expert_project.py、validate_plan.py、review_contract.py及references/production-plan.md、expert-operations.md、expert-handoff.md。

- [ ] 无参考的完整fact/concept/script正例，缺事实证据/未选创意/未审脚本/卖点无fact_id/脚本漏段/混用source字段负例先红。
- [ ] 实现§5双来源判别，分别验证来源后投影为同一required_actions与segments；完整审核与EDL不增加跳过分支。
- [ ] 改脚本一处使旧context审核失效；未变旧版可读；原创/参考相同缺动作EDL均拒绝。运行上述两新测试及test_review_contract.py、test_delivery_coverage.py。

### A04-2：脚本到素材/生成/完整交付

新增scripts/script_guide.py、tests/test_script_guide.py、tests/test_product_creation_pipeline.py；修改scripts/cut_windows.py（显式分派来源）、lampstage_calls.py、expert_status.py、assemble.py、delivery_status.py；扩展test_lampstage_calls.py和test_delivery_status.py。

- [ ] FakeCapability无合法motion来源返回motion_generation_unavailable且外部调用0；有已审motion按既有合同准备，不传原创计划内部字段。
- [ ] 合成媒体验证脚本→guide→计划→候选→全片，动作/商品/口播字幕任一未审只能preview；guide构造不写source_review。
- [ ] 反馈修订保留旧版、影响闭包、预算及unknown不重复提交；缺能力保持阻塞而非宣称原创制作完成。
- [ ] 运行两新测试、test_local_pipeline.py及全量；真实动作质量与宿主支持另由用户手动交接WorkBuddy测试。

### A02d：最终客户合流依赖批

文件范围沿用A02 §8客户核心/adapter/stdio、显式构建清单与正式专家7个共同路径，不因本设计自动开放正式源。拟新增analysis/product_creation本地工具只有宿主owner上下文与连接生命周期核验后才能暴露；网站不新增制作器，不自行新增后端端点。先确认B02现有合同版本映射，再FakeTransport验证客户只见Token、来源清单与包内文件allowlist，保留当前2K图片能力；生成旧模式不得回退。

## 8. 本轮执行记录与出口

本轮实现范围仅A02c-F1两测试fixture，结果见[收尾报告](reports/coordination-20261025/A02c-followup.md)。本设计没有创建上述业务模块/测试、没有运行设计中的功能或真实生成；明确的接口签名是拟实现合同，不能视为现有API。

只读子审a03_a04_skill_scan实际spawn参数gpt-6-sol/medium/fork_turns=none，核查四份规则及新规格，未写文件/调用外部服务；主代理承担设计及最终核对。未读取Hypit受限源码、凭据/.env，未操作WorkBuddy、安装、部署、付费、发布、schema、commit/push。

建议01先批准A03-1精确三文件范围，完成内容身份/归属/跨进程命中证据后再开A03-2；A04原创来源与A02a统一@2设计先核对，不先放宽现有门禁。产品效果、真实提速、安装/权限、费用及商用来源均保留独立验收。
