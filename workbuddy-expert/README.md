# Lampstage WorkBuddy Expert

## 产品线导航（2026-10-20 整理）

下文主要介绍 **Creative Expert**；本地视频试用使用独立的 `lampstage-local-video-trial` 产品线，已保存 **0.1.7** 归档与安装说明。两者版本、运行依赖和实际验收分别记录，不能把 0.11.4 与 0.1.7 当成同一包的先后版本。

请先看[专家版本与安装导航](releases/README.md)或[项目文档索引](../项目文档索引.md)。[本次视频复刻专题](../docs/workbuddy-video-replication/README.md)汇总成功对照、修复、内容拒收和费用；本次目标成片未通过，自动跟进保持暂停。下面的候选、历史发布和知识维护说明保留当时范围，不能代替最新终审。本次整理未修改包内文档或重打包。

## Creative Expert 候选与历史说明

当前候选为 **0.12.0**（2026-10-21，S6 供应商隐藏：去掉包内全部供应商和上游模型名，图片模型改名 `lampstage_standard` / `lampstage_hifi`），见[发布说明](releases/lampstage-creative-expert-0.12.0.release.md)。以下是上一候选 **0.11.4** 的说明：[安装包](releases/lampstage-creative-expert-0.11.4.zip)、[发布说明](releases/lampstage-creative-expert-0.11.4.release.md)、[验证记录](releases/lampstage-creative-expert-0.11.4.validation.json)。明确接收用户选定/明确复用的本地素材与本次产物；记录宿主实际观察、抽帧和裁切能力；按正式图片→端点审阅→单段视频路径验证。离线检查已通过，原生更新与图片/视频效果尚未验收。

`lampstage-creative-expert` is the WorkBuddy Expert package for creating images, recreating reference videos and producing grounded ecommerce content. It uses Lampstage's authenticated API for asset uploads, image jobs and video jobs. Product understanding and ecommerce keyword optimization run in the Expert; provider credentials and paid rendering stay server-side.

The package follows WorkBuddy's Expert manifest contract: the manifest includes a marketplace avatar, category, three tags, three quick prompts and an Agent file with YAML frontmatter. Its primary MCP dependency is the HTTPS streamable endpoint at `/api/mcp`; version 0.11.0 also declares a restricted local-upload companion using the bundled dependency-free Node bridge.

Before publishing, configure the MCP adapter with:

- `LAMPSTAGE_API_KEY` — the user's personal Lampstage API key, entered in WorkBuddy's token dialog

Each WorkBuddy user registers at `https://lampstage.com`, creates a personal key at `/account`, and binds that key to the Expert connector. The MCP endpoint forwards to the versioned `/api/v1` endpoints while the Expert keeps the user's facts and creative intent consistent across image, video and commerce outputs.

## Package and import

历史 **0.11.3**：[安装包](releases/lampstage-creative-expert-0.11.3.zip)、[发布说明](releases/lampstage-creative-expert-0.11.3.release.md)、[验证记录](releases/lampstage-creative-expert-0.11.3.validation.json)。明确目标外观/起态与参考职责、本单镜头要求优先级、操作者手部/接触核查及旧 render 确认失效后的原回执恢复。保留语义起态非硬首帧、输入和时长通过不等于视觉验收的边界。最终 Expert 96/96、验证器 42/42、类型检查、视频主套件 253 通过/22 跳过及 provider mock 13/13 通过；早期旧握手版本断言失败经统筹同步期望后完整复验通过。实际 ZIP 字节/两模式握手通过，待独立验收；未安装宿主、部署或付费生成，修复后视觉效果未验。详见[适配审查](validation/2026-10-18-target-appearance-adaptation.md)。

历史 **0.11.2**：[安装包](releases/lampstage-creative-expert-0.11.2.zip)、[发布说明](releases/lampstage-creative-expert-0.11.2.release.md)、[验证记录](releases/lampstage-creative-expert-0.11.2.validation.json)。修复 Windows 正斜杠绝对路径预检并新增安全错误原因、准确 attempt/费用记录规则。该归档及其发布时离线检查记录原样保留，见[历史修复审查](validation/2026-10-17-windows-upload-path.md)；后续原生验收与发布时记录分别追溯。

历史 **0.11.1**：[安装包](releases/lampstage-creative-expert-0.11.1.zip)、[发布说明](releases/lampstage-creative-expert-0.11.1.release.md)、[验证记录](releases/lampstage-creative-expert-0.11.1.validation.json)。已适配候选审阅的原生错误封装、两层原因、无 TTL 状态摘要及安全恢复；既有解析和原生连接配置保留。该归档及其发布时检查记录原样保留，见[历史适配审查](validation/2026-10-17-candidate-review-adaptation.md)。

历史 **0.11.0**：[安装包](releases/lampstage-creative-expert-0.11.0.zip)、[发布说明](releases/lampstage-creative-expert-0.11.0.release.md)、[验证记录](releases/lampstage-creative-expert-0.11.0.validation.json)。它保留远程 27 个工具，正式声明本地上传及认证只读检查两个工具，合计 29 个；兼容用的完整桥仍为 28 个。原生凭据表单与相对脚本路径经 WorkBuddy 5.8.3 应用代码复核；本次仅完成本地实现及离线验收，未在 WorkBuddy 安装、填写凭据或上传用户素材。详情见[本地上传接入审查](validation/2026-10-17-local-upload-review.md)。

历史 **0.10.1**：[安装包](releases/lampstage-creative-expert-0.10.1.zip)、[发布说明](releases/lampstage-creative-expert-0.10.1.release.md)、[验证记录](releases/lampstage-creative-expert-0.10.1.validation.json)。其停顿／全局／分段／`after_state` 冲突检查继续保留。后端质量能力的生产部署状态需另行核实，本地包不证明生产能力或 WorkBuddy 已安装。

已保存的 0.10.0 及更早归档保留。校验与安装分别记录；任何命令或工具被拒、输出为空、读取失败，都不能显示校验通过。原生审计中心尚未确认拒绝的具体规则或资源时，不推断整个目录无权限，不重试或换命令绕过。离线校验器不负责安装；只有在目标环境已有明确访问权限时才可使用，实际安装仍走宿主支持的导入流程。

实际取证入口与纯证据判定器的区别、参数和失败处理见[离线校验器说明](validation/offline-validator.md)；0.10 接管发现、0.10.1 修正与旧诊断摘要的归属见[审查记录](validation/2026-10-16-quality-handoff-review.md)。宿主权限拒绝的已知证据见[脱敏诊断](../docs/implementation/2026-10-16-workbuddy-sandbox-diagnosis.md)，本地校验通过不能替代宿主导入验证。

历史 0.8.0 引入有序 1–6 图输入、显式模型和 1–4 张输出、固定人物绑定及图片未知结果恢复规则；[历史包](releases/lampstage-creative-expert-0.8.0.zip)、[发布记录](releases/lampstage-creative-expert-0.8.0.release.md)与[验证记录](releases/lampstage-creative-expert-0.8.0.validation.json)仅供追溯。妈妈、宝宝、商品和场景可分别输入，无需先拼图。两模型的应用参考上限为 6，目前只声明方图 `1_1`；四／六参考 OpenLux 实际接收与效果尚未实测。使用前核对线上 `image.generate` 能力，归档不更新安装缓存或部署后端；[0.7.0 历史包](releases/lampstage-creative-expert-0.7.0.zip)也保留。

Full-output plus segment delivery, explicit user feedback and private template save/list/detail/update/reuse remain supported, with strict creation preflight and safe reference-validation errors. Generation guidance uses bounded 30–60-second checks, preserves necessary playback/action/audio review, and reserves deep matrices for specific issues. Signed media URLs remain byte-for-byte unchanged. Templates save repeated planning; second-run savings are not yet measured. Check live `video.delivery`, `video.templates` and `characters.library` capabilities before their respective flows; this archive alone does not establish API deployment. The prior [0.6.0 archive](releases/lampstage-creative-expert-0.6.0.zip) remains available.

Draft/active usage, paginated job recovery, safe selected-draft cancellation and structured lifecycle errors remain supported. Planning stays local until explicit submission creates one task; save and reuse its ID. Quota errors and uncertain responses do not trigger repeated POSTs or key switching. Lifecycle functions require server capability version 1 or the tools from the live remote server. Draft/active limits default independently to 10; only eligible never-started drafts expire after 24 hours, without deleting media. No remote draft editing or create-idempotency is claimed. Existing installations require reimport through WorkBuddy's actual import/update flow; this build does not modify an installed package or connector secrets.

The six-reference route remains: 1–6 ordered images, complete semantic segment plans, candidate review before assembly, and account-wide video scheduling up to three requests. Its bundled stdio bridge can upload an explicitly supplied absolute local file path; the remote MCP upload still accepts a public URL. The Expert requires a server advertising an enabled `video.replicate.modes.six_references` capability entry. This package does not deploy the server or prove new production video quality. The [knowledge record](../docs/knowledge/video-replication/README.md) distinguishes local implementation from the historical user-accepted sample and its remaining sleeve detail drift. The archive keeps the top-level directory and hidden `.mcp.json`; both are required for WorkBuddy to discover the connector. Local project state belongs outside the packaged source directory. To rebuild it after a source change, run:

```bash
python workbuddy-expert/package_expert.py
```

The script validates that the source directory, `plugin.json.name`, and archive prefix all use `lampstage-creative-expert`, then writes the matching SHA-256 file beside the archive.

After changing a source file, rebuild and compare the full archive entry set and each entry's bytes against the source directory. A valid ZIP checksum proves the archive's integrity, not that it contains the latest source. Record the comparison time and current digest in the release validation record. ZIP metadata includes source file timestamps, so matching source content across different environments need not produce the same archive digest.

## Maintaining replication knowledge

The [video replication knowledge base](../docs/knowledge/video-replication/README.md) keeps original research snapshots, provenance and a template for further cases outside the customer package. The distilled guide and review template live inside `skills/video-generation/references` and are loaded by the Agent and video skill. Update the guide from verified evidence, increment the manifest version, rebuild and validate the archive, then reimport or distribute the new package through the actual release channel. Existing installations do not automatically sync local edits.
