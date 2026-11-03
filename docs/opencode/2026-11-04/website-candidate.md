# 网站失败观测候选

状态：`ready_for_review`，未上线。

## 实施与接收

- 当前工作区已有网站失败观测实现，保留原认证账号、原 taskId 精确匹配、白名单原因、completed 优先、失败观测/退款/permit 原子幂等和管理员投影保护。
- 从网站所有者隔离 worktree 比较后，唯一未接收的有效增量是 `direct-terminal-observation-postgres.test.ts` 的重复结算和 completed/lease/unknown/released permit 防护回归；已选择性加入当前测试，不整目录覆盖。
- 没有发现需要替换当前七个运行文件的安全差异；当前实现继续隐藏原始供应商消息、URL 和秘密。

## 实际验证

- `npm.cmd run typecheck:formal`（`apps/web`）：退出码 0。
- `$env:ADMIN_RELEASE_FIXTURE_SCHEMA='1'; $env:ADMIN_RELEASE_FIXTURE_POOL='1'; npx.cmd tsx --test scripts/tests/admin-terminal-observation.test.ts scripts/tests/direct-terminal-observation-postgres.test.ts`：17/17 通过，隔离 embedded PostgreSQL 夹具；未连接生产数据库。

## 候选构建/发布边界

- 本轮未执行生产构建、Docker 发布、数据库迁移或生产数据操作。
- 候选发布前应从本分支可追溯 commit 构建，重新运行上述专项和 formal typecheck；回滚对象为当前生产 `20261102-duration-diagnostics-01` / runtime `142f728` 对应发布收据。
- 生产切换仍未授权、未执行；不能把本地通过写成已上线。

未触碰受限 Hypit 源码：否。
