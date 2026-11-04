# 当前轮 C0–C5 补缺报告

时间：2026-11-04。起点：`83c4baf`；本轮实现提交 `3c9c63e`、治理/报告提交 `167f439`；仍在 `codex/opencode-longrun-20261104`，没有生产/供应商调用。

## C0

- 新普通恢复副本：`.codex-tmp/opencode-rework-20261104/c0-recovery/`
- 普通副本：1600 文件，排除预算/authorization/ledger/memory/credentials/env/private 路径；逐项恢复验证 `bad=0`。
- 已批准 source-visible 项目媒体/图片：10 文件，单独本机副本 `.codex-tmp/opencode-rework-20261104/c0-media-backup/`，逐项大小/SHA 验证通过，不入 Git。
- 原受限 budget 文件只核路径，不读取正文、不删除、不上传。

## C1

- 修复 `model_capacity` 明确失败证明在 @1 和 @2 开关关闭时被错误隔离的问题。
- 明确容量失败现在：不重投、终态 failed、释放 permit、一次退款、余额恢复；重复处理不重复退款。
- `model_overloaded` 等未分类错误仍走原通用失败路径，没有扩大容量错误白名单。
- 新增隔离 PG 回归：@1、@2 disabled、合法 task/time 证明、一次退款、释放名额、幂等；通过。C1/C2/现有终态/UI合计本次网站回归 `32/32`。
- 管理员页面合并重复“第三方任务及历史尝试”区为唯一中文区，并新增非空 attempts UI 回归。

## C2

- `LampstageAdapter.submit` 现在复核外部 prepared payload 内的 operation/duration；非法 4/16/5.5/bool/string/None 不调用 transport。
- 合法 5–15 整数和 JSON 等价数值继续允许；prepare/submit 两道入口均有覆盖；adapter/engine 专项 `14/14`。
- QA/Skill/专家既有闭包保留；C 修改文件和专项已重新跑，结果写入 checkpoint checks。

## C3

- 当前冻结输入已按真实项目事实重写接续指令：source_review complete、两段 plan review pass、validator exit0、audio unknown/本次非必需。
- 新指令文件：`docs/opencode/2026-11-04/staging/workbuddy-instruction.txt`，SHA256 `69bef9a7587147d5ed24e0d821dbdac98907ba49bd69648061f35309f4c2763d`。
- 已验证历史批准包 0.12.0 archive 离线 `verified/installed=false/online_verified=false`。
- 使用现有 `package_expert.py` 生成完整 67 文件当前 candidate staging；SHA `53413fb3715746d42e751ec35b2cdf4c8a056ecb044b289bea1959a0a7b8c3ca`。
- 现有发行验证器只允许历史到 0.12.0，对当前 dev 版本返回 `invalid_expected_version`；保持 candidate-only，不覆盖现用专家。

## C4

- 正式候选 policy 仍不修改；识别到旧 policy 的 stale route `apps/web/app/api/v1/video-calls/[id]/output/route.ts`。
- 在独立 source copy 中移除 stale 路径并按 formal graph 补齐当前闭包，stage 输出 `ready/candidateOnly=true/files=375`。
- formal verify：ready；隔离 formal typecheck：passed，TypeScript 5.9.3，diagnostics=[]。
- 未运行 Linux npm/Prisma/Next build；未复制生产 env、未伪造 policy、未部署。候选 policy 差异需要批准后才能作为正式构建输入。
- 新增隔离 worker 子进程回归：第一个 PID claim 持久 `nextAttemptAt` 后退出，第二个 PID 在 lease/时间到期后恢复 claim；embedded PG，retry 子测试 `9/9` 通过。

## C5

- 当前未提交/未跟踪状态逐文件展开清单：`.codex-tmp/opencode-rework-20261104/logs/c5-unsubmitted-manifest.json`，176 个文件项；敏感路径仅记录路径，不读内容。
- 状态、提交和唯一下一步由本报告、`NEXT-ACTION-CURRENT.md`、C0–C4 日志和新 checkpoint 统一维护。
- 返工前历史成果保留原路径；不使用 `git add .`、不删除未知成果、不覆盖现用专家。

## 当前验证边界

- 已发生本地合成/隔离验证；未调用供应商、未创建真实视频任务、未产生新费用。
- 未生产发布、未改生产 schema/迁移/数据、未 push。
- 真实 WorkBuddy prepare、quote、request_sha、artifact 和用户内容审片仍需用户后续手动发送的宿主指令；本地指令已更新，不再发送过期版本。

未触碰受限 Hypit 源码：否。
