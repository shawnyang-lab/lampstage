# 恢复候选动作规划与验收复盘

状态：待验收；日期：2026-11-03。

来源：统筹派工；所有者：视频生产 Skill｜主研发，thread `01a18f42-adff-7a71-b42e-d8a29a47ef60`。工作区 `lamp-saas-mvp-next`，分支 `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。

范围仅本报告及必要本目录临时审计证据；只读 Skill 动作契约和任务卡白名单旧项目元数据。不改实现、测试、manifest、旧项目、预算、正式接受状态或根治理文件；不联网、prepare、上传、生成、重投或付费。

事实依据：根任务卡 `tasks/2026-11-03-restored-video-human-review.md`。三条为旧 kids-clothing-trad-20261101/seg-1 不同尝试；用户确认商品、竖屏、约六秒、声音通过，无明显伪影，人物不确定，动作顺序及完整穿衣动作不通过。r2 相对较好仍拒收，当前无可交付候选。技术 completed 保留，与 tz-huaping 新项目分开。实际输出动作观察由专家所有者负责，本报告不代写其观察。

接单回报：已通过 `send_message_to_thread` 成功发送统筹，返回目标 threadId、无错误。不用已有 46 项离线通过替代本次动作实证。

## 结论与证据层次

有证据的缺口是：旧计划/prompt 缺少可观察的完整穿入状态链，guide 元数据仅覆盖源片前 0–6 秒，动作验收表为空；当前 Skill 动作/QA 实现也没有把文档要求完整落为强制校验，并存在 metadata 被当作语义通过的路径。但本轮没有读取各次远端原请求，也未观察输出视频，不能认定这些实现曾参与三次尝试，不能据此把生成失败根因全部归给 prompt、guide 或模型。

用户的拒收事实优先：r2 相对较好仍拒收，无可交付候选；技术恢复 completed 与动作验收失败分别保留。三条均为 seg-1 不同尝试，不是连续三镜头；本报告不能为 seg-2 或整片补造输出结果。 A3b 扣三组盘扣和 A4 成衣定格属于 seg-2，不能将它们未出现在 seg-1 视为本段必然遗漏；这也不推翻用户对 seg-1 动作顺序的拒收。

## 读取的白名单证据

旧项目根：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp/workbuddy-expert/projects/kids-clothing-trad-20261101/`。仅实际读取以下计划、prompt、观察及明确引用的 guide 记录，未读取预算授权或其他私人材料正文：

- `edit/production-plan.json`，SHA256 `32a3a2e4cc6a9f61e4a33a65c3c0e27c86556c77c7ec1fc4ed0ecfe707c7f2fb`
- `edit/segment-plan.json`
- `edit/action-matrix.json`，SHA256 `ee98fc690c0212bfe4c01eba93fe48d18681babd8b8b8552624644cfd6c4c600`
- `edit/guide-manifest.json`，SHA256 `5b5e51be24179f6235820c0531d58932688ce81e8448d64396b1bfb0f407f380`
- `edit/guide-records/revision-36eae35114dc4ec09135de33fb994398/seg-1.json`，SHA256 `9561c64bb900121488f5e381d68a396a8c656a180a4cce1d8547c352045ffe2b`，与 guide manifest 引用一致
- `prompts/seg-1.txt`，SHA256 `a794f110fef88f6a4a1239da6eccb982bfc91edde048e705fe4ce75afa08cbe1`
- `prompts/seg-1-r2.txt`，SHA256 `0edc0733051d478daca035cd77e8bab15429e3808cac156d47ae5f9a85381838`，与当前 production-plan 的 seg-1 prompt 引用一致
- `evidence/source-observation.md`、`evidence/source-playback-20261101.md`

当前目录中不存在 `prompts/seg-1-r3.txt`；不能据文件名猜测 r3 实际使用哪个 prompt。当前 plan 指向 r2 文件只证明当前静态绑定，不证明 r1/r2/r3 的真实提交快照；未扩大读取 requests 或授权文件。

## 旧项目规划、时序与覆盖

| 已读记录 | 有证据的表达 | 缺口或不能推出的结论 |
|---|---|---|
| required_actions | A1 触裤 0–2.5；A2 整理上衣/扶臂/抬头 2.5–5；A3a 推近盘扣 5–6；A3b 扣三组盘扣 6–8.5；A4 成衣定格 8.5–10.750884 | 包含次序与窗口，但无“未穿→肢体穿入→袖口/裤口穿出→拉到位”的显式子事件；不能把整理/扶臂等同完整穿衣 |
| seg-1 | 取源 0–6 秒，请求6秒，引用 A1/A2/A3a；终态为“婴儿上身着装完成” | 终态比已列动作更强；没有证据链说明从前态如何变成已穿好。当前任务仅三条 seg-1，并未交付含 A3b/A4 的整片 |
| seg-2 | 6–10.750884 秒映射到5秒，A3b/A4，`start_from_segment=null` | 与 seg-1 没有显式生成结果依赖；是后续拼接/状态连续性风险，不能断言已发生实际接缝错误 |
| seg-1 初版 prompt | “being dressed”“keep ... hand gestures”，大量身份/商品/背景约束 | 没有完整动作次序、子事件、时间窗口或验收判据 |
| seg-1-r2 prompt | “follow ... motion reference exactly”，随后“hands enter ... straighten the romper and guide ... arms; baby looks up” | 没有明确触裤 A1、推进盘扣 A3a 或穿入/穿出事件；“follow exactly”不能作为事件覆盖证明 |
| guide spec/entry | 源 SHA、窗口0–6、retime=1.0、30fps及音频策略；guide文件有声明SHA | 证明记录的来源/范围，不证明该 guide 视觉上覆盖完整穿衣动作或实际被每次请求采用；本轮未播放/解码 guide |
| action-matrix | `items=[]`、`product_checks={}`；action/其他层 unverified、user_acceptance pending | 当前白名单矩阵没有逐事件验收或通过证据；它本身没有把动作误记为pass，但不能支撑交付 |

源观察记录自述仅抽样 0.3/2/4/6/8/10.3 秒，不计 normal playback；独立播放记录确认用户听到背景音乐，并明确不确立画面质量、商品结构或动作合理性。不能用“source_review=complete”或有播放记录推导穿袖顺序已逐事件观察。这里不是否定既有播放记录，而是限定它实际证明的内容。

## Skill 契约与实现差异

1. **动作计划门禁不检查事件完整性。** `docs/SPEC.md` §2.3 要求前置/动作/后置/可观察证据，QUALITY-MODEL 要求关键动作顺序及完整穿袖中间态。`scripts/planning/pilot_gate.py:validate_plan` 实际检查时长、输入和能力，不检查 required_action_ids、事件覆盖、状态链或 prompt/guide 一致性。`pilot_preflight.py` 同样不是动作语义检查器。旧计划使用 `request_duration_s` 等专家契约字段，当前 Skill gate 使用 `duration/requested_duration`；没有本轮证据说明两者已适配连接，不能把本地 gate 的行为等同旧宿主实际行为。
2. **Timeline 仅约束字段/范围，未验证动作因果。** `scripts/planning/semantic_timeline.py:validate` 检查前后状态非空，但允许零时长动作，不核先后状态依赖、必需事件全集或覆盖。其 `main` 仅解析 JSON 后打印 valid，不调用 Timeline 校验。`schemas/timeline.schema.json` 设置 `additionalProperties=false` 却未声明实现输出的 preconditions/postconditions/evidence，故有动作状态/证据的 builder 输出与 schema 不一致。该静态差异不是这三条输出错误的已证根因。
3. **QA 有只看文件/metadata 就误报通过的路径。** `scripts/review/qa.py:41` 对 visual/action/acceptance 的非空对象调用 `bool(evidence)`；`{'status':'fail'}` 因非空反而被记pass。技术层主要看存在/大小/SHA，探针错误只是 notes；播放层只看非空文件。文档要求的正常速度播放、听音和逐事件证据没有在这里执行。
4. **晋升门禁未严格绑定动作证据与用户接受。** CLI 使用 `scripts/media/delivery.py`，默认 REQUIRED_LAYERS 不含用户接受；仅拦 fail/unknown/pending/缺失，其他非pass字符串可漏过。它可以在缺审阅者/时间/逐动作证据时，根据调用方写的 pass 状态给 accepted。另一路 `scripts/review/delivery.py` 接受外传六层pass列表后不再要求实际 report 各层通过。这些都是静态可达风险，不证明旧三条经过该路径或曾被晋升。
5. **QA 数据投影不统一。** `run_qa` 输出 layers 数组、层名 acceptance；schema 规定 layers 对象、userAcceptance；CLI 晋升读取 layers 对象。不能把 QA 层名/结构转换当作验证，转换契约需要明确保留 fail/unknown 和证据绑定。

## 本轮最小内存验证

只运行一次修正后的 `python -B -c` 诊断（退出0），无文件输出、不调用 promote、不提交任务。首次命令同样打印了四项结果，但后接 rg 使用错误相对路径导致该命令退出1；改正路径后重新执行并用 assert 确认以下四项风险。没有修改测试来使其通过，没有重复全量46项。

| 输入/方法 | 实际结果 |
|---|---|
| mock `inspect_media` 返回存在/1字节/有音轨，但 errors含ffprobe_failed；visual/action/acceptance都传 `{'status':'fail'}` | run_qa 六层均pass，overall=pass |
| `promotion_issues` 对合成clip记录，路径仅指向可读的本目录 SKILL.md，不提供媒体SHA，五层pass，另有 userAcceptance=rejected | 返回 `[]`，未调用晋升或写result |
| 上例 action.status 改为 skipped | 仍返回 `[]`；不是明确pass也未阻断 |
| Timeline先放“已穿好”再放“穿衣”，前后状态非空、穿衣持续0秒 | validate返回 `[]` |

这些输入是审计夹具，不是对真实候选评分。它们证明代码可达路径，并不证明源视频或生成媒体具有相同结果。

## 待证假设

- guide 是否缺少用户期待的完整动作、源片是否本就省略部分穿入过程：需专家用源/guide实际连续观察确认，当前元数据不足。
- 实际模型是否压缩/跳过动作、是否主要受身份/商品参考冲突影响：需每次输入绑定及输出事件观察；不能仅凭prompt长短或r2相对较好归因。
- QA/晋升漏洞是否实际用于这三次旧请求：未证。本轮只读到旧矩阵仍unverified，不能把静态风险写成已发生误接受。

## 最多三项最小改进/验证建议（未实施）

1. **先补动作覆盖与状态链合同。** 范围建议 `scripts/planning/semantic_timeline.py`、`scripts/planning/pilot_gate.py`、`schemas/timeline.schema.json`、SPEC及对应行为测试；与专家约定旧生产计划到Skill的显式映射。每个必需事件绑定源/guide区间、前后态、依赖、prompt表达和可观察判据；缺失、无正时长、终态跳跃、只写整理却声称已穿完应blocked/unknown。验收先用合成缺事件/错顺序/guide窗口漏覆盖案例，再由专家提供真实连续观察，不能从计划自动判实际动作成功。
2. **收紧 QA→晋升证据合同。** 范围建议 `scripts/review/qa.py`、两处 delivery、`schemas/qa.schema.json`及对应测试；统一六层和用户接受命名/结构，只接受明确pass且绑定精确输出SHA、事件ID/区间、审阅者与时间。非空fail对象、缺证据、未知状态、拒收用户、仅文件存在或探针错误均不得晋升；无真实播放证据保持unknown。验收应保留本报告四类负例，并保证用户拒收与技术completed可同时存在。
3. **先完成 r2 的零生成事件对照，再确定是否改输入。** 专家交逐事件源→guide→prompt→输出对照，并确认实际r2输入快照；Skill据此只验证覆盖缺口，不改旧正式记录。只有确认哪一步被遗漏/压缩后，才准备独立修复计划和Pilot判据，交统筹裁决。不得盲重试、裁短、放宽时长或拼出终态冒充完整穿衣；新生成仍另需具体范围/次数/预算授权。

## 交付与限制

本轮仅新增/更新本报告，未改HANDOFF、代码、测试、manifest、安装Skill、旧项目或接受记录。未读取预算授权正文、env、凭据、私密memory或Hypit受限源码；未联网、准备、上传、重投、生成、部署或产生费用。交付回报在保存报告后发送并登记，统筹维护全局状态。

交付回报：已通过 `send_message_to_thread` 成功发送统筹 `01a18812-e080-7762-af86-076dbd40a3ff`，返回目标 threadId、isError=false；仅供登记，无需回信。
