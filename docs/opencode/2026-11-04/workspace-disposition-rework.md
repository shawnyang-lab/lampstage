# 返工成果逐项处置（R6）

更新时间：2026-11-04。返工起始 HEAD：`1aa8b2a`。

## 本轮本地提交

| 提交 | 内容 | 验证 |
|---|---|---|
| `13d3b50` | R1 原创/legacy/Skill 入口合同与 R2 QA/evidence 依赖闭包 | 专家/Skill相关专项、干净 R2 导出 44/44 |
| `ec4775f` | R5 retry@2 候选实现、持久告警、UI 和隔离 PG 回归 | 网站专项合计 29/29、formal typecheck |

## 保留候选/归档

- R3/R4 报告和 staging：`docs/opencode/2026-11-04/` 与 `.codex-tmp/opencode-rework-20261104/r4-staging/`；candidate-only，不是安装包或生产产物。
- retry@2 真实 worker 进程退出/重启收据尚缺；不把 `reclaim()` 或同一进程重入写成重启通过。该缺口保留在 `retry-v2-implementation.md`。
- 源可见项目与媒体：原路径保留；R0 归档只收非媒体文本/JSON/Python 证据，媒体不进 Git、不复制进归档。
- 旧 `.codex-tmp/opencode-longrun-20261104/`、统筹验收日志和旧扁平 ZIP 均保留，不删除、不覆盖。

## 既有未提交现场

R0 前已存在的根治理文档、交接记录、Skill 交付物、专家报告和 ignored source-visible 文件继续按原路径保留；本轮不把它们笼统写成“已处理”。逐项路径、初始/最终 SHA、任务和提交归属见 `.codex-tmp/opencode-rework-20261104/changes.json`；R0 路径保真恢复清单见 `archive/manifest.json`。

## 未提交且待统筹复核

- 根 `AGENTS.md`、`DECISIONS.md`、`HANDOFF.md`、`docs/STATUS.md`、`docs/THREAD-COORDINATION.md` 及既有跨目录文档仍含返工前混合现场；本轮仅追加事实，未强行将全部历史成果提交。
- 旧 reports/tasks 和 `video-production-director/docs/` 的既有未跟踪成果不删除；它们的来源清楚但不全部属于本轮 R1–R5 提交闭包。
- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py` 与 source-visible 项目证据保留原路径；没有把本地素材或私密授权提交进本轮 commit。

未读取/复制凭据、env、私密授权正文、旧账本/memory；未触碰受限 Hypit。
