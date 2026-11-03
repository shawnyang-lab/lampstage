# 工作区成果处置

更新时间：2026-11-04

## 保留并拟提交

- T1 网站失败观测专项测试增量及其现有实现：已通过 17/17 隔离回归和 formal typecheck，候选未上线。
- T2 连续 5–15 秒合同实现、行为测试和报告：已通过专家 2/2、Skill 11/11；真实宿主/Provider 仍未验收。
- T3/T4/T5 报告和断点文件：保留为可恢复证据，阻塞和限制明确。

## 保留但暂不合入

- 旧 retry-v2 worktree 的 16 个运行文件和 4 个专项测试：来源清楚但关键未知/download/restart/manifest证据不足；原路径保持不动，不复制整份 patch。
- 既有未提交网站、Skill、专家报告和测试：T0 归档已记录路径清单与 SHA，逐项按原来源保留，未做猜测删除。

## 归档

- `.codex-tmp/opencode-longrun-20261104/archive/preexisting-tracked.diff`
- `.codex-tmp/opencode-longrun-20261104/archive/preexisting-untracked.txt`
- `.codex-tmp/opencode-longrun-20261104/archive/preexisting-text-and-evidence.zip`
- 哈希记录：`.codex-tmp/opencode-longrun-20261104/archive/archive-sha256.txt`

秘密、真实环境文件、凭据值和私密授权正文未复制；仅记录配置/外部工具缺口。没有删除未知文件、媒体或客户配置，没有修改 master、远程或其他 worktree。
