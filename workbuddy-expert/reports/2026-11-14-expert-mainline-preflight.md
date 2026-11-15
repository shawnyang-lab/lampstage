# Lampstage 专家主线测试前置定位回执（首次记录）

- 记录时间：2026-11-14 14:13:57 +08:00（只读准备）
- 工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`
- 分支：`codex/development-mode-handoff-20261112`
- 模式：development
- 本轮目标：在真实测试前建立问题定位框架；不执行供应商调用、prepare、submit、generation、download、retry、reupload，不改代码、数据库、生产配置、专家包或连接。

> 历史快照：本记录中的 `customer bridge process_count_0` 已由同日只读重跑替代。当前基线以 `2026-11-14-expert-mainline-preflight-rerun.*` 为准。

## 1. 本次只读基线

| 检查 | 实际结果 | 证据 |
|---|---|---|
| 连接预算 | PASS，C1/C2/C3 均通过；启用常驻 4/4，临时 0/1 | `scripts/check_connection_budget.py`，exit 0 |
| 开发基线 | UNKNOWN，exit 2 | `scripts/check_baseline.py --mode development` |
| customer bridge | UNKNOWN，本次进程数 0 | 基线输出；没有可观察的 customer bridge |
| 激活专家包 | PASS，70/70 逐文件匹配 | `workbuddy-expert/releases/lampstage-creative-expert-0.12.2-vrd-dev.1.manifest.json` |
| 包指纹 | manifest `13997e3000ab8663eed2310c5aa6db70a659c3f1c45801917bd4617aa208b4c5`；archive `ceb26f07b4cd1e6b282f29c3b3c7171088cd6d56f5fcd8c92f28b9a9a8c93c7d` | 当前基线输出与 `current.json` 一致 |
| 宿主只读证据 | WARNING；开发模式不把 24 小时有效性作为硬门禁 | 当前基线输出 |
| 开发授权声明 | active_verified_readonly；上限 100、单请求上限 15、used 0、remaining 100（本地授权声明） | `current.json`、`evidence/development-authorization-tb_660849c9648147b4afeac39e810ecd01.json` |
| 原生余额 | 未复核 | 本轮没有调用 `vrd_budget_status` |
| 外部动作 | provider/prepare/submit/generation/download/retry/reupload 均 0 | 本轮命令与边界 |

**第一处具体阻塞：** 当前新鲜基线没有观察到 customer bridge，导致整体 UNKNOWN。此前 11 月 12 日的 PASS 记录可作历史参考，但不能替代本轮宿主进程与原生只读握手证据。

## 2. 链路定位框架

| 检查点 | 负责人 | 可观察证据 | 失败表现 | 停止条件 | 最小下一动作 |
|---|---|---|---|---|---|
| 输入理解与任务规划 | WorkBuddy 专家 + Skill 主研发 | `evidence/plan-content-review-20261108-seg1-v2.json`；`edit/production-plan.json`；计划审核记录 | 目标人物、产品保持、动作顺序或时轴未写入计划；计划检查失败 | 不进入 prepare | 只做本地计划/提示词复核，记录缺失字段 |
| 素材绑定与 SHA | WorkBuddy 专家 | `source-probe.json`、`guide-seg-1-probe.json`、`guide-seg-2-probe.json`、`static-input-review.json` | 文件不存在、SHA 不匹配、角色顺序变化、素材复用边界不明 | 不上传、不 prepare | 重新计算本地 SHA 并冻结输入清单 |
| prompt/计划与实际请求绑定 | Skill 主研发 + WorkBuddy 专家 | seg-1-v2 SHA `272b46630b7e514845568a42e75239d8577d2d6a0f9106f681b264d5edb681b6`；计划 review 记录；后续 request body/request SHA | 请求使用旧 prompt、计划上下文或素材顺序；canonical request SHA 不一致 | 不 submit | 生成一次本地预览并逐字段对照，不能联网探测 |
| 专家包、adapter、宿主连接 | WorkBuddy 专家 | 当前 70/70 manifest；连接预算 PASS；customer bridge 进程与原生工具注册表 | manifest mismatch、工具缺失、bridge 不可见、连接白名单回归 | 不进入 prepare | 恢复/确认同一 WorkBuddy 专家会话，做一次只读工具枚举与连接检查 |
| prepare/报价/准入 | WorkBuddy 专家 + 网站负责人 | prepare 回执的 quote、unit、billing mode、request SHA、prepared 记录 | invalid_request、报价超上限、字段缺失、状态不明 | 立即停，不 submit | 仅在用户授权和前置证据齐全时至多一次 prepare；失败原样记录 |
| submit/generation 状态 | WorkBuddy 专家 | submit 回执、LampStage video_call_id、provider status、billing receipt | duplicate、unknown、failed、charged 但状态不明 | unknown 只查原 request_id，不重提 | 先核原 request 与预算，再按错误码路由 |
| download/存储/输出路由 | 网站负责人 + WorkBuddy 专家 | output route、下载回执、output SHA/size/media metadata、存储键 | not_found、401、无字节、SHA 不匹配、路由缺失 | 不把 completed 当交付，不重生成 | 网站侧核资产归属/保留/路由；只做已授权原 ID 只读核查 |
| 人工审片与产品验收 | 用户 + WorkBuddy 专家 + Skill 主研发 | 全长播放记录、抽帧/时间轴、逐项动作表、输出 SHA 与版本 | 人物不一致、动作缺失/顺序错、商品或构图错误、证据不完整 | 不晋升、不宣布通过 | 记录拒收与根因；需要新 revision 时使用新 request_id 和新授权 |

## 3. 可复用与必须重记

### 可复用

- 当前开发模式与冻结专家包 70/70 指纹。
- 连接预算脚本及本次 PASS 结果。
- `dev-kids-clothing` 的冻结输入探针和计划审核：
  - source SHA `031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f`
  - guide seg-1 SHA `5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c`
  - prompt seg-1-v2 SHA `272b46630b7e514845568a42e75239d8577d2d6a0f9106f681b264d5edb681b6`
  - revision `revision-02b33c16f36e47b8923f04b41d465315`
- 既有用户反馈：v1 人物与动作不通过；v2 计划明确要求 AI 决定婴儿人物、保留两次穿袖和扣扣子动作。
- seg2 的 `not_found`/无字节结论及网站路由发布证据，仅用于错误分类，不作为新测试通过证据。

### 新测试必须重新记录

- 当前同一 WorkBuddy 会话、当前 bridge PID/路径和原生 `vrd_*` 工具枚举。
- 一次新鲜 `vrd_check_connection {}`、`vrd_budget_status`；必要时对候选原 request 做只读 `vrd_call_record`。
- 新 request_id、项目锁状态、plan/prompt/material SHA 绑定、motion asset ID（如适用）。
- 若获授权，prepare 的真实 quote、unit、billing mode、request SHA 和本地 prepared 记录。
- 实际 submit/generation/download 的每次回执、视频 call ID、输出 SHA、媒体元数据、错误码与费用。
- 人工全长审片、逐项动作验收、产品交付结论。

本地授权文件中的 100 credits/remaining 100 不是远端余额回执；在没有 `vrd_budget_status` 前不把它写成已核实余额。

## 4. 首个最小真实测试候选（仅候选，不执行）

- 项目：`dev-kids-clothing`
- revision：`revision-02b33c16f36e47b8923f04b41d465315`
- 场景：单段 reference-video，`seg-1`，约 6 秒，竖屏；先不做 seg-2。
- 输入：冻结 source/guide 与四张保留参考图（start_state、product_01、product_02、identity_02）；使用 seg-1-v2 prompt。
- 预算建议：单次报价上限 10 platform credits。当前 development 授权的单请求硬上限是 15，但既有用户授权按段上限为 10；实际调用前必须重新核适用性和原生余额。
- 预期输出：一条可下载、可校验 SHA 的约 6 秒竖屏视频。
- 验收标准：prompt/plan/material SHA 全部绑定；quote 不超过上限；只提交一次；远端 completed 后确实取得字节并通过 SHA/解码；人工确认 AI 选择的人物在片内一致、当前商品保持、两次穿袖动作与扣扣子动作按顺序出现；不因技术 completed 绕过内容验收。
- 风险：同项目已有历史 seg2 费用与 not_found 结论；不能复用旧 completed request；当前 bridge 未观察到；宿主只读回执不新鲜；音频要求在既有记录中为 unknown，若本次产品要求音频必须先补口径。

## 5. 当前阻塞与进入真实测试前缺口

1. customer bridge 当前进程数为 0，开发基线为 UNKNOWN。
2. 没有本轮新鲜 WorkBuddy 原生工具枚举、连接检查和远端预算回执。
3. 没有为该候选新建并核验的 request_id、motion asset ID、project lock owner 和 request-level budget record。
4. 当前用户只授权本轮前置定位；真实 prepare/submit/generation/download 仍需明确的阶段工单与适用预算确认。
5. 生产输出链路曾出现 seg2 `not_found`，即使新测试 completed，也必须单独验证输出字节与存储，不可把上游 completed 当交付。
6. 人工审片必须在真实输出存在后重新记录；旧 v1 拒收只能作为根因背景。

## 6. 明确未做项

- 未调用供应商或客户生成服务。
- 未调用 prepare、submit、generation、download、retry、reupload、recover、follow。
- 未建立新 request、未物化新预算、未写 prepared/账本记录。
- 未读取凭据、环境密钥、账本正文或受限 Hypit 源码。
- 未修改业务代码、数据库、生产配置、专家包、连接注册表或项目锁。
- 未提交、推送、部署或删除任何文件。

Hypit 受限源码触碰：否。
