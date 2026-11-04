# OpenCode 验收返工报告 R0–R7

时间：2026-11-04。返工分支：`codex/opencode-longrun-20261104`。返工起始 HEAD：`1aa8b2a4aba28aea06752dc35b828f7b8b6e581a`。最新实现 HEAD：`ec4775f`。

## 状态总表

| 阶段 | 状态 | 结果 |
|---|---|---|
| R0 | READY_FOR_REVIEW | 项目相对路径保真归档 1569 文件，解包 1569，逐项 SHA/字节 0 mismatch，路径安全 0；媒体/秘密排除有记录 |
| R1 | READY_FOR_REVIEW | 参考/原创 5–15 真实入口、legacy 4 秒只读状态、pilot/adapter 非法输入前置校验已补；专项 4/4 与 Skill 13/13 |
| R2 | READY_FOR_REVIEW | QA/evidence/evidence helper/fixture/测试依赖选择性接收；干净导出 44/44；专家全量 135 通过、1 跳过 |
| R3 | READY_FOR_REVIEW | 七文件 SHA、白名单构建输入失败证据、真实回滚 commit/镜像/收据已记录；未部署 |
| R4 | READY_FOR_REVIEW | staging manifest/ZIP、逐文件 SHA、完整 WorkBuddy 指令和冻结项目/guide/prompt 指纹已交；真实宿主仍未调用 |
| R5 | READY_FOR_REVIEW | retry@2 候选实际接入；网站专项 29/29，覆盖双模式、A3/B5、@1兼容、告警、read_error、completed+收取失败 |
| R6 | READY_FOR_REVIEW | changes.json 路径级台账、提交归属、保留/待决范围、R0恢复位置已落盘 |
| R7 | READY_FOR_REVIEW | 变化范围最终回归、报告和 NEXT-ACTION 已落盘；整体验收仍由统筹进行 |

## 最终验证

- `npm.cmd run typecheck:formal`：退出码 0。
- 网站终态/PG + retry/UI 专项：`29/29` 通过，全部隔离数据库；未连接生产。
- 专家全量：`135` 通过，`1` 跳过（Windows 符号链接权限），0 失败。
- Skill 全量：`78` 通过，0 失败。
- `npm.cmd run lint`：3 个既有错误，仍集中在 `sampler.ts`、`repository.ts`、`desktop-auth/contracts.ts`；无本轮新增 lint 错误。
- R2 干净导出：`44/44` 通过，证明 QA/evidence 依赖不依赖当前脏工作区或未跟踪 Python 路径。
- R0 解包复核：`1569/1569` 文件、逐文件 SHA/字节一致，0 unsafe path。

## 真实边界

- 未生产发布、未改 schema/迁移/生产数据、未 push、未调用供应商、未创建视频任务、未发生新费用。
- T3/真实 WorkBuddy prepare/quote/request_sha/artifact/内容审片仍未执行；接续材料已完成，下一动作见 `NEXT-ACTION.md`。
- retry@2 仍未上线；真实 worker 进程退出/重启收据尚缺，未用人工 lease 改写冒充重启。
- staging ZIP 是 candidate-only，不是当前 WorkBuddy 安装包；历史 0.12.0 manifest 用当前源验证返回 `invalid_source`，因此未冒称可安装或覆盖现有包。

## 实际提交

- `13d3b50 fix: close duration and QA evidence acceptance gaps`
- `ec4775f feat: integrate bounded retry candidate safeguards`

原有 `089f597`、`1aa8b2a` 保留。当前工作区仍有返工前未提交治理/报告/资产，未用 HEAD 代表全现场；路径级处置见 `workspace-disposition-rework.md` 和 `.codex-tmp/opencode-rework-20261104/changes.json`。

未触碰受限 Hypit 源码：否。

## 当前轮 C0–C5 增量

统筹再验收指出的容量失败结算、submit 时长旁路、过期宿主指令、运行包闭包、正式隔离构建、进程重启和逐项治理缺口已按顶部补缺单处理。详见 `C-REPORT.md` 和 `NEXT-ACTION-CURRENT.md`。

- C1 新增容量失败回归已通过：明确 `model_capacity` 在 @1/@2 disabled 下失败、退款一次、释放名额、幂等；未放宽 unknown/read_error/completed 下载失败。
- C2 submit 外部 prepared payload 时长复核已通过，非法 duration 不触发 transport。
- C3 当前完整 67 文件 candidate package 和真实批准 0.12.0 基线均已离线核验；当前 dev 版本仍 candidate-only。
- C4 formal candidate stage verify/typecheck 已通过；生产 policy 未改，candidate policy 差异待批准。两个独立 worker PID 的持久 recovery claim 回归已通过。
- C5 当前逐文件未提交清单为 188 项；敏感路径只记录路径，不读正文。根治理和历史成果继续保留原现场。
