# 返工后接续

1. 统筹复核 `REWORK-REPORT.md`、`changes.json`、两个提交和根文档混合差异。
2. WorkBuddy 从 `workbuddy-staging-instruction.md` 取完整指令，在原生入口核验认证/资产/工具；满足真实前置后仅执行一次 prepare，未满足则记录缺口，不调用替代 HTTP。
3. 网站维护负责人在独立隔离 worker 进程退出/重启夹具可用时补 retry@2 重启收据；未取得该证据前保持生产 @1。
4. 不重传 guide、不重投 unknown、不新增预算外任务、不部署本轮候选。
