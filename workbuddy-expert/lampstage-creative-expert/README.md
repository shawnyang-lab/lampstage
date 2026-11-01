# 创境内容创作专家

版本 `0.12.2-vrd-dev.1`，沿用 `lampstage-creative-expert` 身份。当前用途为 `private_review`，`non_distributable=true`，来源状态待逐项审阅，不能分发。实际候选内容以明确输入清单及旁置构建报告为准；历史资料不会自动进入候选。

支持商品事实梳理、电商文案、有序多参考图片、固定版本人物库，以及经审核的参考片/原创视频工作流。新视频只使用客户连接的14工具；远程服务仍可能列出历史视频工具，禁止用历史 create/prepare/render/assemble 新建作品或作故障回退。

先读[连接配置](references/connector-setup.md)和[实际工具合同](references/mcp-contract.md)。视频从[参考片工作流](skills/video-generation/references/customer-workflow.md)或[原创工作流](skills/video-generation/references/customer-original.md)开始。已有任务按[恢复流程](skills/video-generation/references/customer-recovery.md)处理。0.2.6-dev 的离线生产契约、组件记录、局部编辑和 Pilot 门禁见[导演契约](skills/video-generation/references/director-contract.md)及其配套参考；这些材料不表示已连接真实 Provider 或已完成宿主验收。

运行前提：外置 Node.js 20 或符合现有声明的兼容版本、可运行所附 Python 代码的 Python 3（本地验收版本另记）、FFmpeg 和 ffprobe。未捆绑、安装解释器或二进制；Pillow 仅用于可选联系表。缺少工具时报告具体前提，不搜索个人配置或自动安装。Python 桥使用 Windows 的 python、其他平台的 python3；仅使用已明确可用的解释器。

本地标准输入输出验证不证明 WorkBuddy 已安装、原生表单已出现、远程2K已部署或真实生成已通过。分阶段人工验收顺序：核包与清单 → 原生导入及头像显示 → 三连接表单 → 各自认证只读检查 → 实际工具发现 → 非付费本地链 → 用户另行授权真实生成、费用与画面验收。包构建完成也不代表原生安装、认证或实际生成已经验收。
