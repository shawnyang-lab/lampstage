# retry@2 与持久告警候选

状态：`blocked`，保留候选隔离，未接入当前工作区、未上线。

## 证据

候选位于旧工作区 `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp/.codex-tmp/retry-v2-20261102`，HEAD `142f7280aaf0ff7984d27c70727e327cdcf9a061`，当前有 16 个运行文件修改和 4 个专项测试未提交。当前工作区没有同名 retry 专项文件，不能把候选目录当作已集成代码。

已有审查确认 A→B、双输入模式、一次扣款/最终一次退款、持久告警幂等和 UI 有较强隔离证据；但以下关键边界没有完整证据：

- `submission_unknown`、`read_error`、未知状态在 direct PostgreSQL 链路中的不重投和原 taskId GET-only 恢复；
- Provider completed 但 collector/download 失败时不重投、不误退款；
- 真实 worker 进程退出/重启后的持久 `nextAttemptAt` 恢复；
- 真实 30/120 秒退避和开关关闭门禁；
- 当前工作区可追溯 manifest/release receipt。

## 处理

没有使用真实供应商补测，也没有盲目把旧未提交快照或整份 patch 覆盖 T1/T2。解除条件是：在当前分支三方比较后选择性集成实现和专项测试，补齐上述隔离证据、文件 SHA、构建收据及重启夹具；之后才可交网站维护负责人评审。当前生产继续保持原 @1 策略。

未触碰受限 Hypit 源码：否。
