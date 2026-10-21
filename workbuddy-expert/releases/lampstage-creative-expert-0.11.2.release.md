# Creative Expert 0.11.2 · Windows 上传路径修复

状态：本地实现、Expert 回归及实际 ZIP 校验完成，待项目统筹独立验收。当前共享工作区的全仓类型检查有 8 个 desktop-auth 相关错误，未记为通过。本轮没有安装宿主、真实上传、创建业务任务或付费生成。

## 文件与摘要

- [专家 ZIP](lampstage-creative-expert-0.11.2.zip)：114,154 字节，24 个文件、6 项技能。
- ZIP SHA-256：`613AA68445BA5514C45BC110E66DB9EDBFAF4DAD455169FEE72EB38F52293655`。
- [逐文件 manifest](lampstage-creative-expert-0.11.2.manifest.json)、[验证记录](lampstage-creative-expert-0.11.2.validation.json)、[摘要文件](lampstage-creative-expert-0.11.2.sha256)。
- 对照 0.11.1 SHA-256：`C5649F7C3BD6983A990EEB78C2CB76B13FF4B8B5346E7EB8DEF6815C708C4C3F`。该 ZIP 和全部 49 个原有发布文件逐字节保留。

## 修复与包内差异

Windows 原先用 `path.normalize(input) === input` 预检，合法的正斜杠绝对路径会因分隔符变换而被误拒绝。本版只在比较副本中统一分隔符，接受明确盘符或 UNC 绝对路径的正、反和混合写法；实际文件读取仍使用原输入。相对、drive-relative、root-relative、原始 dot/dotdot、重复分隔、设备命名空间、备用数据流及尾点/尾空格别名继续拒绝。

本地预检拒绝返回 `local_asset_preflight_failed`，含固定安全 `reason`、`stage:local_preflight`、`upload_attempted:false`、`retryable:false`；不泄露输入路径。完整桥与本地专用模式统一使用既有权限拒绝处理：EACCES/EPERM 停止，不自动重试、扫描、换文件或换通道。

新增 1 个文件：`scripts/local-upload-path.mjs`。更新 7 个文件：`.codebuddy-plugin/plugin.json`、`README.md`、`agents/lampstage-creative-expert.md`、`references/connector-setup.md`、`references/mcp-contract.md`、`scripts/lampstage-http.mjs`、`skills/jobs-and-assets/SKILL.md`。其余 16 个文件未变，无删除。

指引新增：泛化 `-32000` 两次不能确定权限或根因；认证与格式合规不能排除路径预检。报告分别记录工具尝试、实际发出的上传请求、生成次数和结算金额，两次失败不能缩写为一次；缺账单证据时记 `unpriced/实际账单未核实`。宿主更新后通过原生“立即测试”新会话核对实际版本，不直接操作缓存或凭据。

`.mcp.json` 与 0.11.1 完全一致，SHA-256 为 `06C94E293638FCBF6A1E31ACDA0CC21BB282A38BCD94FAE4064B40AE59C38408`；`lifecycle-errors.mjs` 也逐字节未变。注册声明仍为远程 27 加本地 2；完整兼容桥为 28。声明和本地握手不等于线上工具发现或认证。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 修复前复现 | 新增 2 项测试均按预期失败：Windows 正斜杠输入被拒、预检缺结构化字段 |
| Expert 回归 | 96/96 通过，0 跳过；原 89 项加 3 项上传行为和 4 项跨平台路径矩阵 |
| 验证器与证据判定 | 40/40 通过；原 38 项加 2 项 0.11.2 版本/范围回归 |
| 完整视频命令 | 主套件 273 项：251 通过、22 按既有开关跳过、0 失败；另 13/13 provider mock 通过 |
| Windows 文件行为 | 合成临时 MP4 的三种分隔符均上传到本地回环 mock，multipart 字节一致；路径与权限拒绝场景未发 HTTP |
| 指引消费模拟 | 基线 2 场景、新版 4 场景复核；仅离线推演，不是宿主运行 |
| 实际 ZIP | CRC、成员集合、逐文件源码/manifest 字节、版本、6 项技能、60 个包内相对链接及两模式握手通过；敏感模式扫描通过 |
| 全仓类型检查 | `npm run typecheck` 退出 2，共 8 个错误；涉及 desktop-auth 的 `.ts` import 配置、BodyInit 和测试 header 类型，详见审查记录 |

`installed`、`online_verified`、`workbuddy_import_verified`、`remote_live_verified` 均为 false。0.11.1 的原生激活或认证结果不用于声明 0.11.2 已验收。0.11.2 原生导入、新会话实际版本、本地认证和真实素材上传仍需独立验收。

本包不携带真实任务 ID、token、私有素材或生产回执；未改后端、DB、部署、宿主缓存或凭据。详见[修复审查记录](../validation/2026-10-17-windows-upload-path.md)和[离线校验器说明](../validation/offline-validator.md)。
