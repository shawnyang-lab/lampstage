# 候选审阅诊断部署与恢复检查

2026-10-17 18:59:52（北京时间）部署完成；19:02:04 独立只读复核通过。发布标识：20261017-candidate-review-01。冻结 manifest 保留打包时的 prepared_not_deployed 字段；本回执记录其后的实际部署状态，不改动冻结清单的字节或哈希。

## 部署结果

web 与 worker 同时运行镜像 sha256:a6b42baa1671198f62dbde6b10f41fd656bdefe6458e014a4807013604e022b8。公开 GET 和 MCP get_job 均已提供 candidate_timing；review API 与远端 MCP 返回安全 reason、segment_index、timing。

部署前，在旧运行容器中使用真实任务数据复现：令牌匹配，未剪辑接受返回 400 invalid_candidate_review，中文原因为“审阅剪辑后的动作时长无法在 15% 变速内合成，请重新核对片段。”；旧 GET/MCP 查询没有时长诊断，旧 MCP 未透传原因。部署后同一任务明确返回 duration_incompatible，查询与拒绝体中的时长依据一致。

这收敛了当前运行版本与根因；不冒充历史三次请求的原始日志。诊断检查在真实容器执行真实 GET/review 路由和 MCP dispatcher，读取真实数据库，但使用固定测试鉴权上下文、READ ONLY 事务、阻断业务写方法、关闭签名 URL 生成和调用日志写入。没有使用或创建真实用户密钥，不声称 WorkBuddy 原生连接器的带密钥端到端验证。

## 原任务与可恢复条件

原任务 cmvao06jg000moa0j9advgue2 保持 review/render、revision 14，1 个候选、0 个接受结果；候选与尾帧保留，第 1、2 段没有生成，完整成片尚未生成。

| 项目 | 真实读数 |
|---|---|
| 源动作窗口 | 3.711 秒 |
| 请求时长 | 4 秒 |
| 候选记录 | 4.458333 秒，107 帧 / 24fps |
| 交付窗口 | 3.7 秒，111 帧 / 30fps |
| 允许保留范围 | 3.2269565217391305 至 4.255 秒 |
| 当前时长比值 | 1.2049548648648647，超过 1.15 |
| 未剪辑接受 | 400，duration_incompatible |
| trim_start=0.21 的纯函数检查 | 兼容，未持久化 |

已读取原片第 0 段和原候选，原候选下载后的 SHA-256 与数据库一致。采用已部署的合成算法，制作仅本地的 0.21 秒剪辑交付预览；实测 720×1280、30fps、111 帧、3.7 秒，完整解码通过。没有生成新素材或向上游提交任务。

开头帧序列中已经存在人物与婴儿动作，不能将其直接认定为静止冗余。需用户完整回放确认具体剪辑不损失必要动作后，才可考虑接受现有第 0 段。技术可合成不能代替视觉验收；若开头不可删，不提高阈值或自动剪辑绕过规则。即使接受第 0 段，也不自动启动后两段生成。

对照材料：[回放页](../../.codex-tmp/candidate-review-recovery-20261017/review.html)、[原候选](../../.codex-tmp/candidate-review-recovery-20261017/candidate-original.mp4)、[剪辑交付预览](../../.codex-tmp/candidate-review-recovery-20261017/delivery-preview/six-output.mp4)。私人媒体与预览不在部署包中。

## 实际保护与验证

- 新包 25 文件：19 更新、6 新增。保留旧质量包 23 项，补入公开 GET 与查询回归；保留 340 项父基线，目标 365 项，不带入其他本地开发。
- 部署前服务器 359 项源码、web/worker 各 357 项运行源码与已接受 video-close 基线一致；新镜像及新容器各 363 项应用源码无哈希差异。
- 源码备份 19 项；数据库 custom dump 175,923 字节，目录与完整解码验证通过，只留服务器受限目录。没有迁移、环境变更或数据库恢复。
- 隔离构建继承父基线元数据；构建期间生产源码和运行服务不变。服务器 Next 生产构建退出 0，磁盘未触停止线，发布后占用 79%、余量约 12.4 GiB。
- 维护窗口约 20 秒。先停止并排空旧 web，再复核空闲并停止 worker，旧进程全部退出，无 SIGKILL。新 worker ready 后启动 loopback web，完成原任务与业务核验后恢复公网；db/edge 不变。
- 回滚脚本经复审修正：先阻断并排空 web，再核对空闲及业务指纹；已有新业务写入则不自动回旧镜像，不回滚数据库。
- 上线前业务指纹不变；19:02:04 再次核对仍与发布前一致。原任务完整行指纹未变，11 个 permit 均 released，lease=0，没有新增生成结果。
- 首页、账号、health、capabilities 为 200；health ready；匿名 me 为 401、private/no-store。本机外部 HTTP 也验证 health/capabilities 200。
- 新 worker 的 image/video/sixref 心跳均 ready，两个应用容器 restart_count=0；发布后 uncaughtException、unhandledRejection、PrismaClientKnownRequestError、fatal 标记计数均为 0。
- 本地类型检查退出 0；完整视频主套件 265 项：243 通过、22 跳过、0 失败，provider mock 13/13。显式启用媒体/worker 回归 13/13、无跳过；限定 ESLint 通过。

## 归档与范围

- manifest SHA-256：7fbb66a7902b5992c7b92fdab3ca688ad230239a83286072336740aef916b37d。
- bundle SHA-256：2360530d44e7eb4bd8ca28bd7fe602e47c41b111f48ad1fa537f5e4c77f263d4。
- 数据库备份 SHA-256：f3f501eba205fcbac8f1b7680e9bf286e4cf5622c65ca9eb266509f5ebaf68c1。
- 发布包、脚本、日志及结构化证据：.codex-tmp/candidate-review-release-20261017；主要回执为 production-result.json、postflight.json、local-verification.json、package-verification.json。
- 服务端备份与日志：/srv/lampstage/releases/20261017-candidate-review-01/。
- 实际 spawn 参数：candidate_release_code_review 与 candidate_deploy_runbook_audit 均为 gpt-6-sol / medium / fork_turns=none，只读复审；主代理执行冻结、脚本修正、部署、检查和验收。

本轮付费生成请求 0，生产任务写入 0；没有自动接受、剪辑、关闭或重建，没有 commit/push、修改 Expert 安装包或原 WorkBuddy 报告。没有新依赖或为复刻目的读取 Hypit 源码，没有读取或打印凭据原值。后续 WorkBuddy 操作须先重新 get_job 读取当前摘要和诊断。
