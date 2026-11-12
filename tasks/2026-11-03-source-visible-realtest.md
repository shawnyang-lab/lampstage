# [执行中] 源可见复刻一次实测与通用能力沉淀 Implementation Plan

> **最新有效范围（2026-11-03用户更正）**：用户明确“我现在没办法确认是否有声音，而且我觉得声音不重要，重要的是动作完整复刻”。本次动作复刻实测不以输入听音或输出音频已审为继续条件；音频保留未知/本次不要求，不伪写heard、no_audio_track或通过。完整复刻参考片可见的动作、顺序和剪辑，人物/商品及真实视觉证据要求仍有效。总20 Token、单段10、6＋5秒各至多一次、无自动重试不变。下文既有听音前置/等待听音的段落保留历史，但与本条冲突时以本条为准；客户端本地作用域接续已由新专家实现并由新Skill独立验证；最终冻结、计划审查证据和实际宿主接续仍待核，不能把本地通过当新视频生成成功。

> 执行沿用既有三个负责对话及本仓库工单流程，不由临时子代理替代所有者。先完成本次实测，再根据真实结果实施通用能力；不因计划存在宣称已执行。

**Goal:** 用已核方案完成一次受控实测，再把有证据支持的方法沉淀为专家处理同类视频会自动使用的能力。

**Architecture:** 原专家负责本次真实项目、素材与宿主执行证据，原Skill负责人独立检查输入及输出验收，并记录待沉淀规则。统筹拆分、裁定范围、核验和维护全局；网站及生产本轮不修改。

**Tech Stack:** 现有WorkBuddy专家、第一方Python客户端/校验器、自有Skill证据契约、Lampstage参考视频链路。

## 用户新指令与边界

用户本轮原话：“先按你的优化跑一次实测 然后再完整沉淀成专家以后处理同类视频时会自动使用的通用能力？”将工作从文本准备推进到一次实测及结果驱动的沉淀。此前输入卡的全面禁止平台调用不覆盖本卡明确放行的准备工作；它仍准确记录上一阶段未调用、未获当时生成授权的事实。

本次采用原6秒＋5秒两段、原guide与目标人物/商品/场景；一次整套验证按每段至多一个新候选、顺序执行安排，不自动重试或扩展候选。前段发生失败、unknown、动作明显遗漏/乱序或末端不合要求时先停，不继续消耗后段来凑整片。已有用户实测意图不反复求同一许可，但不能据此虚构无限金额许可、预算授权文件或输入/输出审核记录。

**本次预算已由用户明确选择：合计20 Token，每段最多10 Token。** 来源为本统筹对话异步问题“这次服装实测（6秒＋5秒，各一次、不自动重试）的预算上限设多少Token……报价超限即停”，用户答“合计20 Token，每段最多10 Token”。覆盖正确客户路径上两段各至多一次的本次实测；需以真实本次项目/请求记录和支持的预算入口绑定，报价超单段10或累计20即停，不再重复索要同一金额/次数许可。这是本次新授权，不借其他项目；预算上限不代表实际费用。

统筹对必要素材接线的裁定：先核真实可复用的本账户guide asset ID；若确无可用ID，仅允许M09/M10原guide各上传一次并核回执SHA（不是重新生成素材）。M09为4616459字节、SHA `5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c`；M10为4840377字节、SHA `e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4`，准确路径见冻结source-materials。上传结果不明不重传，其他素材不批量上传；此为用户本次实测范围内的必要准备裁定，不继承tz-huaping ID/许可、不扩大生成次数。

先取得本次正式输入及实际宿主路径。只读核实现有客户prepare会在preview/报价之前检查显式预算（customer_calls.py:242–249、customer_cost_report.py:57–62、call_core.py:337–347/380–399）；用户随后已明确本次20/10上限，可按支持入口实际绑定后prepare取得准确用量/报价，不再以金额未知阻断。不继承tz-huaping每段5/总10或旧服装预算。prepare不等于生成，也不等于全程只读；不允许由本地manifest冒充request_sha256。缺少真实工具时交完整可复制宿主指令，不把Codex工具缺失当WorkBuddy故障。

## 角色、现场与文件归属

- 统筹thread `01a18812-e080-7762-af86-076dbd40a3ff`：本卡、DECISIONS、STATUS、根HANDOFF和统筹临时证据；不代写业务代码/专家项目。
- 工作区 `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next`，分支`codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`；既有脏现场保留。
- 当前专家thread `01a1a1c5-2de9-7df1-b98a-e522a262132c`（接替原 `01a197b0-feb2-7241-9f5c-df8669ba630e`）：唯一写`workbuddy-expert/reports/2026-11-03-source-visible-realtest.md`、`workbuddy-expert/reports/source-visible-realtest-20261103/`、独立新项目`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/`及本人临时证据。只能从21项已核非敏感来源白名单复制必要素材，不扫描/复制旧项目私密记忆、授权和账本；不改旧项目或冻结v1。
- 当前Skillthread `01a1a1cc-7f96-75f2-a486-0498b38b5300`（接替原 `01a18f42-adff-7a71-b42e-d8a29a47ef60`）：唯一写`video-production-director/docs/2026-11-03-source-visible-realtest-review.md`。审查本次实测路径/审核条件、记录通用候选规则；本阶段不改源码/schema/测试/manifest，不提前宣布规则验证成功。

## 阶段1：实测前可独立完成的准备

- [x] 专家核冻结v1的15文件SHA、21来源，确认两prompt/guide/6＋5秒和视觉约束。manifest原字节SHA为`4c400563200a7365347884ab4bdda50b125f67a2cf8436df574f5dd1c41e3243`，不得静默更改。
- [ ] 专家使用现有支持的创建/修订工具或客户端，在独立项目真实建立身份及素材来历；按工具产生的真实字段记录，不手造平台ID/accepted父版本。可做本地复制、probe、结构校验与非生成prepare准备；旧asset ID先核复用，两guide确无可用ID时按上面M09/M10裁定各传一次，其他上传列确切范围交统筹，不批量上传。
- [ ] 对本次计划/参考/源片执行实际能完成的审核并保存证据。静态检查、完整正常播放、听音分别记；不能将抽帧写成已完整播放，不能将旧用户对输出的审核当新输入审阅。
- [ ] 在独立新项目运行现有`validate_plan.py`并记录实际命令/退出码/缺项。不为校验变绿伪造pass或审核人。定位真实运行宿主、工具与现有QA版本；开发区76测试不代表宿主已更新。
- [x] 生成完整宿主操作指令，包含实际目录、冻结输入、顺序、每段一次、输入审核、prepare回执、unknown不重投、停止和回报方式。可用真实工具且其前置满足时做本次非生成prepare，精确记录request_sha256/预计用量/报价；工具不可用如实交接，不凭空生成回执。
- [ ] 核对实际prepare/submit消费的是新两prompt及原两guide，记录本地输入SHA与工具实际冻结请求的对应关系；不能只证明新文本存在，实际仍加载旧r2。工具若截断提示词、忽略切镜或不支持当前多参考，列具体差异先停，不暗改冻结输入。
- [x] 冻结prompt保留原始CRLF；按原字节UTF8解码取得实际prompt，避免默认文本读取归一换行导致全文不匹配。原字节UTF16长度3690/3645，均小于12000；不为此改冻结v1或截断。每段单次尝试省略delivery_policy，不启用bounded_retry@1。
- [x] Skill独立核“本次提示词修正实测”与“已安装通用专家优化”区别；说明未安装QA v2时如何用实际人工证据守住六层/晋升，若确需安装列最小范围交统筹，不擅装包或改宿主。

## 阶段2：一次受控实测与验收

- [ ] 统筹核阶段1真实交付及本次20/10额度绑定、每段一次和宿主操作；只处理仍缺的具体执行条件，不重复询问已明确的实测目标、金额与次数。
- [ ] 专家按冻结请求执行seg-1一次并保存双ID/结果、实际文件SHA/技术检查和逐事件观察；unknown仅查原ID，不重新提交。对前段E01–E06、7切镜中的对应部分和近景末端先核，不因completed就继续。
- [ ] 前段合格且后段衔接输入真实可用时，再执行seg-2一次。需要实际尾帧衔接则取得真实绑定，不能从`start_from_segment=null`推断已有运行连续性。先段不合格即停并报告，不自动重试。
- [ ] 统筹已预先裁定：前段技术/内容/近景末态真实合格，且其末端短窗与冻结guide2/原start_state的人物、商品、手位、构图实际未见实质冲突时，可在原输入不变下独立生成seg-2一次，记录“运行尾帧未绑定、连续性未保证”；不将新增尾帧上传强设为产生未接受候选的前置。组合片边界仍须实际审阅。若实际对照冲突或确需改输入/新增上传则停报具体差异，不扩大范围。
- [ ] 对组合候选重新按其独立时轴/版本/SHA审核10父事件、切镜、跨段状态、人物/商品、声音、完整播放；两段QA不能直接拼成成片pass。用户实际审片后再记录接受/拒收。

## 阶段3：结果驱动的通用沉淀

- [ ] 把实测发现分为源分析/事件与切镜建模、计划-prompt一致性、分段衔接、输入审核、真实输出逐事件核对；每条记录来自何项证据、何处失效或改善。
- [ ] 记录本次已实际暴露的宿主音视频观察能力缺口：任务开始时就核能否真实完整播放/听音或接入明确真人审阅，不再到生成前才发现；本次人工补审不代表专家具备自主音视频审核能力。可用工具、方法及真实效果另验，不以ASR/抽帧冒充听音/播放。
- [ ] 原Skill与专家分别提出自己目录的最小实现、测试及宿主更新范围，由统筹检查后派发；不把儿童、连体衣、具体7切点写成通用硬编码。失败案例也保留为回归输入。
- [ ] 用另一条含剪辑/动作的参考片作独立泛化验证；仅本次成功不能宣称所有同类视频可用。涉及新增付费另界定次数/预算，不自动启动。

## 验收与禁止

阶段分别记录文本准备、正式输入校验、真实prepare、实际生成、内容审核与通用软件/宿主状态。新ID/报价/审核缺失写UNKNOWN；不以旧拒收候选2当accepted父版本，不改变旧completed或旧账本。原项目、媒体、私密配置、既有未提交工作和冻结v1完整保留；不commit/push、部署网站、改数据库或安装新宿主包，不读凭据/env/私密memory/真实旧授权正文、不触碰Hypit受限源码。

## 执行记录

本卡已通过send_message_to_thread分别实际派发原专家和原Skill对话，两个结果均isError=false；实际接单及交付另按回传登记。当前没有本卡的新prepare/生成/报价回执，不能把准备工单当实测已发生。

两位原所有者已分别主动回传实际接单。Skill实测审核准备已落盘，专家开始本地新项目/宿主交接准备；均未声称真实测试已经发生。统筹另派只读核查子代理，实际spawn为gpt-6-sol/medium/fork_turns=none，核出预算先于报价的真实门禁、无客户create_project工具、本地初始化ID语义、新prompt/guide绑定及省略delivery_policy才符合单次尝试；无写入/平台调用。具体依据已实际送原两位所有者，非增加新审批规则。

### 本地阶段交付与统筹验收

[专家阶段1报告](../workbuddy-expert/reports/2026-11-03-source-visible-realtest.md)及[Skill最终独立审查](../video-production-director/docs/2026-11-03-source-visible-realtest-review.md)均已实际主动送达。原专家真实初始化独立本地项目`project-6e5ad373465f46a9bd987c71d8f9d060` / `revision-02b33c16f36e47b8923f04b41d465315`，parent=null；这些不是远端项目创建回执。17项素材/文本副本已物化，13项本地绑定检查通过；本次支持入口预算summary为总20 Token、图片0、video_attempts2、committed/reserved/used均0，每段参数cap10、delivery_policy缺省。

唯一完整宿主指令为[workbuddy-instruction.txt](../workbuddy-expert/reports/source-visible-realtest-20261103/workbuddy-instruction.txt)，最终SHA256 `92aa9c0377ef54358f79f4b4d9d5e0bb90c7a1e4eb7e92b184c8f06040eb9e43`。原Skill实读最终指令/参数/summary并核严格JSON、读前后摘要稳定，未发现实质范围/参数/审核流程冲突。统筹独立复核17副本bytes/SHA、13检查、两段prompt原文/CRLF/单段cap及无重试字段、Token预算summary与上述指令SHA，退出0；未读真实授权正文。Git实际确认新项目及预算证据由.gitignore第69行覆盖，未进入候选提交。

统筹另实际运行本次现有validate_plan.py，原生退出2，唯一`source_review_incomplete`；源片正常播放/听音及当前完整输入plan_review须在真实宿主完成，不能改为通过。两guide真实远端ID、当前认证归属、实际宿主版本仍待。当前客户14工具不在本Codex会话暴露，历史create/prepare链不替代；按既有分工将上述唯一指令交用户转到WorkBuddy原专家对话接续。

结论：**本地准备和宿主交接已验收；真实实测尚未执行。** 本卡本轮平台调用/upload/prepare/submit/生成/预留均0，quote/request_sha256尚无，六层真实输出UNKNOWN。总体任务继续执行中，等待正确宿主实际补齐输入审核并在20/10、每段一次范围内执行；无需再次申请同一预算、次数或已裁定的必要guide接线。通用规则只列候选和取证要求，真实结果取得后才实施代码/宿主改动并另做换片验证。

原项目、21来源、14冻结payload及既有报告保持；未commit/push/安装宿主/部署或改生产，Hypit受限源码触碰：否。

### 用户取消本次听音前置：当前实施范围

真实来源：统筹thread `01a18812-e080-7762-af86-076dbd40a3ff`，用户turn `01a1a0e9-731b-7c10-a66c-b4e9a82af6e4` / message `01a1a0e9-756c-7683-a039-c11cb1e19210`。该消息调整本次音频目标，未确认三份媒体已完成正常速度全长视觉审阅；不能代填视觉human pass。旧正常播放/声音确认问题由本次澄清取代，后续不再要求用户确认听到声音。

统筹已只读核出`source_bindings.source_review_valid`对有音轨无条件要求heard，当前无参考复刻的显式音频非必需路径；因此是客户端与最新任务目标不一致，不能将真实“未确认声音”改写成heard绕过。原专家负责其目录内最小、默认保守、有真实人类决定及项目/修订/媒体绑定的局部支持、相关回归和新接续指令；原Skill只在其报告独立审查实际差异与动作阶段/最终六层的区分，不写专家文件。两份派工均实际送达原thread，isError=false；接单/交付另据实记。

本轮统筹仍只写本卡、根DECISIONS/HANDOFF及docs/STATUS，不改业务源码/测试/专家项目。独立只读子代理实际spawn `gpt-6-sol / medium / fork_turns=none`，核白名单旧报告是否已有同SHA源片/guide的真实全长视觉证据可复用，不读预算/授权/私密memory；不以旧complete标签代替实际证据。现有未提交工作、原冻结输入与原宿主指令保留。音频范围调整不等于视觉或动作已通过、不等于新视频已生成，不授权整包安装或网站生产改动。

### 18:01 宿主回执与输入审核解阻

本轮角色仍为统筹 `01a18812-e080-7762-af86-076dbd40a3ff`；工作区 `lamp-saas-mvp-next`，分支 `codex/next-phase-20261103`，HEAD不变。统筹仅写本卡及根STATUS/HANDOFF/DECISIONS，跨区只读核验；专家续行说明及Skill审查仍归原两个负责对话。

用户实际转交[18:01宿主执行回执](../workbuddy-expert/reports/source-visible-realtest-20261103/host-execution-receipt-20261103T1801.md)。回执报告本次认证通过、客户14工具可用，客户MCP `vrd-lampstage-customer 0.1.2-dev` / 包 `0.12.2-vrd-dev.1`；上传、prepare、submit、生成、预留均0，无quote、request_sha256及新候选。账面remaining20/attempts2来自宿主报告，未独立重审账本；本轮认证只读调用已发生，不能再将整个宿主执行写成所有平台调用均0。

当前第一阻断是宿主没有正常速度完整播放/听音能力，source_review仍pending。统筹独立重跑现有validator，显式捕获原生exit **2**，唯一错误仍为`source_review_incomplete`；另读`source_bindings.source_review_valid`及`review_contract.reviewer_valid`，确认现有契约原生支持真人reviewer、全长观看区间及heard证据，无需修改schema/代码或把ASR/抽帧改称真实播放。

统筹另核三份白名单媒体：source为1877980 bytes/SHA `031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f`；两guide大小/SHA与本卡原记录完全一致，检查exit0。已将源片和两guide直接呈现用户，发出实际观看/听音结果问题；未收到明确反馈前不补human pass。此前对旧输出的审核不能代替这三份输入的实际审阅。

另实际ffprobe确认三者均有音轨，源整文件10.750884秒、guide-1为6秒、guide-2整文件5秒（视频流4.966667秒、音轨5秒）。对guide-2的观看/听音记录须覆盖整文件到结束，不能按视频流时长截掉音频末端。三项probe命令均exit0；probe本身不证明真人已看/听。

已实际派发原专家准备新续行说明与证据字段、原Skill独立复核真人审核路径，两次send_message_to_thread均isError=false；接单与交付另记。冻结`workbuddy-instruction.txt`不覆盖，20/10预算、每段一次及无自动重试不变。真人反馈只解除其确实覆盖的输入观看/听音缺项；当前计划review、guide接线、prepare/报价及后续输出审核仍须按原指令实际完成，不直接跳到submit。

原Skill已主动交付，统筹实读[独立审查新增章节](../video-production-director/docs/2026-11-03-source-visible-realtest-review.md)，与统筹所核代码一致：human输入观察为原生路径；用户反馈须逐媒体涵盖正常完整播放及实际听到声音，代理仅代录。source_review只用源时轴，guide另记；用户观看视频不等于审阅计划。源审核更新后，应由实际计划审阅者重新核最终上下文并为每段记plan_review，不能借用户名义或旧摘要。当前仍未收到真实观看反馈。

原专家随后主动交付[最小续行说明](../workbuddy-expert/reports/source-visible-realtest-20261103/workbuddy-resume-human-input-review-20261103.txt)，SHA `89b30ad52da81885872294f79f0d86bfce38ff1e13c3fce8caf4927de7783a5a`，及待填格式`human-input-review.pending.json`，SHA `aecf38dddf7c9b7c55ee88b2d7d33fed27554fc5f019dfdc0360b62c6c2ff168`。统筹已实读续行全文、pending格式及16项本地核对记录；明确真实用户反馈/观察/听音/时间均未填，格式不是审核证据或自动应用载荷。两位本阶段准备交付已收；当前独立可做的解阻准备完成，等待真实观看/听音反馈，不能把16项格式核对通过写成正式输入或真实实测通过。

本轮简单媒体核查尝试委派子代理，实际spawn为`gpt-6-luna / low / fork_turns=none`，运行被模型访问403拒绝，未产生审核结果或文件；统筹直接完成上述三文件只读核查，未盲重试或据子代理自述认定通过。

### 接替所有者的新输入路径独立验证（2026-11-03）

新Skill主动交[独立契约及实测报告](../video-production-director/docs/2026-11-03-audio-visual-contract-review.md)。统筹已实读报告及原生证据：专项16/16、未替换生产常量的真实绑定正负14/14、validator ok=true/errors=[]/generation_authorized=false。三媒体绑定与真人消息一致，audio仍unknown，默认项目及原六层不放宽。既有76测试为QA回归，不代替新路径专项或真实动作验收。

Skill快照时无plan_reviews；随后统筹只读发现两条seg-1/seg-2新记录均绑定当前b50b436b…上下文，各含1证据，已将实际文件变化派给新Skill继续核查。文件存在及result=pass不等于审阅证据已验收；最终冻结版本、完整相关回归、宿主新路径及客户prepare仍待。统筹只写本卡/STATUS/根HANDOFF，不改专家实现或计划。当前无新输出，不重复要求用户听音或确认预算。
