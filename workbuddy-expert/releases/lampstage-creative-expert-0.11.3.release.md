# Creative Expert 0.11.3 · 目标外观与旧任务恢复指引

状态：文案适配、版本更新及新 ZIP 离线校验完成，待统筹验收。当前 Expert 完整回归、验证器、全仓类型检查和视频测试均通过。早期外层测试仍固定期望 0.11.2 的失败日志保留；统筹同步版本期望后，本代理完整复验通过。本轮没有真实上传、生成、重试、接受旧候选、部署或宿主安装。

## 文件与摘要

- [专家 ZIP](lampstage-creative-expert-0.11.3.zip)：119,194 字节，24 个文件、6 项技能。
- ZIP SHA-256：`0EF21385156BB98F94EDE6238D5046CA90C4BC743E5B51C96D96EE1D353B9C10`。
- [逐文件 manifest](lampstage-creative-expert-0.11.3.manifest.json)、[验证 JSON](lampstage-creative-expert-0.11.3.validation.json)、[摘要文件](lampstage-creative-expert-0.11.3.sha256)。
- 0.11.2 对照 SHA-256：`613AA68445BA5514C45BC110E66DB9EDBFAF4DAD455169FEE72EB38F52293655`。全部 54 个原有发布文件保持原字节。

## 变化

1. 本单明确镜头要求优先于源片机位运动和切镜；未明确覆盖时才跟随源镜头。已确认无切镜时按该要求映射源动作，不反过来删除用户要求或重复确认。
2. 完整起态定义开场人物、衣物状态、场景与姿态；未指定外观保留起态。人物图不带入无关衣着/姿态/背景；商品和终态图不把尚未发生的穿衣动作提前完成。源片提供动作、接触与时序，不继承其待替换外观。
3. 实际检查各人物、操作者手部、接触/支撑、衣物结构与开合；画外入场写明时点和随后接触。`start_state` 标签不证明起态完整，也不承诺硬首帧。缺项不自动补图、生成或擅改计划。
4. 服务端生成方向版本进入计划摘要后，旧 `review_token` 和 render 确认可能失效。先核对同一任务，不自动换 token 续跑；已建立任务按原回执恢复，不为新文案重新生成。reconcile 可能写回状态/候选，只能在工具支持、任务状态允许且已有恢复授权时使用。旧候选不自动接受，也不能说成新版提示词的效果。
5. 输入对应、HTTP 成功、时长兼容均不等于人物/服装通过。离线捕获正确不证明历史真实 POST 相同，提示词设计修正不证明历史失败根因已锁定或新视觉效果已通过。记录模板增加服装图案/结构/旧款残留检查，不保存两种 token 原值。

包内更新 10 文件：`.codebuddy-plugin/plugin.json`、`README.md`、`agents/lampstage-creative-expert.md`、`references/mcp-contract.md`、`scripts/lampstage-http.mjs`、`skills/video-generation/SKILL.md`，以及该技能下的 `references/candidate-review-recovery.md`、`infant-clothing.md`、`production-workflow.md`、`replication-review-template.md`。无新增或删除文件，其余 14 文件未变。

桥接脚本只有握手版本 0.11.2 → 0.11.3 的变化；`.mcp.json`、权限/生命周期错误解析和 Windows 路径检查逐字节未变。固定连接器 SHA-256：`06C94E293638FCBF6A1E31ACDA0CC21BB282A38BCD94FAE4064B40AE59C38408`。不新增 API 字段、工具或依赖；本包更新不部署服务端。

## 实际检查与限制

| 检查 | 结果 |
| --- | --- |
| 指引场景 | 冻结版 5 场景基线、新版 6 场景复验；明确镜头要求、参考职责、旧确认、回执恢复、视觉验收、手部/画外入场均按预期处理 |
| 独立只读复核 | 收口 reconcile 条件及模板 token 记录歧义后复核通过 |
| 验证器/证据判定 | 42/42 通过；新增 2 项 0.11.3 行为回归，旧版与未知版合同保留 |
| Expert 完整回归 | 最终 96/96 通过、0 跳过；早期 95 通过/1 旧版本断言失败，统筹同步期望后完整复验通过 |
| 视频完整命令 | 主套件 275 项：253 通过、22 既有开关跳过、0 失败；provider mock 13/13 通过 |
| 全仓类型检查 | `npm run typecheck` 退出 0 |
| 实际 ZIP 校验器 | 退出 0；24 文件的 CRC/集合/源码/manifest 字节一致；完整桥 28 工具与本地专用 2 工具均精确握手 0.11.3 |
| 文件检查 | 6 技能、64 个包内相对链接、UTF-8 与敏感模式扫描通过；54 个旧发布文件不变 |

早期失败位置：`scripts/tests/local-upload-connector-expert.test.mjs:100`，同一测试第 105 行也固定旧版本。本代理遵守仅修改 `workbuddy-expert` 的范围；统筹负责将这两处期望同步为 0.11.3，未放宽工具数量或其他断言。随后本代理在当前工作区完整重跑 96 项并全部通过，原失败日志保留。新包的两个模式和完整工具集合也由实际离线校验器独立验证。

`installed`、`online_verified`、`workbuddy_import_verified`、`remote_live_verified` 均为 false。本版未在 WorkBuddy 原生运行，也未验证修复后的真实人物/服装结果。0.11.2 的原生上传成功不能代替本版宿主验收或视频质量验收。详细执行记录见[适配审查](../validation/2026-10-18-target-appearance-adaptation.md)。
