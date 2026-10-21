# Creative Expert 0.11.1 · 候选审阅诊断与安全恢复

状态：新包已完成离线契约、回归与实际 ZIP 校验，待项目统筹独立验收。全仓类型检查存在本次 Expert 范围外的 desktop-auth 错误，不能记为全仓检查通过。未安装 WorkBuddy、未调用真实业务写操作、未付费生成。

## 文件与摘要

- [专家 ZIP](lampstage-creative-expert-0.11.1.zip)：110,367 字节，23 个文件、6 项技能。
- ZIP SHA-256：`C5649F7C3BD6983A990EEB78C2CB76B13FF4B8B5346E7EB8DEF6815C708C4C3F`。
- [逐文件 manifest](lampstage-creative-expert-0.11.1.manifest.json)、[验证记录](lampstage-creative-expert-0.11.1.validation.json)、[摘要文件](lampstage-creative-expert-0.11.1.sha256)。
- 已验收 0.11.0 基线 SHA-256：`A56560A3A466130AA398FAD73828FB318D143DF8F9C72837AA28E9F92728E885`；旧版及其余 44 个原有发布文件逐字节保留。

## 与 0.11.0 的实际包差异

新增 1 个文件：`skills/video-generation/references/candidate-review-recovery.md`。

更新 7 个文件：`.codebuddy-plugin/plugin.json`、`README.md`、`agents/lampstage-creative-expert.md`、`references/mcp-contract.md`、`scripts/lampstage-http.mjs`、`skills/video-generation/SKILL.md`、`skills/video-generation/references/production-workflow.md`。其余 15 个文件未变，无删除。

- 包注册及桥接握手版本更新至 0.11.1；桥接程序仅版本字符串变化。
- 既有 `lifecycle-errors.mjs` reason/timing 白名单解析逐字节未变；0.10.0 已有此解析，本版不是首次实现。
- 说明原生远程 MCP 的 `result.isError/structuredContent/content[].text` 与兼容 bridge `error.data` 两条路径；传输成功不能当作业务成功。
- 区分顶层拒绝 `duration_incompatible` 与时长诊断 `duration_out_of_range`；诊断缺失时明确不确定性，不编造兼容结果或版本归因。
- 两种 token 分别用于 render 与候选审阅/合成，均为无 TTL 状态摘要；恢复旧任务读取当前摘要，不打印、不复用旧报告值。成功 review 改变状态后，合成须使用后续正常查询取得的新摘要。
- 明确合法 `review/render` 状态、4/5/6/8 秒请求枚举与小数源窗的区别；数学可剪不能替代具体剪辑的完整回放审阅与授权，不自动接受、裁剪、重试或付费生成，不增加正常轮询。

`.mcp.json` 与 0.11.0 完全一致，SHA-256 为 `06C94E293638FCBF6A1E31ACDA0CC21BB282A38BCD94FAE4064B40AE59C38408`。远程 streamable-http、原生凭据声明及本地上传两工具行为保留。没有覆盖宿主缓存或用户凭据，没有修改后端、生产部署或冻结部署清单。

## 实际验证与限制

| 检查 | 结果 |
| --- | --- |
| Expert 工具回归 | 89/89 通过，0 跳过；在原 85 项上新增 4 项 |
| 后端公开查询、native MCP、候选时长/token 契约 | 27/27 通过；含新增 4 项原生错误封装测试；使用本地真实代码与合成依赖 |
| 验证器及证据判定回归 | 38/38 通过；原 35 项保留，新增 3 项版本行为回归 |
| 视频完整命令 | 主套件 273 项：251 通过、22 按既有开关跳过、0 失败；另 13/13 provider mock 通过 |
| 指令消费模拟 | 4 个旧版场景与 6 个新版场景复核；属于离线模拟，不是宿主运行 |
| 实际 ZIP | CRC、完整成员集合、逐文件源码字节、版本、技能路径和两模式握手通过；58 个相对 Markdown 链接有效；敏感模式扫描通过 |
| 全仓类型检查 | `npm run typecheck` 退出 2，30 个错误集中在 `lib/desktop-auth/memory-repository.ts`、`lib/desktop-auth/service.ts`、`scripts/tests/desktop-auth-core.test.ts` 的 `transaction/transact` 类型不一致；本轮未修改这些文件 |

完整桥握手 28 个工具、本地上传模式精确 2 个工具。注册声明为远程 27 加本地 2，合计 29；声明不等于在线工具发现。`installed`、`online_verified`、`workbuddy_import_verified`、`remote_live_verified` 均为 false，真实上传和候选恢复亦未验。

后端已部署诊断修复的依据见[部署验证报告](../../docs/deployment/2026-10-17-candidate-review-verification.md)，不由本包离线测试证明。该报告的生产探针使用真实代码/数据库和测试鉴权上下文，也不代表 WorkBuddy 原生凭据端到端验证。原候选的任何具体剪辑、接受和后段生成仍需各自的审阅及授权。

本包不携带真实任务 ID、token、私有素材或生产运维回执。密钥仍只在支持的原生凭据表单填写，不发送到聊天。详见[适配审查记录](../validation/2026-10-17-candidate-review-adaptation.md)与[离线校验器说明](../validation/offline-validator.md)。
