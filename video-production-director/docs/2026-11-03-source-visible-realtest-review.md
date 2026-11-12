# [待验收] 源可见复刻一次实测：独立审核准备与交叉审查

日期：2026-11-03（Asia/Shanghai）。来源：统筹工单 tasks/2026-11-03-source-visible-realtest.md。当前目标是先按修订输入完成受控实测，再由结果支持通用化，不把本次提示词修正称为已安装通用专家优化。

角色/thread：Skill主研发、独立审查者 01a18f42-adff-7a71-b42e-d8a29a47ef60；统筹验收，专家负责实际项目/宿主/执行。本轮工作区 lamp-saas-mvp-next，分支 codex/next-phase-20261103，HEAD 6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c。唯一允许写本文件；不改实现/schema/测试/manifest/专家项目/根治理/HANDOFF，不安装宿主、不调用平台、不生成、不commit/push/部署，不读凭据/env/旧预算正文/私密memory/Hypit受限源码。已有脏现场保留。

## 预先确定的记录与顺序停止标准

每次阶段记录都分开标注：文本准备、正式输入校验、真实prepare、submit、原ID核查、下载、技术审核、内容审核、用户接受。未发生写NOT_EXECUTED，缺真实字段写UNKNOWN，不从前一阶段成功推导后一阶段通过。记录本次真实项目/修订、原始与派生文件路径及SHA、冻结输入索引、prompt/guide SHA、request hash、平台/供应商ID、时间及真实回执引用；不记录凭据、私密原始响应或签名URL。报价、计费单位、金额约束和费用观察分列，报价不冒充实际账单。

1. 输入关：核冻结v1 manifest原SHA 4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243、两段6+5秒及21来源来历；实际新身份/归属/素材/计划审核不能用历史ID或旧pass代填。输入实际审阅仅针对当前计划、prompt、guide、人物/商品/场景，不要求先生成视频。静态页、完整正常播放、听音分别记。正式校验缺项如实阻断，不造pass。
2. 请求关：客户prepare在preview/报价前就要求有效的本次显式预算授权和max_platform_credits；此前金额未明确时仅可先完成本地init/素材/计划/校验，不能要求无预算先prepare报价再补预算；现用户已明确本次合计20 Token、每段最多10 Token、6+5秒各一次、无自动重试，金额未知阻断已解除。获本次有效约束后，真实prepare回执须绑定当前请求，再核request_sha256、准确用量/报价是否在该约束内；未满足执行前置不得submit。不借旧服装或tz-huaping预算。prepare本身不代表已生成或全程只读。每段一次应省略delivery_policy；bounded_retry@1会预留三尝试，不符合本次范围，不得使用。
3. seg-1最多一次新候选：完成后冻结实际文件/版本/SHA，先核E01拿起连体衣、E02盖身、E03第一组扶臂/袖口、E04另一组扶臂/袖口、E05开襟整理、E06-S1胸前红条近景。对应C01–C06逐项记录实际切换前后帧/时间及证据；尾端必须是中间红条附近指尖的胸前近景，不能提前全身终片、倒回或重复收尾。两组袖口需独立空间/动作证据，不猜解剖左右，不强加源未见的完整穿袖/穿腿或逐颗扣合。
4. 前段失败、unknown、动作遗漏/乱序、明显身份商品错误、切镜冲突或尾端不符即停；不以平台completed代内容合格，不为凑整片继续seg-2，不自动重试/扩展候选。远端unknown只核原ID；恢复或状态查询不得转换成重新submit，原ID/请求绑定不能确定时交统筹。
5. seg-2最多一次，须先有前段合格的真实审阅记录与明确的继续判定，并且后段衔接输入真实可用。审核E06-S2近景接续、E07下腹/裆部布边、E08翻开内侧/回拢、C07直接切全身、E09撤手、E10终态展示；不能重演前段或把直接切换写成连续拉远。源C07 9.266667→9.300000与guide2 #103 3.433333→#104 3.466667分别引用，不能将guide2时间直接加6。
6. 组合版另冻结独立artifact/version/SHA，按组合片实际时轴审核十父事件、七处切镜及段间边界；不把两段QA拼成成片pass。用户尚未审片时userAcceptance=unknown，不能晋升accepted。本次“前段可继续”是受控流程判断，不冒充用户对最终成片的接受。

## 真实衔接：计划约束与运行绑定分开

冻结v1的start_from_segment=null只表示未绑定运行前段；原start_state只作静态姿势/构图参考，不能证明实际两段连续。前段完成后先取得其实际尾帧/末端短窗、候选版本/SHA、所取帧PTS及帧SHA，与guide2起态和目标人物/商品/手位/构图对照。需要尾帧输入时，由专家用宿主现有支持方式绑定，并保存后段真实输入及request hash；若需新增上传或改变冻结输入，列具体文件/原因/差异交统筹，不能静默改v1或假设允许批量上传。

统筹本轮已裁定：seg-1技术/内容/近景末端真实合格，且末端短窗与冻结guide2/原start_state的身份、商品、手位、构图实际未见实质冲突时，允许以原冻结静态参考独立生成seg-2一次，不强制新增尾帧上传，不再逐次申请同范围许可。必须报告“运行时尾帧未绑定、连续性未保证”，不能将null改成假ID放行；存在实质冲突或确需改输入/新增上传则停报具体差异。实际组合片仍须核重复/冻结、手位跳变、人物商品漂移和切镜错位。

## 六层真实证据与未安装QA v2的处置

开发区QA v2已76项离线验证；宿主未安装。当前不称其在宿主执行，不以离线测试替代真实审片。现有契约要求每层绑定当前artifact绝对路径、独立version、实际SHA、真实reviewer、含时区reviewedAt、实际存在的非空本地evidenceRefs；预期窗口与实际观察起止分列，实际action区间满足0 <= start < end <= 当前有限正probe时长。

| 层 | 本次所需真实记录 | 当前新实测状态 |
|---|---|---|
| technical | 原输出与派生片分别核SHA/有效尺寸/正时长及实际probe日志；若完整解码另记实际命令/结果，probe不冒充完整解码 | UNKNOWN |
| visual | 实际人物、商品、衣物结构、帽袜/场景、手/身体伪影逐项审阅及对应帧/片段；输入约束存在不等于输出正确 | UNKNOWN |
| action | seg-1 E01–E06-S1、seg-2 E06-S2–E10及切镜/跨段逐项真实观察；缺失/错序/重复明确fail或unknown；实际区间不用计划数字代填 | UNKNOWN |
| audio | 实际听音/同步/异常与合同对照；checks.listened明确pass才可通过，音轨存在不作听音证据 | UNKNOWN |
| playback | 完整、正常速度观看/听音记录；checks.normalSpeed及completePlayback明确pass；抽帧/非空文件不替代播放 | UNKNOWN |
| userAcceptance | 用户针对当前最终版本/SHA明确接受或拒收的记录；前段继续判定、旧片商品通过和completed均不替代 | UNKNOWN |

本次可以不先安装QA v2而生成隔离候选，前提是专家实际确认宿主执行路径不会自动晋升/覆盖accepted，所有新结果保持未接受候选，人工逐层据实留证并由统筹复核；六层未全pass绝不晋升，不调用旧的宽松promote入口。此为人工流程控制，不宣称拥有软件强制门禁。若宿主自动晋升无法禁用/隔离，或执行必须经过旧宽松晋升入口，停止在submit之前，向统筹提出最小宿主更新裁定：仅QA证据校验与两晋升入口及其必要依赖，独立核实际文件SHA/依赖、入口与离线失败用例，禁止整包覆盖。当前不要求或实施安装，最小具体文件集以真实宿主差异为准，不能先猜版本已兼容。

## 实测后待确认的通用候选规则

| 候选规则 | 本次需留下的证据 | 后续验证要求 |
|---|---|---|
| 源可见事件/切镜分析 | 源/guide独立时轴、观察范围、相邻帧切点及不确定项；源省略与已见动作分开 | 换另一条含动作/剪辑的参考片验证，不硬编码儿童/衣物/七切点 |
| 计划-prompt一致 | 每个必需事件、对象、顺序、切换与末态在计划和prompt的对应及实际遗漏/冲突 | 测新领域与冲突提示词，明确哪些可结构检查、哪些须人审 |
| 分段衔接 | 计划末态、实际尾帧、后段真实绑定、组合边界观察及失败点 | 对不同分段/剪辑方式验证；null不得当已有连续性，不能只凭单例认定通用 |
| 逐事件输出核对 | 绑定真实输出SHA/版本的实际事件区间、切点、六层与用户结果 | 保留失败案例为回归依据，测试缺事件/错序/重复/假通过；另经授权才增加付费样本 |

以上仅列候选方法与取证要求，不提前修改通用专家/Skill，不声称本次已成功或单例已证明泛化。实测后由原所有者提出各自最小实现/测试/宿主范围，统筹再派发。

## 实际工作记录与待核交付

已读本轮工单、当前角色入口/STATUS与QA-EVIDENCE-CONTRACT v2，实际分支/HEAD匹配。接单时仅完成审核准备；现已收到专家阶段1正式冻结交付并完成最终只读交叉核，结论见末节。仅本地项目/材料及交接准备已核，真实prepare/生成/报价/费用和输出六层仍未发生或UNKNOWN，不补填pass。

接单回报：已实际成功发送统筹thread 01a18812-e080-7762-af86-076dbd40a3ff，返回目标threadId且isError=false；仅供登记，无需回信。

准备文本本地检查实际退出0：六层表齐全、真实尾帧/null区别及宿主离线边界存在、无自动重试与单次顺序约束存在、无行尾空白。只验证文本覆盖，不证明宿主安全路径或媒体效果。


## 具体运行门禁补充核读

统筹补充依据后，本轮已实际只读相关第一方客户代码：lampstage_customer_calls.py:242–249先执行budget.project_gate，缺max_platform_credits拒绝；customer_cost_report.py:57–62先核授权头；lampstage_call_core.py:337–347读取有效平台授权并核绑定，380–399之后才preview/冻结报价及请求。故本次有效预算项目/证据绑定是prepare前真实依赖，不是重开用户实测意图；现已获用户本次合计20 Token/每段10 Token授权，不能再写金额完全未知，仍不伪造绑定或以旧预算替代。未读取任何真实授权文件/值。

已读source_bindings.py:133–143的prompt绑定字节解码/UTF16上限，391–405及440–480的guide manifest、本次完整prompt相等、plan_review及上下文再校验。未来交付不能只拿call_record摘要当prompt/guide SHA证据；须有真实项目内绑定文件及请求body全文相等检查的非敏感结果、request hash与guide manifest entry绑定记录，不在回报里倾倒私密响应。当前本地代码证据不证明宿主同版本，宿主版本仍待实际核。

本轮另独立读取冻结prompt原字节并UTF-8解码，实际UTF16 code units为3690/3645，SHA分别dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d、09f02d22ed22b1c9f5ae373e4dafe73a94f8ed3364a7e8978c0d805d0427076f；manifest原SHA再次匹配。统筹的3676/3631为换行归一后的长度；原文含CRLF，差14个code units，故实际请求要按绑定原文全文核对，不能静默归一换行。两种计数均小于12000，不构成截断理由，不修改v1。这里只证明冻结输入，不代表已核新请求。

已实际核lampstage_call_core.py:329–330、369–370、436：仅允许显式bounded_retry@1或省略，省略才不进入body且预留1 video_unit；bounded_retry@1预留3。此为本地版本源码事实，真实宿主/回执仍待核。


## 专家进行中交付的只读预核（不是最终冻结审查）

已读专家本轮执行中报告、local-init-result.json、materialized-inputs.json及新计划/guide manifest相关身份与绑定字段。新身份project-6e5ad373465f46a9bd987c71d8f9d060 / revision-02b33c16f36e47b8923f04b41d465315明确仅本地初始化身份，parent=null，非新平台project创建成功。独立新项目位于workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/。

本轮只读Python -B实际逐项核materialized-inputs中17项副本的字节数及SHA，全部匹配、退出0；包括源片、七张参考、两guide、两prompt及五份冻结辅助文本。两guide仍为原字节；计划引用两prompt SHA仍匹配v1，6/5秒、start_from_segment=null保留。新计划source_review实际为pending，not_performed_this_run/not_heard_this_run，reviewer/time未填；remote_guide_ids两段均null，reference ID仅历史输入记录。本地素材化不代表远程归属/输入审阅/prepare通过。该轮预核时专家尚未冻结；最终完整指令及正式validate记录已在末节核读，宿主版本和真实执行仍待。不能用这17项SHA先行放行。


## 本次金额与次数授权更新

统筹通过本轮委派明确转达用户新答复：“合计20 Token，每段最多10 Token”。回答对应6秒+5秒各一次、无自动重试、报价超限即停；这是本次服装实测新许可，不借用旧服装/tz-huaping预算。最多两个新候选且每段最多一个；前段不合格即停，余额不转换成同段重试/第三候选，不得启用bounded_retry@1。

因此本次金额不是UNKNOWN，不重复询问同一金额/次数。仍需如实核专家创建的本次预算项目与本地授权证据关联、真实宿主客户路径及输入审核绑定、prepare报价与当前request hash。只记录非敏感授权状态/额度/单位和绑定核验结果，不读取授权正文/凭据。用户使用Token的授权表达与工具platform_credits的计量须由本次实际合同/回执核对，不能自行换成供应商货币或宣称真实供应商成本已知。两段实际报价各<=10、累计<=20才满足金额范围；若prepare前置校验失败、报价超任一限额即停，交统筹，不静默加额。正确工具/输入/预算校验齐备后专家依本次授权推进，不另加同范围确认。


进一步预核已实际退出0：local-binding-checks所列新plan原SHA与guide manifest SHA匹配当前字节；两pending prepare参数文件SHA匹配，其中prompt全文与对应绑定原UTF8字节解码相等，保留CRLF，两段max_platform_credits=10、delivery_policy均缺省、motion_asset_id均null。这些是待执行参数，不是prepared record，request_sha256仍null。

已实际读validate-plan-command.json及stdout：现有校验器由专家运行，exit2、ok=false、errors仅source_review_incomplete；本审查未重跑它。此前冻结草稿38错误不能沿用为新项目错误数，新项目当前仍诚实阻断；全源正常播放/听音、完整输入及计划审核、远端guide ID/归属、实际宿主仍须补。新授权金额已有明确依据，不再以金额完全未知阻断，但不把本地预算初始化状态当远端报价或实际扣款。


## 静态后段继续条件的最新裁定

统筹已就同范围继续条件作出具体裁定：前段真实合格，实际末端短窗与冻结guide2/原start_state的身份、商品、手位及构图无实质冲突，可在原静态参考、原v1不变条件下进行后段一次，仍仅未接受候选。运行尾帧未绑定不单独构成新增审批/强制上传前置；也不因此被标成已绑定或无缝连续。实质冲突、需改输入或新增上传才停报准确差异。组合片实际边界审核之前不声明内容/交付pass；20总/10单段/每段一次范围不变。

必要guide接线条件另经统筹明确：先核已批准来源/现宿主可复用真实ID；没有可复用ID时仅两原guide各至多上传一次并核实际回执SHA，不上传源整片/其他图或重编码。已读取统筹原消息核验该范围。此为专家宿主执行许可，本审查者仍不调用平台。两pending motion ID为空的事实与许可存在可以同时成立，不能以授权已给代替上传已发生。统筹另已独立运行原生validator exit2，唯一source_review_incomplete；本轮审查仍仅核已有记录未重跑。


## 阶段1正式冻结交付：最终只读交叉审查

已实际读取专家[待验收]报告及最终workbuddy-instruction.txt全篇，对10项指定非敏感报告/参数/状态文件做严格JSON读取（JSON拒绝重复键）及读前/读后SHA一致检查，实际退出0。最终指令SHA与统筹指定92aa9c0377ef54358f79f4b4d9d5e0bb90c7a1e4eb7e92b184c8f06040eb9e43一致。两pending参数在预核后经专家更新，以本节冻结SHA为准，不沿用中间快照SHA。

本轮独立复核17项素材/文本副本字节及SHA、事件链与冻结v1一致、两段6/5秒和原窗口不变；两prompt原文保留CRLF、全文与参数相等、引用参考四字段和顺序吻合、max_platform_credits=10、delivery_policy缺省、motion_asset_id=null。plan与guide manifest实际SHA匹配专家绑定报告；13项绑定检查记录均true，但本轮未重复其完整媒体解码/逐图观察，不能把记录核读写为独立重做13项全部媒体操作。

非敏感budget-status summary实际为unit=Token、max credits20/images0、video attempts max2/used0/remaining2、committed/reserved均0、remaining20，与已核用户本次20总/10单段及两次范围一致；各段10由真实待执行参数控制。没有读取budget/authorization.json、evidence/human-budget-authorization.json或任何授权正文，未复制授权内容，也未将本地36文件快照的所有条目逐文件打开核验；不能称已独立审计全36文件/所有授权绑定。预算summary不是报价/扣款，具体prepare仍会核当前预算绑定。项目/证据.gitignore状态由统筹核验，本轮未额外审计。

正式validate_plan的专家命令记录为原生exit2，stdout实际ok=false且仅source_review_incomplete；统筹另已独立复跑同一原生结果。本轮只读复核既有证据未重跑validator或新增回归；新源审核pending、正常播放与听音未做、plan reviews仍待完整输入审阅。它是当前实测前真实关卡，不是文本交付失败，也不能造pass放行；旧草稿38项错误不移植为新项目结果。

### 最终指令内容审核结论

- 正确区分Codex历史工具不可替代正式客户宿主、当前宿主/认证/QA版本仍待核，不将历史宿主连接成功当本次实证。
- 要求源/guide真实正常播放与听音及当前完整输入/plan review，不能先生成才能审输入；真实记录与最终上下文绑定后再校验。完整解码、静态图仅其原有范围。
- guide许可只覆盖先查可复用真实同账户ID，无ID才两原guide各至多上传一次；准确路径、bytes与SHA对应副本，不用alias或tz资产替代，不扩参考图/源整片。
- 使用当前20/10/两次授权，不再询问相同金额/次数；prepare前有效预算及输入绑定齐备，quote超单段10/总20或计费变化即停。没有bounded_retry，失败/unknown只核原ID，不重新submit或换候选。
- 明确核完整请求body.prompt、guide inputs/manifest/plan_context与canonical request hash；两pending参数和36文件快照均非request hash，当前尚无真实quote或request_sha256。
- seg1真实技术/内容/胸前近景末态合格、末端短窗与冻结guide2/静态起态身份商品手位构图无实质冲突时，已允许原静态参考生成后段一次，不强制尾帧上传或重复审批。明确记录运行时尾帧未绑定/连续性未保证；有实质冲突或需改输入/新增上传才停报，不改v1。
- 宿主QA v2未证实安装，先验证隔离候选/禁自动晋升路径，不能隔离即停submit前交统筹；各段及组合片真实六层另审，用户未接受不晋升。未实施或宣称通用规则/宿主已优化。

未发现需退回专家修改的实质参数、顺序、范围或审核流程冲突。阶段1本地准备与完整宿主交接满足本卡限定交付标准，交统筹验收；这不是正式输入校验通过、真实prepare、实测生成或内容交付通过。当前新平台调用/上传/prepare/submit/生成/预留均0为专家交付状态，本审查者没有执行这些操作；新输出不存在，六层实际结果仍UNKNOWN。接下来由正确宿主按指令完成真实前置及授权内顺序实测，后续以实际回执再审，不由本报告预先放行内容或泛化。

### 本轮独立核到的冻结摘要

以下路径均相对workbuddy-expert/reports/source-visible-realtest-20261103/；均为本地文件SHA，不是平台request_sha256。

| 文件 | 实际SHA256 |
|---|---|
| workbuddy-instruction.txt | 92aa9c0377ef54358f79f4b4d9d5e0bb90c7a1e4eb7e92b184c8f06040eb9e43 |
| local-init-result.json | 5c73011b1b415d65e5b62d510b29e61427118fdc25b2166ac6a06308fe27ad46 |
| materialized-inputs.json | 7522a96a899dccf6494aa60e2e7a868f03687a2e60c381d700404d0d46759275 |
| local-binding-checks.json | 792a0b756ff63e364011dce79534e870a603e0b0c1cefbce906160313d634b28 |
| local-package-status.json | 84af1dd122e1380d62208adb640adbd6b2996258ebef0a616aae75fe9bbe7737 |
| validate-plan-command.json | 96d26be4cd87ed16141f3261706e0e9599f206f2538104bf8027f84711f14109 |
| validate-plan.stdout.json | 912fffa44febe00060401c7a35921e7aa9dde12eae8d17f7b91a1badfd0b3e15 |
| seg-1-prepare-arguments.pending.json | fa54483a2a2bf795c0484c3163690276b43cbbe9e0abbd7f2086c8cda80464fd |
| seg-2-prepare-arguments.pending.json | a7844fc89635aba88fffca8e85f071674b374156c3f711d034e80735d4657a2e |
| budget-status.json | 8f998578e4d3d9ac5590379cdd290f62a93d92611d7af98b5c5069b06e7d6626 |


新项目edit/production-plan.json实际SHA=2eaa4d97f54bedaef01b787d590b42cd43cc3853b3093ac387a475dfdf08b92d；edit/guide-manifest.json实际SHA=43c778659e211db533d62a3dd27a930d82bd3514ff7b05742bf6e7b1c3ae9633。冻结v1 manifest仍4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243。

本轮唯一写本报告；未动实现/schema/测试/manifest/专家项目/根治理/HANDOFF，未安装宿主、调用平台、生成、付费、commit/push/部署，未读取凭据/env/私密memory/授权正文/Hypit受限源码。通用候选规则仅留证据与后续验证要求，未提前实现。最终报告格式/必需段落及无行尾空白检查另已实际退出0，不以该检查代媒体或宿主验收。

最终阶段交付回报：已实际成功发送统筹thread 01a18812-e080-7762-af86-076dbd40a3ff，返回目标threadId且isError=false；仅供登记，无需回信。


## 18:01宿主回执：真人输入审核的现有契约复核

本轮新增派工来源为统筹“18:01宿主输入审核阻断只读复核”。仍由Skill thread 01a18f42-adff-7a71-b42e-d8a29a47ef60，仅追加本报告；已核当前分支codex/next-phase-20261103及角色入口/STATUS，原文件范围不变。以下更新替代此前“当前宿主/认证未核”的旧快照，不回写专家项目或业务代码。

已实际读取host-execution-receipt-20261103T1801.md：本次宿主报告MCP vrd-lampstage-customer 0.1.2-dev、包0.12.2-vrd-dev.1；18:01 authenticated=true且客户14工具可见。它是本次宿主回执，不是本审查者亲自调用认证工具；不再将Codex缺工具当宿主本次阻断。回执报告upload/prepare/submit/生成/预留均0，校验仍exit2/source_review_incomplete，无实际正常速度播放及听音能力；plan_reviews仍无pass。回执“输入审核全部通过”小标题只能按表中SHA/结构/静态范围理解，不能覆盖其明确pending的播放/听音或完整计划审核。

### 原生支持真人，不需要改代码或门槛

已实际核读第一方客户代码：

- review_contract.py:105–115：visual范围允许reviewer.kind为human或agent；user_acceptance只允许human。reviewer.id和method必须为非空字符串（长度分别<=256、<=2048）。真人执行本次输入审阅属于原生路径，不要求由agent亲自拥有播放器。
- source_bindings.py:215–231：source_review要求status=complete、合法reviewer、含时区reviewed_at、visual_method=normal_playback、有效evidence；observed_ranges_s从0无缝覆盖source_duration_s，每段为有限递增区间。存在音轨时audio_result必须heard，不能用no_audio_track规避。
- review_contract.py:19、43–58、79–95：支持observation/playback_log/audio_review等证据kind；文件须项目内实际存在、非空，SHA匹配实际字节。路径/SHA与身份字段证明绑定、不能证明用户事实上观看或听过。
- source_bindings.py:343–361及440–480：正式prepare还要求本次segment的最新vrd-plan-review@1/pass与当前上下文、project/revision、真实reviewer/时间/证据匹配；validate_plan对源审核报错清零不等于计划审核记录已齐。

结论：采用真实用户正常播放/听音反馈即可沿现有合同解除本次source_review_incomplete，无需改schema/实现/六层QA，不采用回执所提“降低为全帧+ASR”的替代分支。这里“可以解除”是条件结论，当前用户反馈尚未取得，本轮没有把human或complete写入任何项目。

### 用户三段反馈应怎样落证

统筹将直接呈现白名单源片及两guide；仅显示链接/打开播放器不能视为已观看。待用户真实反馈后，由专家在新项目证据目录保存非空观察记录（可为JSON或文本），最少记录：

1. 对应本次项目/修订、源片/guide逐项文件路径和实际SHA，明确三段分别确认，而非泛指“看过视频”。source_duration_s为10.750884；两个guide的完整观看范围用各自实际探针/容器时长，不用请求6/5秒或视频流4.967秒机械替代。源片与guide本地时间分开，不把guide2直接加6。
2. 用户实际确认是否各段从头到尾按正常速度播放、声音已开启且实际听到，以及卡顿/静音/缺段/无法播放、音画/动作等所见问题。只有用户已确认的范围可以记完成；只看两guide不能补成源片已看，只说“看完”不能自动补听音。
3. 保留真实反馈原文、所在对话/消息引用或等效可追溯记录、反馈接收时间。reviewer.kind=human，id使用可追溯但不泄露私人身份的本项目标识，method描述真实播放/反馈方式。专家代为整理可另记recordedBy，不能把整理者agent说成亲自听音的人。reviewed_at据真实审阅/确认时间记录并含时区，不猜测用户点击或播放起止时刻；接收时间与观看时刻已知程度分开说明。
4. 保存三段逐项播放/听音结论及异常；真实观察记录落盘后计算其SHA，使用现有evidence列表中的file/sha256/kind引用，不填未来文件、空证据或假摘要。源审核的source_review可引用覆盖三段的同一真实观察文件，也可分别引用；guide播放结果另留逐文件记录，不能误写为三个source_review区间或新输出QA。
5. 用户反馈确证源片全长正常播放且实际听音后，专家才在本次plan更新source_review：status=complete、visual_method=normal_playback、audio_result=heard、真实reviewer/reviewed_at/evidence、源时轴observed_ranges_s覆盖[0,10.750884]。该完整区间是从真实“全片观看”声明及实际片长取得，不由抽帧/ASR补齐未看部分。若真实反馈有限或有无法播放项，保持相应pending并报告具体缺项。

原source/两guide的SHA在本报告及宿主指令已有明确值；反馈中不必要求用户手输SHA或技术字段，专家应将用户确认绑定到实际呈现的文件。用户只需反馈真实体验，不重复预算/次数授权；本次20总/单段10/各一次不变。当前不提前填写实际用户反馈、reviewer完成记录或reviewed_at。

### ASR/抽帧无法证明什么；最小后续plan_review

ASR最多提供被识别的语音文本，不能证明真人实际听过、无噪声/爆音/音乐异常、音画同步或完整正常播放；无识别文字也不能证明无音轨。抽帧/拼页可支持局部静态内容，不能证明正常速度下节奏、动作连续性、所有中间帧、完整观看或听音。probe/完整解码验证技术范围，不证明真实播放体验；链接存在或播放页已打开也不证明用户观看。这些可补充证据，不替代本次正常播放/听音前置。

收到真实反馈并补齐本次source_review之后，专家先重跑现有validate_plan，记录真实命令/原生退出码/错误；不得假定一定ok。随后（各段prepare之前）由实际审阅当前计划的人或agent，检查该段最终plan、完整CRLF prompt、guide、参考职责/身份商品约束、事件/切镜/末态及段间条件，作出实际输入适用性结论。用户仅看视频的反馈不自动等于审过plan/prompt，也不能把用户写成未执行过的计划审阅者。

每段最小记录为records/plan_reviews.jsonl中的vrd-plan-review@1：唯一event_id、当前project_id/revision_id、segment_id、真实result、reviewer(kind/id/method)、含时区reviewed_at、实际evidence及最终validate_plan.plan_context_sha256(plan,segment_id)。reviewer可human或agent，谁实际审谁署名；只在真实审阅通过时记pass。更新source_review会改变计划上下文，应在最终上下文重算/新审，不复用旧摘要；后续修改输入导致过期亦须重核。最新同目标incomplete不能被更早pass覆盖。

此路径解除的是输入审核及其绑定，不是输出六层、用户成片接受、素材权利已获证或商业发行完成。guide远端ID/归属、正式prepare报价与请求绑定仍按原指令实际补；源审核ok不自动触发上传/submit。后续仍先seg1一次真实核验，再依已裁定的静态条件继续seg2一次；新输出QA保持UNKNOWN，未放宽晋升。

### 本轮只读依据与检查

本轮没有播放或听音、ASR、抽帧、运行平台/validator、创建审核记录或读授权正文；只读回执与上述相关代码，并在唯一报告追加合同结论。无新增测试/全套审计；本地报告段落/禁假完成边界/无行尾空白检查实际退出0。下列为本轮实际读取文件摘要，非媒体执行回执：

| 文件 | 实际SHA256 |
|---|---|
| workbuddy-expert/reports/source-visible-realtest-20261103/host-execution-receipt-20261103T1801.md | 024f8fe5fb267dda1e3a52cd591307e1d5dd87f6535bed6f5d537c31d8a98bc7 |
| workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/review_contract.py | 18eb4fb78b45b383cab03b38aa6b629678f6238a33cf4f8da9c4970bbb236ac3 |
| workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_bindings.py | 43875426995e391bc25aaf3a760bddc636c85fdc249e436017704f90a9d4ccba |
| workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/validate_plan.py | 645fe93f2475abe97a4b08451a5819a6a1bb9a8dd0f54c8e2ea61ded004b13e0 |

本轮新增审查回报：已实际成功发送统筹thread 01a18812-e080-7762-af86-076dbd40a3ff，返回目标threadId且isError=false；仅供登记，无需回信。
