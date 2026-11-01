---
name: video-generation
description: Use for reviewed customer reference-video or original-product video workflows, recovery and independent revisions.
---

# 客户视频工作流

参考片读[从参考片到成片](references/customer-workflow.md)，没有参考片读[原创制作](references/customer-original.md)。候选和完整片读[审核与交付](references/customer-review.md)，异常读[原请求恢复](references/customer-recovery.md)，素材/方案变化读[独立修订](references/customer-revision.md)。

新视频唯一制作入口是客户14工具，见[工具合同](../../references/mcp-contract.md)。远程服务可能仍暴露历史视频名称，但历史 create/prepare/render/assemble 一律不能新建作品或充当失败回退；已有旧ID只按实际合同安全读取/回收。

先有真实观察或已认证档案核验，再绑定本次计划、素材、提示词和明确预算。工具只校验材料，不自动完成语义理解。original_script 使用恰好3张已审核图片，reference_analysis 使用已绑定动作素材；两者均只提交一次，保留原请求ID，核对安全回执，再做本地逐段与完整剪辑审核。子项目不继承父预算或QA。

可选 `delivery_policy: "bounded_retry@1"` 仅在用户明确授权最多3次上游视频尝试、且本地预算至少剩余3个 `video_attempts` 名额时使用。它只允许服务器在规定失败状态下内部重试；客户工具仍只提交一次，未知结果按原请求ID恢复，绝不再次 create。省略字段保持单次上游尝试。

## 0.2.6-dev 离线生产契约

本 Skill 现在同时承载一组独立的离线生产契约，入口见[导演契约](references/director-contract.md)。开始任何新项目或修订前，先按[组件记录](references/component-records.md)保存可复用的 Script、Caption、Audio、Graphic、Effect、B-roll 或其他语义组件，记录输入/输出哈希、权利、来源、限制和依赖。组件版本不可变；变体必须列出 `changed` 与 `locked`，影响范围命中锁定组件时停止。

需要局部修复时，只能先生成[局部编辑计划](references/local-edit-plans.md)。计划描述父子版本、时间范围、上下文帧、归一化区域、遮罩状态、跟踪状态、商品保护、音频策略和片段哈希；它是纯数据计划，不执行像素编辑、跟踪、遮罩、渲染或 Provider 调用。

正式尝试前先做[单镜头 Pilot preflight](references/pilot-preflight.md)：只挑最高风险镜头，核输入、权利、预算、不可变父版本、停止条件、Provider capability 和 request hash。离线或 dry-run 的结果必须明确 `network=false`、`paid_service=false`、`acceptance=unverified`；只有宿主原生凭据、明确用户授权、已验证 Provider capability 和完整回滚引用同时满足时，才可进入 live 闸门。

WorkBuddy 安装、连接和真实复刻仍按[宿主 readiness](references/workbuddy-readiness.md)逐项取证。包内 contract 只证明离线声明和门禁，不证明宿主已安装、原生凭据表单已通过、Provider 已在线或成片已被接受。
