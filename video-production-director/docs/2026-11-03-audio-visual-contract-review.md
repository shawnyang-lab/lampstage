# [待验收] 本次音频非目标与真实视觉输入：独立契约审查

日期：2026-11-03（Asia/Shanghai）。审查者为接替 Skill 所有者 `01a1a1cc-7f96-75f2-a486-0498b38b5300`；统筹验收。工作区、角色、原字节保存与授权核验见[接单回执](2026-11-03-takeover-receipt.md)。专家目录只读；本阶段不改 Skill 实现、测试、schema 或 manifest，不实施专家代码。

**最终限定结论：本次本地输入接续与两段计划审核未发现阻断问题，建议统筹验收该本地范围。** 已收到并核验专家最终7文件差异、16项专项、真实三媒体/真人证据、两段当前plan_review及16成员可恢复审查归档。此前缺plan_reviews的观察已被最终记录解除。真实宿主代码版本/客户工具/guide远端接线和prepare仍未完成，没有新输出，不验收动作效果、六层QA或accepted。下面中间快照保留追溯，以末节最终复核为准。

## 结论与依据范围

最新用户决定允许本次动作实测在声音未知时继续。需要一个绑定真实用户决定及本次输入的局部输入例外；不能把未知改成 heard、无音轨或 QA pass。三段视觉观看已由真实用户确认；动作逐事件、两段 plan_review 和新成片接受仍须各自实际审查。

已通过统筹历史实际核验以下用户内容，未读取任何私密预算授权正文：

- message `01a1a0e9-756c-7683-a039-c11cb1e19210`：“我现在没办法确认是否有声音，而且我觉得声音不重要，重要的是动作完整复刻”。
- message `01a1a0ed-0e13-78d2-a8c9-d82310202548` 在“只确认画面：源片、6秒前段参考、5秒后段参考，是否都已正常速度从头到尾看完；声音无需确认，动作逐项核对由专家负责”的明确问题下答：“三段画面都已完整看完”。
- message `01a1a07d-9a58-7a62-84dd-fb6fea7f3ae9` 明确选择“完整复刻参考片能看到的动作、顺序和剪辑”。不能补造源片未见的连续穿袖穿腿。

旧独立报告中“存在音轨必须 heard”是旧客户端和旧目标下的历史描述，不能覆盖最新用户决定；本报告保留历史原文并明确新边界。原所有者已主动停止写入，本次仅由接替所有者维护目录。

## 输入例外必须验证的绑定

本次身份为 `project-6e5ad373465f46a9bd987c71d8f9d060` / `revision-02b33c16f36e47b8923f04b41d465315`，并非远端项目创建成功证明。专家应以当前项目内实际记录和字节为准，绑定以下三个媒体各自路径、职责与 SHA；顺序和角色不得混淆：

| 媒体 | 预期 SHA256 |
|---|---|
| source | 031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f |
| guide seg-1 | 5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c |
| guide seg-2 | e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4 |

局部例外至少需要可追溯真人消息及问题上下文、项目/修订、三媒体职责/实际 SHA、含时区的记录时间、真人决定与代理代录的区分、非空且存在的项目内证据文件。读取证据字节须核实际 SHA，并拒绝重复 JSON 键。结构和 SHA 只证明绑定，不能证明真人身份真实性；真实用户原消息由统筹历史独立核验。

默认项目继续按实际有无音轨检查 heard/no_audio_track。只有有效的本次明确音频非必需证据才允许 unknown/non-required 进入本次输入审核路径；单独 flag、旧预算/旧片通过、全局环境开关、文件名、reviewer.kind=human、代理一句“用户同意”均不够。缺失、空文件、证据篡改、媒体篡改、错项目、错修订、错 source/guide SHA 或角色交换均应拒绝。

视觉条件保持：真实 normal_playback、从头到尾覆盖、合法 reviewer/time/证据，source_review 只用 source 本地时轴；两个 guide 的全长确认另记，不能当 source 的额外区间。源容器时长 10.750884 秒、guide1 6 秒、guide2 容器 5 秒为此前真实 probe 证据；本轮最终审查仍需核实际媒体。guide2 视频流约4.966667秒不能代整文件结束。完整视觉观看不自动意味着动作正确或计划正确。

## source_review 更新后的两段计划审查

`validate_plan.plan_context_sha256` 对当前完整语义计划计算摘要；source_review 更新会改变上下文。必须在更新后重新计算 seg-1、seg-2 的上下文，并由实际计划审阅者核最终 plan、原 CRLF prompt、guide、目标人物/商品、可见事件/顺序/切镜、末态和跨段条件，再写两条真实 `vrd-plan-review@1`。

每条绑定当前 project/revision/segment、唯一 event_id、真实 reviewer/method、含时区时间、非空存在且 SHA 匹配的 evidence 和最终上下文；用户只看三段输入不能被写成已审 plan/prompt。当前代码 `latest_plan_review` 应继续拒绝缺失、过期、跨项目/修订和最新 incomplete，不复用旧 pass。source_review 校验通过也不等于 prepare 所需 plan_review 齐全。

## 动作实测 continue/stop 与最终六层

本次输入音频例外不修改 [QA 证据契约 v2](QA-EVIDENCE-CONTRACT.md)。technical、visual、action、audio、playback、userAcceptance 六层仍分别保留真实状态；音频未审为 unknown，用户未接受为 unknown。不能设置 overall=pass、缩 required_layers、allow_unknown=true 或伪造 listened=pass 来接受本次结果。

允许独立动作实测阶段记录，例如 `decision=continue/stop`、`audioRequiredForThisTest=false`、`audio=unknown`。阶段记录须绑定当前候选 artifact/version/真实 SHA、实际技术结果、人物商品/画面检查、逐事件动作与切镜证据、前段胸前红条近景末态及真实审查者/时间。它仅决定是否消耗已授权的后段一次机会，不是 QA pass 或 accepted。前段技术、动作、近景末态合格且静态衔接对照无实质冲突时，音频 unknown 本身不阻断本次后段；动作/技术/身份商品/末态 fail 或 unknown 均停，不能借音频例外绕过。

总20 Token、单段10、6＋5秒各至多一次、无自动重试、delivery_policy 省略均保留。unknown 仅查原 ID；报价超限停。本聊天不执行调用。若按统筹既定条件使用原静态后段参考，须明示“运行尾帧未绑定、连续性未保证”，组合片另核独立版本/SHA/完整时轴，不能把两段 QA 拼成最终 pass。

## 新实现必须独立验证的回归清单

| 用例 | 预期 |
|---|---|
| 默认项目有音轨＋heard＋原有有效视觉证据 | 保持原有效路径 |
| 默认项目有音轨＋unknown，或只有 audio_not_required flag | 拒绝 |
| 默认无音轨媒体＋真实 no_audio_track | 保持原有效路径 |
| 本次有效真人决定、三媒体精确绑定、unknown 音频、完整视觉 | 允许本次 source_review 路径继续；不自动 plan_review/pass |
| 缺决定、错消息来源、缺真人身份/时间/问题上下文 | 拒绝 |
| 证据不存在/空/重复键/内容改动/旧SHA | 拒绝 |
| project 或 revision 任一不匹配 | 拒绝 |
| source/guide 任一SHA不匹配，或角色/segment交换 | 拒绝 |
| 改动真实源/guide字节后仍用旧绑定 | 拒绝 |
| 正常播放缺失、抽帧冒充播放、观看区间有缺口或越界 | 拒绝 |
| source_review更新＋旧plan_context/旧plan_review | 拒绝 |
| 两段最终上下文各自真实审查并绑定；最新incomplete撤销旧pass | 正例有效，撤销情形拒绝 |
| 前段技术/动作/末态合格但audio unknown | 本次动作阶段可continue，六层QA overall仍unknown，晋升仍拒绝 |
| 前段动作遗漏/错序/身份商品错误/末态fail或unknown | 本次stop，不能继续后段 |
| required_layers缩减/allow_unknown或外传pass覆盖 | 两晋升入口仍拒绝 |

清单是验收要求，不代表这些新用例已经执行或通过；专项测试必须针对实际新实现。完整旧回归通过也不能替代这一清单。

## 当前实现快照与交付状态

初次只读查看时，`source_bindings.source_review_valid` 仍在 source_bindings.py:215–237 对有音轨无条件要求 heard；相关运行 diff 为空。`latest_plan_review` 保留最终上下文要求。专家已在其目录保存接替回执并进行实现；当前新实现、视觉正式证据、两段新 plan_review 和专项结果尚未交付，暂不能验收新路径。

只读 QA 子任务实际 spawn 为 `gpt-6-sol / medium / fork_turns=none`。其实际运行 `python -B -m unittest discover -s tests -q`（cwd 为本 Skill），退出0，输出 `Ran 76 tests in 5.281s`、`OK`，0失败。主审已实际读取 qa.py、media/delivery.py、专家 source_review 与 plan_review 代码交叉核：六层固定、audio listened=pass、unknown不晋升的边界与该结果一致。此项仅确认既有离线保护；不是新音频路径验证、真实视频动作验收或宿主安装证明。

下一步只读复核专家实际交付文件/精确 diff、重新计算的两段上下文/plan_review、三媒体证据绑定及专项测试。若尚未交付，保持本独立契约审查可审查状态并报告等待具体交付，不替专家实现、不盲改 Skill 通用能力。

本轮无平台/供应商调用，无 prepare/submit/生成/预留/费用，未安装宿主、部署、commit/push，未读密钥/私密预算授权正文/Hypit受限源码；Hypit触碰：否。

## 专家实现进行中的独立实测快照

在本报告初稿之后，专家已实际新增 `source_audio_scope.py` 与 `validation/test_source_audio_scope.py`，修改 source_bindings.py 的输入音频分支，并落盘真实视觉/音频决定证据。本节为实际中间差异复核，不冒充专家最终冻结交付。

实现仅在 source_review 含 `audio_requirement` 或 `audio_scope` 时进入新分支；无该字段的默认路径保留 heard/no_audio_track。新helper固定本次project/revision、真实反馈文件SHA和三媒体路径/SHA，核本地project身份、human reviewer、代录时间、完整视觉范围及实际媒体字节。固定证据SHA间接固定真人原消息/问题上下文/三媒体职责，不能仅重算计划内SHA篡改用户决定。本次身份及证据的固定白名单是一次实测的局部接续，不是通用动作分析能力或可随意授权的开关；其代码尚未证明宿主已安装。

真实证据 `human-visual-audio-scope-20261103.json` 已实读：原话/问题上下文与本聊天核得用户消息一致；`human_message_at=null`，明确22:26:51+08:00为代录时间，不捏造实际点击/观看起止。source_review 保持audio_result=unknown，reviewed_at_basis明确代录；无动作/输出通过声明。

主代理实际执行并保存原生输出：

| 检查 | 实际结果 | 证据 |
|---|---|---|
| 新项目 `validate_plan.py --plan <当前plan> --project <当前project>` | 原生exit0，ok=true，errors=[]，ready_for_review两段，generation_authorized=false；前后plan/两相关运行文件SHA稳定 | [命令与结果](takeover-review-20261103/input-validator-baseline.json)、[原生stdout](takeover-review-20261103/input-validator-baseline.stdout.json) |
| `python -B -m unittest discover -s workbuddy-expert/validation -p test_source_audio_scope.py -v` | exit0；16 tests，0.228s，OK；三个运行/测试文件前后SHA稳定 | [命令/SHA](takeover-review-20261103/expert-audio-scope-tests.json)、[原生测试输出](takeover-review-20261103/expert-audio-scope-tests.stderr.txt) |
| 未patch生产常量的当前真实项目绑定＋13项独立负例 | 14/14符合预期；真实正例允许unknown，错项目/修订、三媒体错SHA、缺scope或requirement、默认unknown、证据错SHA、缺完整播放/待审核/伪heard均拒绝 | [独立实际绑定检查](takeover-review-20261103/independent-real-binding-review.json) |
| 当前三媒体实际字节/证据SHA | 3/3媒体匹配；证据SHA与固定值一致 | 同上 |
| 更新source_review前后两段plan_context | 两段均由9b15a374…变为b50b436b…，证明旧摘要已失效 | 同上 |

上述首次validator运行恰在新实现和新source_review已落盘后，文件名中的baseline表示本聊天第一次实测快照，不能误读为旧代码通过。新专项正例patch了合成媒体/证据常量，仅测软件边界；独立14项额外使用未替换常量和真实三媒体字节，补足真实接线核验，未拷贝项目或预算。

已实际通读当前两段计划及完整原字节prompt，确认E06拆跨段、6＋5秒、原切镜/两组袖口/胸前近景末端、后段下方内襟和直接切全身、禁止补造连续穿入/逐颗扣合、尾帧null与静态参考边界保持；prompt SHA仍dc2d072c…/09f02d22…。此为文本/绑定审查，不宣称重新完整播放媒体或输出动作通过。

本快照读取时 `records/plan_reviews.jsonl` 尚不存在，因此本地validator通过不等于prepare前的两段真实plan_review就绪。仍待专家最终两段审阅记录/交接指令/全量相关回归，再核最终SHA。输入例外未修改Skill六层代码；动作实测阶段音频unknown可继续的要求仍须在最终宿主接续说明保持，不能借旧audio晋升门来阻断已授权的本次动作阶段。

## 专家最终交付与两段真实计划审核复核

已收到专家[最终报告](../../workbuddy-expert/reports/source-visible-realtest-20261103/takeover-20261103/REPORT.md)及[独立宿主补充说明](../../workbuddy-expert/reports/source-visible-realtest-20261103/workbuddy-resume-scoped-audio-20261103.txt)。主代理实际读过新helper全文、source_bindings精确diff、16项专项源码、真人证据、计划内容证据、两条plan_review、最终参数绑定和归档清单；未执行专家写入脚本，未读预算授权/账本。

主代理[最终计划绑定验证](takeover-review-20261103/final-plan-review-verification.json)实际exit0，读取前后9项相关文件SHA一致：

- 两条 `vrd-plan-review@1` 的event_id分别为 `plan-review-20261103-seg-1-audio-scope-v1` 和 `plan-review-20261103-seg-2-audio-scope-v1`。均由当前实际专家agent署名，不把真人三片观看署为计划审阅。reviewer方法明确其全文/结构审查，未冒称代理完整播放、听音或本轮重新逐图检查。
- 两条均与最终project/revision/segment和上下文 `b50b436b9edd7107622c59d1b6e1ef367c831040c02f75eeb1479bfbe482d135` 匹配；调用真实 `latest_plan_review` 返回当前有效事件。两条共享的真实计划审核文件为7919字节、SHA `6f905aadbbb5b4fcee4a29f320415e78029760d0c4aff4992abcc50fd67bd3cf`，已核实际文件及非空证据。
- 已读计划审核内容：分别核前段E01–E06-S1/六切镜/胸前近景末态、后段E06-S2–E10/局部时轴/C07直接切全身、不补造不可见动作、两组袖口、目标身份商品职责、原序六参考、静态衔接和本次音频非目标。结论仅为本地计划内容，不是新视频动作结论；引用旧逐图静态记录和真人完整观看的范围已明确。
- 两段各实际调用旧计划上下文均抛 `plan_review_missing_or_stale`；在当前计划仅改变source_review的附加语义字段后亦拒绝，确认旧审核不能跨新source_review沿用。
- 当前plan除source_review外与专家接替前备份完全一致。两prompt原字节/CRLF及UTF16长度3690/3645、每段cap10、无delivery_policy、六参考原序、guide本地路径、6/5秒保持。冻结manifest＋14payload共15文件bytes/SHA全部匹配，原宿主指令SHA未变。

专家最终完整回归收据为131项，130通过/1跳过，exit0，64.524s；新增16，旧测试未改。主审独立复跑的是上述16项，未重复整套131项；全套数量和用时标为专家实际回执。简洁日志未列跳过项，主审只读发现平台相关symlink/junction条件跳过代码，不能由此断言本轮具体是哪项；该项原因仍未独立定位，不写全绿或0跳过。

已[独立核验最终交付完整性](takeover-review-20261103/expert-final-delivery-integrity.json)：7项实际改动全部匹配manifest；审查ZIP的16成员与清单逐一核大小/SHA、无额外成员、ZIP自身SHA匹配。归档角色明确为review-only/non-installable，不冒充可安装运行包。被现有ignore覆盖的新测试和项目证据均在归档显式列出，未因Git status不可见而漏验；归档没有媒体本体或预算授权正文。Skill自身10项代码/测试/schema/manifest保护SHA亦全部未变。

宿主补充说明与本契约一致：明确当前开发区两个运行文件SHA及宿主尚未安装，先核正确客户工具实际消费版本、重跑validator并核两plan_review，guide按已授权范围真实接线，才做一次seg1 prepare取准确quote/request_sha256。原冻结指令不覆盖，不能用旧create/prepare/render替代客户路径；已有请求痕迹先查原ID。本次交付阶段停在prepare回执核验，不直接submit，不扩预算/次数。

后续动作实测阶段已经明确记录独立continue/stop：前段技术/完整视觉/人物商品/逐事件动作/切镜/近景末态及guide2静态对照真实满足才continue，音频unknown本次不阻断；失败或未知停。没有候选时不生成任何虚假continue事件。此阶段与六层accepted保持分离。由于两段start_from_segment=null，本地输入准备可独立完成，运行顺序依真实阶段证据守住；不是软件已经自动验证前段内容或保证连续性。

**当前剩余为宿主执行边界，非本地plan_review缺失**：正确客户工具宿主尚未消费新代码并完成本次guide远端ID/归属接线；真实prepare、quote、request_sha256、submit和新候选均无。本Codex客户工具缺失不能推断WorkBuddy本身故障；18:01回执仍只是历史停点。下一步由专家在正确宿主按已交说明继续，Skill在有实际回执/候选后复核；不重复问声音、三片是否看完或预算。

本次只证明局部输入/计划契约和离线行为，与通用专家能力、真实动作改善及商用验收分别记录。无证据支持前不抽象儿童/衣服/7切点为通用规则。未发现需要退回专家修改的本地契约问题；最终验收与宿主推进由统筹处理。

最终交付回报已实际成功发送统筹 `01a18812-e080-7762-af86-076dbd40a3ff`，返回目标threadId且isError=false。收尾文档23条链接均存在、无行尾空白/冲突标记、Skill scoped `git diff --check` 退出0；10项代码/测试/schema/manifest保护SHA全部不变。日志中的既有CRLF归一化提示不当作代码改动或测试失败。
