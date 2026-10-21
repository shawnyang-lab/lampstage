# Lampstage D2B1持久身份验证

日期：2026-10-17。**身份协议已接入真实隔离PostgreSQL，最终三文件测试统计51项全部通过；实际桌面登录仍待B2。**

## 本批变化

身份服务从全局Map事务改为异步逐记录端口，保留一个授权状态机；内存实现继续验证原26项协议，PG通过注入PrismaClient操作四张专用表，保存code/access/refresh摘要和授权家族。新增records、postgres-repository及PG测试；主线程修改核心/内存适配、schema与一份新增迁移，没有复制内存状态入数据库，也没有生成新客户端。

新表与User关联，家族删除时级联删除已消费code及token，避免已消费code恢复。冲突写入不能改账号/PKCE等身份绑定，也不能让已用refresh、撤销或generation恢复。所有身份事务先获取quota advisory锁，再读取/写入具体记录，以保证跨账户全局容量；当前串行身份元数据事务是明确吞吐限制。

## 验证与修正

| 统筹实跑 | 结果 |
|---|---|
| 原身份内存测试 | 26通过，行为断言保留 |
| 新隔离PG专项 | 13个子用例及1个父用例通过 |
| 既有agent-core隔离PG兼容 | 10个子用例及1个父用例通过 |
| 三文件串行合计（Node统计） | 51通过、0失败、0跳过、退出0；29.157826秒 |
| 网站全局typecheck | 退出0 |
| Prisma离线schema validate | 退出0，明确跳过环境文件加载 |

日志在 `.codex-tmp/commerce-agent/desktop/d2b/acceptance-tests-final.log`、`website-typecheck-final.log`、`schema-validation.log`，源码/测试/schema/迁移及证据哈希在 `acceptance-manifest.json`。

PG验证涵盖双client交换与刷新竞争、错误证明不消费、重用撤销提交、服务重建、scope和设备隔离、全局及账户容量、锁超时、实际SQL写入后取消回滚、摘要存储、User级联及家族早于code到期。独立审查发现PG曾额外限制闲置期只能增加；主线程先实跑缩短策略的失败回归，再删除该条件。最终同一回归通过，generation和撤销约束保留。审查最终无剩余可证实P1/P2。

schema验证使用本批目录内的副本与显式配置，仅替换两处env声明为不可连接的loopback字面地址，不加载真实环境或连接数据库；CLI实际确认跳过环境加载，配置边界依据[Prisma v6官方说明](https://www.prisma.io/docs/orm/v6/reference/prisma-config-reference)。测试使用已有生成client，其relativeEnvPaths未指向环境文件；未执行generate。

最终审计确认本批/非预期PG目录0、相关postgres进程0。历史 `lamp-agent-pg-adG8r9` 保持原样；它创建于前一天且已在此前记录为保留，未当作本批遗留删除。初始全目录审计和最终分类审计都保留在证据目录。

## 分工与边界

Host/PG两项盘点、PG适配和PG测试实际spawn均为 `gpt-6-sol / medium / fork_turns=none`；各写入任务只有一个独立新文件。安全审查实际 `gpt-6-astra / high / fork_turns=none`，仅只读。主线程保持配置模型，负责协议、共享文件、缺陷修复与所有实际验证。

本批没有HTTP/CSRF宿主、系统浏览器loopback、Host单飞刷新、DPAPI grant接线或可信登录UI。下一步先补这些B2接口与共享文件准确规格，再继续本地贯通。D1未变构建没有重跑，原网页业务/Expert/三专项未改，无真实付费、生产迁移、部署、commit/push、真实worker或Hypit源码读取。整个D2与商家产品仍未完成。
