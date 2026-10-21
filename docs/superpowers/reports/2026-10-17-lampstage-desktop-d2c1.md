# D2C1 单次请求账本本地验收（2026-10-17）

D2C1 的可信请求账本、一次发送权和回执计量已通过纯本地验收。D2C 的流式网关仍未贯通，D2 和商家安装产品继续进行。准确规格为 `tasks/LAMP-AGENT-DESKTOP-D2C.md`；该任务整体保持执行中。

## 本次交付

网关使用独立 operation/key 和可信 `model.execute` 身份，不复用旧 run/turn 或伪造 session actor。账户 policy 由私有服务端仓库预置；同一账户一次只允许一个未结清请求。新请求原子占用次数与 token 预留，发送权只能领取一次；响应丢失、取消、unknown 和重入均不能重新取得发送权。

回执仅凭服务端私有 handle 写入，仓库只存其摘要。原会话撤销后仍可补记迟到事实；实际 usage 按 input/cacheRead/cacheWrite 相加，output 独立计量。缺 usage 或 unknown 保留占用，真实 overage 写入并阻止继续请求。重复回执幂等，终态冲突拒绝。安全查询没有 token、请求正文、账户、key 或 handle。

入站采用精确字段、有界 JSON 与首个 await 前快照；拒绝 getter、Proxy 等可执行对象。内存仓库只是测试实现，账户范围逐记录事务端口可供下一阶段持久 adapter 使用。全局串行内存事务与整体副本不是生产数据库架构。

新增实现仅四个 `apps/web/lib/desktop-model/` TypeScript 文件，专项测试一个文件。身份、Harness、旧 Agent、Prisma、依赖、生产入口均未改。此阶段没有真正调用 provider，未声称完成流式语义、HTTP、持久模型账本或桌面接线。

## 实际验证与修正

| 验证 | 执行者 | 实际结果 |
|---|---|---|
| 新 Proxy 回归修复前 | 主线程 | 退出 1，实际 trap 3 次，期望 0 |
| C1 全部专项最终运行 | 主线程 | 22/22，失败 0，跳过 0，退出 0，464.8509ms |
| 网站 `npm run typecheck` | 主线程 | 退出 0 |
| 规格及实现独立安全复核 | `gpt-6-astra / high / fork_turns=none` 实际 spawn | 唯一 P2 已复核关闭，无剩余可证实 P1/P2；非独立实跑全部测试 |

首次独立测试发现 expiry 误用 1e9 token 上限，修正后继续测试。主线程还修复跨账户 UUID/key 被错误设为全局唯一、字节校验前分配、排队对象突变与事务外引用。新测试有错误 handle 格式、policy setter 不可换 budget、rollback 在刻意 throw 前先触发唯一约束三处 fixture 错误，已按冻结契约修正；不是删掉产品失败断言。

两项前置只读盘点、validation/memory 实现和专项测试均以实际 `gpt-6-sol / medium / fork_turns=none` spawn 委派。主线程编写契约与 service、处理关键修正并完成最终检查。子任务此前 11/17 项阶段结果与最终 22 项有重叠，不能相加为独立通过总数。

日志及最终文件 SHA256/字节清单位于 `.codex-tmp/commerce-agent/desktop/d2c/`，主证据为 `acceptance-manifest.json`。测试使用合成身份与数据，不含真实 token/key。

## 后续边界

下一阶段先发布 C2 的准确 PG 逐记录实现、授权与 policy 装配、一次发送/事件回执原子顺序、HTTP NDJSON 恢复及生命周期规格，再实现固定 fake provider。C3 另释放 Host broker、scope、identity lease、持久 journal、adapter 和 Electron 验证所需共享文件。现有 B2 只有 account.read，不能据此执行模型。

缺 usage/unknown 没有管理员强制清理或自动重采样入口；C2 须持久保存和显式恢复事实。真实模型的定价、金额上限、tokenizer 与付费权限尚未批准。确定性云图片命令层另立规格，Harness 始终为唯一 AgentLoop。

没有新增 DB、浏览器或应用进程，没有执行真实费用、生产迁移、部署、commit/push、真实 worker 或读取凭据；没有访问 Hypit 受限源码。历史保留目录未操作。未重跑未改变的 D1/B1/B2 构建或测试。无需用户进行新的常规本地授权。

清理例外：证据目录初次使用相对路径多上一层，误建仓库外 `C:/Users/boss0/Desktop/05-项目文件夹/网站制作/.codex-tmp/commerce-agent/desktop/d2c` 空目录。后续证据已写入仓库内正确目录。删除该空叶目录的命令被自动审批拒绝，原因 `blocked by policy`；目录保留，已告知用户，未绕过或改工具重试。
