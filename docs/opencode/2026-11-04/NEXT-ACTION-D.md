# D1–D4 后唯一接回动作

1. 统筹复核 `D2-EXECUTION-RESULT.md`、`D2-WORKBUDDY-HANDOFF.md`、package-check-final 和 host-discovery 日志。
2. 用户在 WorkBuddy 原生 customer MCP 入口手动加载 D2 package，先核 package/tool/guide 归属；满足前置才执行一次 prepare。
3. candidate formal policy 仍等待明确批准；在此之前不作为生产构建输入。
4. 不重传 guide、不重投 unknown、不创建预算外任务、不部署、不覆盖现用专家。
