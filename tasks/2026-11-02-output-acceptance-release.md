[待验收]
# 输出验收放宽：目标±1秒及合理竖屏

授权：用户确认6秒接受5至7秒含边界、竖屏无需精确尺寸比例；2026-11-02统筹转交要求优先安全发布。该直接授权适用于本次隔离分支提交、生产网站与worker发布，不包含专家部署、正式生成、重投或历史写入。

## 当前有效规则

直连参考/原创输出以目标时长±1秒（含边界）及高度大于宽度验收；保留完整解码、有效文件、无冲突显示几何、SSRF、字节上限与解码资源上限。补边模式接受任意合理竖屏原片再标准化720×1280，不裁切、不改变播放速度。原始媒体和成片摘要、身份、所有权、原子存储回读仍校验。

仅7个运行文件：output-contract、production-factory、production-outputs、store、delivery、collector、media。非直连collector保持0.5秒和精确尺寸。账号池、并发、幂等、计费与重试策略不变。历史候选只离线重新判定，不改任务/账本。

旧候选acba6f8仅诊断与共享0.5常量，0ae6b47仅选片容差，不能覆盖收取和最终交付；8ba0992/081a5fc还包含未经验收的8次重试及容量提示，本次全部隔离，不合入。

## 执行记录

- 基线3a4fa77；从当前生产v2拉取12个白名单文件，确认与基线内容一致。
- 新增规则/收取测试3/3、真实FFmpeg与通用collector合计12/12、参考worker隔离PostgreSQL8/8、原创worker4/4通过。
- npm run typecheck:formal：退出0；7个修改文件next lint：退出0；git diff --check：退出0。
- npm run typecheck及npm run video:test：当前生产精简package不存在这两个脚本，未声称通过。
- 替代视频回归tsx：279项，208通过、44失败、27跳过；未修改基线同样结果且失败名称一致。全量lint3个既有无关错误（sampler prefer-const、ReadPage未使用、desktop-auth空interface）。不改既有测试制造通过。
- 备份已完成并在无网络隔离PostgreSQL恢复：108任务、2用户、21迁移。未执行schema迁移。
- 仅清理可再生Docker build cache，生产/回滚镜像保留；原工作区的专家未跟踪文件未修改。
- 独立只读审查实际spawn：gpt-6-astra/high/fork_turns=none，无阻断缺陷。补齐原创v2与真实媒体测试后准备发布。
- 证据目录：主工作区 .codex-tmp/output-acceptance-evidence-20261102。实际镜像、切换时间、健康/心跳与回滚收据在发布记录追加。
- 用于复刻目的触碰Hypit源码：否。未新增第三方依赖。
- 未创建正式任务、未调用供应商生成或重试旧任务、未改历史状态/计费；存量恢复须单独核对文件可恢复性及人工视觉验收。

- 已于北京时间2026-11-02 15:12:25–15:12:32实际切换；完整上线、回滚及存量核查见[发布记录](../docs/deployment/2026-11-02-output-acceptance-release.md)。web/worker同digest b49c1883…，双模式心跳ready；历史任务与账本未改。
