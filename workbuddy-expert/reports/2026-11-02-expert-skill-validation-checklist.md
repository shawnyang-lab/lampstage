# 专家 Skill 离线验证与最短执行清单

- 日期：2026-11-02（Asia/Shanghai）
- 核对分支：`codex/20261101-expert-source-baseline`
- 源码基线：`24a5e191822280ae585831c6cbc3da383c09f5ec`
- 用于复刻目的触碰受限 Hypit 源码：否
- 真实 Provider / WorkBuddy 在线执行：未进行
- 两条六秒旧任务：仅作为已结束诊断案例，未重试

## 当前可用状态

### 源码与合同

源码基线包含 `lampstage-creative-expert` 0.12.2-vrd-dev.1、三连接声明、客户视频桥接、14 工具合同、参考片/原创工作流、恢复和交付记录逻辑，以及离线测试。视频合同明确要求 `vrd_check_connection`、输入哈希/顺序绑定、参考片或原创模式互斥、preview/预算/素材审核、单次提交和结果 SHA/解码核验。

### WorkBuddy 本机安装

本机存在以下专家版本目录：`0.11.4`、`0.12.1-vrd-dev.1`、`0.12.2-vrd-dev.1`、`0.12.2-wb-test.1`、`0.12.5-wb-portrait.1`。目标版本 `0.12.2-vrd-dev.1` 的 `plugin.json` 版本和头像声明正确，包内 60 个文件可读，`.mcp.json` 声明了：

- `lampstage`
- `lampstage-local-upload`
- `lampstage-customer-video`

源码与已安装包的 `.codebuddy-plugin/plugin.json`、`.mcp.json`、头像、`director-contract.json`、客户工作流参考哈希一致。已安装包的 `director-contract.md` SHA 为 `d5b520fb...31af9`，源码修正版 SHA 为 `030fe978...e46fc6`；这确认文字修正尚未重新打包或安装。

### 本地 bridge dry-run

无凭据、无网络调用地启动 `lampstage-customer-stdio.mjs`，发送 MCP `initialize` 和 `tools/list`，均返回成功。返回工具数量为 14，包含：连接只读检查、媒体上传、参考片/原创准备、提交、恢复、下载、回执读取、预算/项目状态、图片尝试预留、分析查找/保存/复用评估/修订创建。这个结果证明本地桥接和合同可发现，不证明宿主原生 UI 已加载或远程连接已认证。

## 已完成的离线验证

- `python -m pytest -q` 运行客户策略、就绪、尝试次数、导演技能组和构建测试：`67 passed, 1 skipped, 282 subtests passed in 3.95s`。
- `python -m compileall -q` 覆盖构建器、客户桥接、辅助脚本、测试和导入核对脚本：通过。
- 已有离线测试覆盖：参考片/原创参数互斥、参考素材顺序和文件绑定、计划校验、预算/尝试次数门禁、提交与交付策略、失败关闭、合同/manifest 构建和宿主导入字段核对。
- `verify_vrd_host_import.py` 的历史核对为 14/15；唯一缺失是被源码提交排除的私审构建 `FILES.sha256.json`。

## 仍需真实环境才能验证

- WorkBuddy 原生导入后专家是否可见、头像是否显示、三连接表单是否出现；
- 三个连接的原生凭据状态和只读认证返回；
- 真实远程 `tools/list`、图片/人物 capability 快照和 `video_readiness.contract_version`；
- 真实参考视频上传、服务端 preview、平台 Token 预算、提交状态、下载、解码、逐段/完整审核和交付回执；
- Provider live capability、实际输出媒体合同、费用与商业验收。

这些项目都需要宿主原生凭据、用户明确 live 授权和相应 Provider 条件，当前不能由离线通过替代。

## 最短可执行验证清单

1. **核包**：校验 ZIP、manifest、`FILES.sha256.json` 和来源哈希；确认安装目标为 0.12.2-vrd-dev.1。若要采用源码文字修正，先重建新私审包，不改旧 ZIP。
2. **原生导入**：在 WorkBuddy 导入并确认专家名称、版本、头像和三连接声明。
3. **只读连接**：逐个打开原生连接配置；只执行认证只读检查，记录成功、缺失或未知，不把本地 bridge 的 `tools/list` 当成线上能力。
4. **离线参考片链**：用已脱敏的离线 fixture 生成 manifest-only 记录，核对参考视频 SHA、素材角色/顺序、segment_id、请求秒数、预算和 `network=false`、`paid_service=false`、`acceptance=unverified`。
5. **离线编排链**：只跑 prepare/计划校验和交付证据解析；确认没有产生远程 request_id、provider task 或扣费记录。
6. **进入 live 前闸门**：只有原生认证、对应模式 capability、用户授权、明确预算和回滚引用全部具备，才安排单镜头 Pilot；否则停止在 dry-run。
7. **Pilot 后验收**：单独记录上传/preview/提交/状态/下载/解码/审核/交付证据和失败原因；不要把上游成功或历史六秒任务状态写成 Lampstage 合同验收。
