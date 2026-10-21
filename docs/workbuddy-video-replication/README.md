# WorkBuddy 视频复刻：过程、修复与验收索引

整理日期：2026-10-20。返回[项目文档索引](../../项目文档索引.md)。本专题链接既有允许访问的实操记录，不重新生成媒体、不恢复 WorkBuddy 会话或自动跟进。

## 先看最终状态

截至已保存的 2026-10-19 R18 终审：WorkBuddy 本轮已自然结束，原视频已下载、核摘要及全部 158 帧；目标单段仍不通过，自动跟进已 `PAUSED`。两个确定缺陷是第二侧穿袖过程缺失、后段重新出现与实物不符的宽粉斜襟边。没有合格整片、EDL/原音对齐、完整播放验收或两段并行通过结论。

| 阅读目的 | 原件 |
| --- | --- |
| 知道期间做了什么、有哪些成果 | [阶段工作清单与暂停安排](../../.codex-tmp/workbuddy-reference-fix-20261019/阶段工作清单与暂停安排.md)；顶部最终更新覆盖下方“在途”快照 |
| 看最新内容判定、帧号、输出 hash 与最终费用 | [R18 最终审阅与暂停回执](../../.codex-tmp/workbuddy-reference-fix-20261019/R18最终审阅与暂停回执.md) |
| 对照两条成功经验，找失败与修复依据 | [失败与成功流程对照及修复](../../.codex-tmp/workbuddy-reference-fix-20261019/失败与成功流程对照及修复.md) |
| 查逐步验证与原始时间线 | [验证记录](../../.codex-tmp/workbuddy-reference-fix-20261019/验证记录.md)、[统筹记录](../../.codex-tmp/workbuddy-overnight-20261019/统筹记录.md)；长记录需按日期/轮次阅读 |
| 查本次修复的授权与执行记录 | [成功回归与修复 SPEC](../../tasks/2026-10-19-workbuddy-success-regression-repair.md)、[夜间制作 SPEC](../../tasks/2026-10-19-workbuddy-overnight-replication.md)；状态保留历史，不授予新一轮生成许可 |

## 任务原意与范围纠正

用户要求复刻童装 `3(1).mp4` 的动作，替换为指定宝宝、自主生成的中国妈妈和 `08386fa98ccb7a3a09b35557d13a6a4c.jpg` 中的粉花两件套。原片 334 帧、30fps，没有完整逐脚穿裤过程。夜间规划把完整穿裤加入必过条件，是统筹增加的难度，不能归因给用户或当作原片动作。

v003 已纠正为裤子开场穿好，保留抱放、先右袖后左袖、前襟及下摆余量、抚平到腿、翻身、两次后背展示和俯卧末态。成功案例同样使用软参考；不能把“缺少硬首尾锁”当作唯一根因，也不能把普通参考宣传为像素锁定。

## 修复与复测时间线

| 阶段 | 做了什么 | 实际结论与入口 |
| --- | --- | --- |
| v002 夜间路线 | 合并动作、双脚及单脚路线产生失败，随后对照原片纠正范围 | 原失败记录和费用保留；[统筹记录](../../.codex-tmp/workbuddy-overnight-20261019/统筹记录.md) |
| 0.1.6 / R8 控制 | 把逐 Picture 编号的角色/时态用途编入模型可见 prompt，保持 preview/create 一致；按成功 B2 原输入回归 | 保原商品控制片视觉动作通过，不能冒充目标粉花成片；[对照与修复](../../.codex-tmp/workbuddy-reference-fix-20261019/失败与成功流程对照及修复.md) |
| R9–R12 目标状态图 | 拒绝旧印花、第三只成人手及花纹尺度混合，单独修右/左袖局部 | START 和两侧局部按用途接受，不代表整段动作已通过；[R11](../../.codex-tmp/workbuddy-reference-fix-20261019/R11-图审与方法复测记录.md)、[R12](../../.codex-tmp/workbuddy-reference-fix-20261019/R12-单图复测进度.md) |
| R13 / C1 | 生成粉花双袖段并全帧审阅 | 动作基本通过；宽粉前襟边与侧系带不符实物，拒收；[R13 全帧审查](../../.codex-tmp/workbuddy-reference-fix-20261019/R13-全帧审查与R14校正.md) |
| R14–R16 / 0.1.7 | 修复图片 HTTP422 固定安全错误码丢失，只将明确前受理拒绝归为 rejected；未知仍保留，原请求不重投；免费检查并独立只读对账 | 工程修复和原生安装核对通过，不证明视觉问题已解决；[R14/R15](../../.codex-tmp/workbuddy-reference-fix-20261019/R14-422诊断修复与R15免费检查.md)、[R16](../../.codex-tmp/workbuddy-reference-fix-20261019/R16-安装与服务器对账.md) |
| R17 | 校正服装细节图，去宽粉前襟边/侧带 | 只接受服装细节用途，不能作精确末帧；[R17/R18 过程](../../.codex-tmp/workbuddy-reference-fix-20261019/R17-图审与R18单段复测.md) |
| R18 / C2 | 原动作引导配新服装细节，单次生成、取回并核全部 158 帧 | 第二侧穿袖缺失；f122 开始变粉，f126–157 宽粉襟边持续，拒收后暂停；[最终回执](../../.codex-tmp/workbuddy-reference-fix-20261019/R18最终审阅与暂停回执.md) |

技术修复和目标作品的内容验收是两项结果。静态校正成功不能推出视频中逐帧商品一致；终态双手已出袖不能倒推中间穿袖完整。允许自然短遮挡，不要求透视衣物内部。实物支持粉扣，不能仅见粉圆形便判成新增装饰。

## 成功案例与当前成果的边界

- **原 method_sixref / OpenLux 路线**：具体来源、图序、动作窗口和 EDL 差异已整理在[成功与失败对照](../../.codex-tmp/workbuddy-reference-fix-20261019/失败与成功流程对照及修复.md)。历史样片不是本次目标商品成果，不能合并计算成功率。
- **Creative Expert 0.5.0 历史案例**：有真实新候选和修复后的官方成片，但依赖旧素材、保留已知缺陷，未证明从原始新输入独立稳定复刻；见[成功真实性与泛化核验](../implementation/2026-10-18-expert-050-success-and-generalization.md)。
- **本次 v003**：实际 9 张 AI 图、3 条短片；4 张图仅在接受的用途内可用。控制视频视觉通过，两个目标商品视频均拒收。v002 的失败、旧 unknown 和费用另存，不能抹去或混算。

## 费用口径

| 费用层 | 已核情况 | 限制 |
| --- | --- | --- |
| Lampstage 平台 | v003 九图和三视频实扣 0；R18 quote/charged/refunded=0/0/0 | 仅指已核任务，不是项目全账；图片退款缺字段仍 unknown |
| 模型供应商 | 实际账单 unknown | 平台免扣不代表供应商免费 |
| WorkBuddy 宿主 | 已观察到 12 个结束轮，界面值小计 197.09；其中 R18 为 36.57 | 单位/正式货币金额未知，不能写成人民币或全项目总额；同轮中间累计不重复相加，R14 最终值未知 |
| Codex 主/子代理推理 | 可核金额 unknown，单独记 | 不并入平台或供应商账单 |

逐轮明细及原观察见[阶段清单](../../.codex-tmp/workbuddy-reference-fix-20261019/阶段工作清单与暂停安排.md)和[R18 终审](../../.codex-tmp/workbuddy-reference-fix-20261019/R18最终审阅与暂停回执.md)。197.09 是终审更新后的部分小计，阶段清单较早的 160.52 不再另加。

## WorkBuddy 原项目记录（仅本机可用）

项目路径：`C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/`。以下原件保留，不搬进共享包：

| 记录 | v002 历史 | v003 粉花复测 |
| --- | --- | --- |
| 审片 | [video-review-v002.md](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/video-review-v002.md) | [video-review-v003-pink.md](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/video-review-v003-pink.md) |
| 费用 | [cost-ledger-v002.md](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/cost-ledger-v002.md) | [cost-ledger-v003-pink.md](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/cost-ledger-v003-pink.md) |
| 过程 | [process-log.md](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/process-log.md) | [R18 统筹最终纠正](C:/Users/boss0/WorkBuddy/2026-10-18-22-43-55/projects/tongzhuang-baby-mom-1018/supervisor-r18-final-review-paused.md) |

不要用较早自判通过覆盖后来的统筹拒收；也不要用某次 supervisor 文件里的有限授权恢复已暂停任务。这些链接不能随专家包在另一台电脑直接访问。

## 版本、交接和后续事项

- 安装入口为[专家发布导航](../../workbuddy-expert/releases/README.md)；本地试用 0.1.7 和 Creative 0.11.4 属于不同分支。官方 Hypit 运行时和许可单独准备，Lampstage 承担 API 调用、鉴权与计费。
- [2026-10-20 视频专项交接](../../output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/README.md)另有实际代码和缺口矩阵；模拟测试通过不证明新直连真实生成链可用。
- 当前只保存结果。后续若用户明确恢复，应先读 R18 两项拒收证据并制定具体方案，再限定单次复测；单段内容通过后才讨论其余段、EDL、原音与并行验证。本页不授予新生成许可。

本专题没有访问已拒绝的知识目录、私有缓存或 Hypit 受限实现，也没有修改原始证据和冻结工件。
