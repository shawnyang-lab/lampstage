# Video Production Director — Architecture

## 1. 分层

```
Intent & Brief
   ↓
Semantic Planning ── Reference Archive / Timeline / Script
   ↓
Material & Component Graph
   ↓
Capability Registry + Router + Pilot Gate
   ↓
Execution Orchestrator ── Local Media / Provider Adapters
   ↓
Candidate Store → QA Engine → Result/Delivery
   ↺ Recovery, Provenance, Audit
```

## 2. 组件职责

### Intent Layer
把用户文字、参考视频和约束解析成 Brief；保留用户原句、决策和未决问题。

### Semantic Planning
分析镜头、动作、节拍、文字、声音和状态转移。输出 Timeline、Script、Caption、Audio cues、Material roles 和 acceptance predicates。

### Material/Component Graph
维护素材及复合组件的版本、授权、哈希、输入输出和父子关系。组件图支持替换人物、商品、场景、语言、CTA 和局部镜头。

### Provider Registry
Provider 适配器只实现统一合同：`getCapability()`、`prepare()`、`submit()`、`getStatus()`、`recover()`、`download()`、`cancel()`、`normalizeResult()`。`scripts/providers/contract.py` 在执行前做无副作用的结构检查；适配器不得把供应商私有字段泄漏到核心模型。

### Router
按事件关键度、编辑范围、输入限制、质量证据、成本和恢复性选择执行策略。若关键能力未知，返回缺口并触发 Pilot。

### Orchestrator
按依赖执行计划，写 request ledger，隔离输出目录，限制重试，记录状态转换和恢复点。它不把“queued/completed”解释为质量通过。

### Local Media Engine
负责探针、抽帧、场景检测、裁切、变速、混音、字幕烧录、拼接、哈希和播放检查。确定性操作优先。

局部编辑计划层先记录归一化区域、上下文帧、跟踪缺口、遮罩来源、商品保护锁、音频策略、回插范围和父/子哈希；计划层不把未知跟踪状态解释为可执行像素编辑。

### QA Engine
分层执行技术、画面、动作、声音、播放和用户接受检查；每条规则绑定证据与阻断级别。

### Provenance/Audit
保存来源、授权、模型、版本、请求、命令、时间、哈希、用户决策和未知项。不得保存凭据正文。

## 3. 语义时间线

Timeline 是核心中间表示，不是单纯 EDL。它同时描述：
- 连续时间与帧；
- 镜头、事件和节拍；
- 人物、商品、场景和音频状态；
- 前置/后置条件；
- 可编辑范围；
- 验收谓词。

因此同一 Timeline 可被本地编辑器、生成 Provider 或人工补拍使用。

## 4. 路由决策

| 需求 | 默认策略 |
|---|---|
| 裁切、拼接、混音、字幕、比例转换 | 本地确定性处理 |
| 已有镜头小范围替换 | 局部编辑/区域修复 |
| 新角色或新商品的完整镜头 | 生成 Provider |
| 关键手部/商品状态事件 | 先 Pilot；无法证明则换策略或人工素材 |
| 跨镜头连续性 | 复用父组件、锁定状态、短片段拼接 |
| 失败重试 | 先恢复状态；只对可重试错误重试 |

## 5. 关键状态与隔离

每次 Run 使用 `runs/<run_id>/request.json`、`dryrun/`、`submitted/`、`downloads/`、`qa/`。Candidate 使用不可变目录和哈希命名；Result 只能由通过 QA 的 Candidate 晋升。父版本只读，修复创建新子版本。

## 6. 真实失败教训的架构化

- 6 秒档多次失败：能力注册必须记录时长档位，Pilot 先测真实档位。
- 4 秒窗口部分拒绝：路由不能假定“平台声明支持”即对所有窗口支持。
- 参考动作误读：Timeline 事件需逐格证据和用户确认，不能直接从模型摘要写 prompt。
- dry-run 覆盖正式产物：目录隔离是硬约束。
- fake-IP/短 token：传输、认证和生成状态分层记录。
- 2.7 秒跨渲染硬切：连续性 QA 必须检查角色、风格、比例和状态，不只检查解码。

