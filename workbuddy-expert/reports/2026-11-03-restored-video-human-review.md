# [待验收] 三条恢复视频：用户拒收登记与动作复盘

日期：2026-11-03（Asia/Shanghai）。专家所有者/thread：01a197b0-feb2-7241-9f5c-df8669ba630e；工作区 lamp-saas-mvp-next / codex/next-phase-20261103。只写本报告、同名JSON和本人的临时证据；统筹验收。原报告、原项目/媒体/预算、全局状态和正式接受记录均不改。

## 用户反馈（整体，非逐条评分）

来源：统筹任务卡 tasks/2026-11-03-restored-video-human-review.md 中的权威用户记录。

| 项目 | 用户结果 |
|---|---|
| 人物 | 不确定 |
| 商品 | 通过 |
| 动作顺序 | 不通过 |
| 竖屏 | 通过 |
| 约6秒 | 通过 |
| 声音 | 通过 |
| 明显画面伪影 | 无 |
| 可作交付候选 | 不可以 |

用户补充“还是没有把完整的穿衣动作复刻出来”，并澄清相对较好只指候选2；候选2仍拒收。三条各自逐项评分未提供，均保留未单独评定；不补造人物错误或具体缺失动作。三条同属旧 kids-clothing-trad-20261101 / project-486df5dfb4d6494ca1c69be391d8c903 / revision-36eae35114dc4ec09135de33fb994398 / seg-1 的三次尝试，不是连续镜头，不混入 tz-huaping 新项目。

## 候选身份（本轮已重新核SHA）

| 编号 | request_id / 文件 | 派生文件SHA256 |
|---|---|---|
| 1 | kids-cloth-20261101-seg1-r1 / lampstage-restored-r1.mp4 | 8f80a6fd13299fa0cc2ae1983c85652fa03a3f44e1302d90d93cf796b1cc866f |
| 2（相对较好，仍拒收） | kids-cloth-20261101-seg1-r2 / lampstage-restored-r2.mp4 | 5998b74168e12e7cc40c6d571ca8c15c0d0c68ffd8c549175f95b443124062b1 |
| 3 | kids-cloth-20261101-seg1-r3 / lampstage-restored-r3.mp4 | cef2132dff451959a6b116bf952780afd9fea8664534a1424ba79a3647499095 |

平台技术恢复 completed 和既有解码验收保持；人工动作拒收另记，当前无接受的交付候选，不回写平台failed或正式accepted。

## 接单与证据保护

24份既有专家报告已备份并核SHA；12份本轮直接使用的原计划/prompt/guide/原片/三条派生片已冻结SHA。证据目录 .codex-tmp/restored-video-human-review-20261103/。本轮不重做全套技术恢复验收，不调用recover/download/QA或供应商查询。

## 已核关键输入事实

seg-1只要求A1/A2/A3a，扣三组盘扣与成衣定格在seg-2；三条不能当整片。原seg-1.txt确实只有笼统being dressed，但它不是这三次请求实际使用的prompt。已只读核requests/lampstage/kids-cloth-20261101-seg1-r1/r2/r3.json的非敏感输入绑定：三次body.prompt均与seg-1-r2.txt相同，SHA256均为0edc0733051d478daca035cd77e8bab15429e3808cac156d47ae5f9a85381838；三次guide SHA均为5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c。实际prompt要求follow motion reference exactly，并描述入画/整理/扶臂，但没有A1→A2→A3a的明确时窗与终态。不能据旧prompt单独归因，也不能把r2提示词描述成完全没有动作约束。证据为request-input-bindings.json。

## 动作要求、输入与候选2对照

只实际目视guide 13帧、候选2 14帧和起始图；视频为0.5秒采样加guide末帧，**不是连续播放、全帧检查或听音**。时间为FFmpeg请求的取帧时间，未声称亚帧精度；较短动作可能落在采样之间。没有对候选1/3新增逐项语义评分。

| 计划要求 | 输入覆盖与实际帧证据 | 候选2观察及限制 |
|---|---|---|
| A1 0–2.5s：右手入画触平铺裤子 | guide含0–6s；0/0.5/1/1.5s样本可见平铺衣物被接触/提起、移向婴儿；起始图2960f662…显示内搭、两件平铺衣物和右侧手 | 对应0–1.5s有相似触衣/提衣画面；精确触碰对象是否为计划的裤子、连续先后不由采样定为PASS |
| A2 2.5–5s：整理上衣、扶臂、婴儿抬头 | guide 3.0s为红袖口、小手和成人手接触近景 | 候选2 3.0–3.5s有拉袖口/小手外露与手接触画面，部分动作存在；完整套袖和连续抬头过程仍未由采样证明 |
| A3a 5–6s：推进至前襟、手指接近首盘扣 | guide约5.967s为上身盘扣近景、手指到前襟；与计划末端指向一致 | 类似盘扣近景在候选2约4.0–4.5s提前出现；5.0s又回到较宽的双手整理前襟，6.0–6.5s变为全身/手在下摆裤裆附近或移开。末端景别与停点未跟随guide；不等于A3a完全不存在 |
| A3b扣三组、A4成衣定格 | 计划明确属于seg-2，源窗6–10.750884s | 三条恢复片均只有seg-1，未审seg-2，不能用这三条证明整片完整穿衣，也不能把全部收尾未出现归为本段供应商遗漏 |

原计划终态“上身着装完成”与seg-2起始“衣襟半合、手指在首盘扣”存在边界表述张力，需定义可观察的终态；本轮不改计划。当前action-matrix.json的items=[]，未有A1/A2/A3a的正式逐动作通过证据。已有源观察是少量抽帧，不是全动作连续审片。

证据图及逐帧SHA在本人临时目录：guide-contact-sheet.jpg、candidate2-contact-sheet.jpg、candidate2-guide-comparison.jpg、frame-evidence.json、comparison-evidence.json、action-observation.json。比较图末行直接展示guide末端盘扣近景与候选2末端全身的差异；中行展示相似近景在候选2约4.5s提前出现。图片是从原文件本地解码的观察副本，不是新生成视频或正式QA接受记录。

## 已证事实、诊断边界

已证：用户整体拒收且候选2仍不可交付；三次实际prompt/guide输入一致；seg-1/seg-2任务范围分开；guide实际包含前半段手部穿衣素材；候选2有部分穿衣动作但末端/标志时序存在可定位偏离；文字prompt未单独冻结三步时窗与终态，动作验收表为空。

未证：人物一定错误、候选1/3各自缺哪些动作、所有动作完全不存在、单一供应商/模型故障是唯一根因、仅改prompt即可修好、已完成逐颗扣合/整片动作验收。输入约束/验收证据缺口、局部输出偏离与整片后半段未交付是不同问题；不能互相替代，也不推翻用户对前半段动作顺序不通过的判断。

直接来源：旧项目edit/production-plan.json:77–150及329–354；prompts/seg-1-r2.txt:1/5；edit/action-matrix.json:6–14；evidence/source-observation.md:5–20；三份requests/lampstage记录的脱敏输入绑定。独立只读子代理实际spawn为restored_action_input_audit / gpt-6-sol / medium / fork_turns=none，主代理另核原文和实际帧图。

## 最多三条下一步（建议，未自动实施）

1. 先补源片/guide/候选2的连续播放或密集边界证据，逐项核A1/A2/A3a，并将本段局部动作与两段整片完整性分列；只形成独立动作对照，不改accepted。
2. 按事实形成最小输入修订方案，明确A1→A2→A3a的动作对象、时窗和前襟终态，核guide/起始图/文字一致；本轮不改原输入。
3. 核seg-2的A3b/A4与跨段连续性后，再形成明确范围、次数和预算的验证工单；不把三个seg-1当连续镜头，不自动选片、拼片或增加生成次数。本条不授予新生成许可。

## 执行记录

本轮仅新增指定报告/JSON和自己的临时证据。复用既有技术恢复验收，不重跑全套解码；三候选重新核SHA命中。14项一致性检查全部通过：18项原输入/媒体/请求记录、24份既有报告SHA全部不变，27帧及拼图SHA完整；git diff --check -- workbuddy-expert退出0。未读取真实预算授权正文、env、凭据、私密身份或宿主memory；未改原项目/媒体/预算/正式accepted、旧报告、全局治理或代码/运行包。平台网络/供应商查询/上传/prepare/submit/recover/download/QA工具/新生成/重投/预留均0，未commit/push/部署，Hypit受限源码触碰：否。

主动回报：本轮接单、实际prompt绑定关键更正及最终交付已分别真实发至统筹；最终交付于2026-11-03 06:46:57 UTC发送，工具isError=false。精确送达回执见本人证据目录coordinator-delivery.json。
