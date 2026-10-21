# 桌面身份核心（D2A）

注入式授权码/S256、短期access、refresh家族轮换与撤销状态机。没有环境变量、全局数据库、网站cookie、供应商或默认HTTP端口；`createMemoryDesktopAuthRepository`仅供隔离测试，`createPostgresDesktopAuthRepository(client)`由宿主注入专用PrismaClient，逐行保存摘要与家族记录。

`createDesktopAuthService`要求注入仓库、可信浏览器身份解析和当前账户权限查询。浏览器context必须由未来同源/CSRF受控服务端生成，不能取自工具参数或请求体。`authorize`不接收accountId。request对象在首个await之前校验并复制。scope仅表示服务能力上限；图片批准仍须独立可信UI与服务端方案验证。

交换与refresh失败为 `invalid_grant`；access无效为 `unauthenticated`，有效access缺所需scope为 `forbidden`。外部异常被重建为固定错误，不记录原始异常或令牌。`revoke`采用 `{clientId, refreshToken}`，未知但格式有效的refresh也成功；`revokeDevice`对不存在或不属于当前浏览器账户的family幂等无变化。

使用一次code后，只有正确PKCE/redirect证明的重放会撤销原家族；错误证明不会消耗code或撤销。refresh严格单次轮换，旧access随generation失效。已使用refresh重用会永久撤销家族；撤销提交后才返回错误。Host未来必须单飞刷新，响应不确定时重新登录，不能自动再用旧refresh。所有token只允许由Host私有调用处理；renderer、LLM、工具日志不得接触。

仓库只存域隔离的SHA256令牌摘要，随机令牌使用32字节crypto熵。服务统一调用异步逐记录 `transact`；内存仓库另保留仅测试用的同步Map `transaction`，误传Promise会回滚。所有内存提交和返回均深拷贝，PG不接受Map状态。容量有界，refresh历史直到家族绝对到期才清理；family删除会级联删除消费过的code，不恢复为未消费。

PG身份事务先获取固定quota advisory锁，再读取和写入具体记录，确保跨账户全局maxRows不会并发超限。首批身份元数据事务串行是明确吞吐限制；锁等待2秒、语句5秒、事务10秒，不自动重试可能已提交的交换/刷新。数据库错误只返回固定码。缩短闲置策略允许在下一次合法刷新生效；generation不能倒退、撤销和消费不可恢复。身份解析和非数据库IO均在事务外，后续付费业务还须在自己的提交边界重新验证身份权限。

当前有PG持久适配，但仍没有实际桌面登录、HTTP路由、loopback接收器或DPAPI接线。后续系统浏览器登录和真实只读账户验证才能证明登录贯通；隔离PG测试不代表D2或商家发行完成。

具体协议、RFC来源、文件范围与验证条件见 `tasks/LAMP-AGENT-DESKTOP-D2A.md` 与 `tasks/LAMP-AGENT-DESKTOP-D2B.md`。
