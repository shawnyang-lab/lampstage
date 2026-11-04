# retry@2 本地实现状态（R5）

状态：`ready_for_review`，未发布。

## 已接收与验证

- 从旧候选按网站代码范围选择性接收，保留 T1 失败观测、@1 默认单次、5–15 秒和质量门；未整目录覆盖。
- 新增/接收 `retry-v2-policy.test.ts`、`retry-v2-postgres.test.ts`、`admin-retry-alerts.test.ts`、`admin-retry-alerts-ui.test.ts`。
- 真实隔离 PostgreSQL 回归覆盖参考视频和原创图片两模式、A,A,A,B,B,B,B,B、一次扣款/最终退款、告警幂等、@1 三次兼容。
- 新增 read_error 不重投/保留 permit，以及 Provider completed 后收取失败不重投/不退款回归；均已通过。
- policy/UI专项：6/6 通过；retry PostgreSQL专项：6/6 通过；网站 formal typecheck：退出码0；T1专项：17/17 通过。

## 仍未宣称的范围

- 本轮未调用真实供应商。
- 尚未用真实 worker 进程退出/重启做跨进程恢复收据；当前仅有持久 PG 状态和同一测试夹具恢复证据，不能写成真实重启已验收。
- 未执行生产构建/部署；retry@2 仍是候选，不改变线上 @1。

## 文件与下一步

当前候选增量仍在工作区，需在 R6 选择性提交前完成逐文件 SHA、依赖闭包和重启证据登记。若没有可安全启动的隔离 worker 进程入口，记录准确缺口，不用手改 lease 冒充重启。
