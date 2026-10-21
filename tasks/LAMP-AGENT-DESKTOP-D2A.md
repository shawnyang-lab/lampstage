[待验收] LAMP-AGENT-DESKTOP-D2A：桌面身份协议核心与隔离内存验证

日期：2026-10-17。依据：用户已接受桌面总设计、CONTROL54及本轮跟进授权。主线程负责协议、实现与验收；本规格仅释放下列本地新增文件，不开放真实账号或生产服务。

## 1. 接缝核实与D2拆分

| 接缝 | 已核实的现状 | D2的实施约束 |
|---|---|---|
| 网站身份 | `lib/auth.ts` 使用 HttpOnly `lamp_session` 与 Session；API Key 是另一种长期Bearer。User目前没有 disabled 字段 | 新建短期桌面授权，浏览器身份由可信服务端端口注入，不能把cookie/API Key复制到桌面，也不能凭请求体userId授予身份 |
| 桌面存储 | D1 Windows provider支持 `kind: grant` 的读改删；Electron当前只处理focus类深链，尚无登录回调 | 后续实现系统浏览器、临时loopback接收器与Host专用令牌管理；renderer只接收状态 |
| Harness模型 | LlmAdapter是单次流式调用，支持block、tool参数片段、usage、finish、replayState；AgentLoop可能在错误后重试 | 新建稳定请求ID与流式回执协议；未知不得再次采样；保留Harness唯一AgentLoop |
| 旧模型账本 | 绑定run/turn/planDigest，输出JSON completion | 只能参考一次发送/未知占用规则，不直接当作流网关 |
| 图片创建 | `saveModelTurn` 才能创建planned AgentStep；schema要求model_turn_id；`beginSubmission`依赖该step，preparer才创建真实任务 | 确定性命令需要单独共享接缝规格与schema决策，禁止伪造模型turn；当前不改旧核心 |
| 图片授权 | ActorContext仅session/api_key/worker，审批限制session；现有幂等不足以跨新键绑定同一业务动作 | 后续显式加入桌面身份来源及稳定actionId，不能把桌面actor冒充session |

D2按可独立验收的批次推进：D2A身份状态机；D2B持久身份与真实本地登录/DPAPI；D2C流式单次模型网关；D2D确定性图片命令；D2E真实桌面→隔离PG/本地store→fake供应商闭环。后三项可在其准确规格就绪后调整顺序，但本批不提前放行。D2A通过不能称桌面已登录或D2完成。

## 2. 唯一文件负责人

- 主线程：新增 `apps/web/lib/desktop-auth/{contracts,validation,crypto,memory-repository,service,index}.ts`、`README.md`；本任务、同日D2A计划、CONTROL追加记录、`.codex-tmp/commerce-agent/desktop/d2a/**`证据。
- 独立测试子代理（另记录实际spawn）：仅新增 `apps/web/scripts/tests/desktop-auth-core.test.ts`，按已发布契约编写；不修改实现，不运行全局检查。
- 独立审查者只读。主线程统一运行测试与 `apps/web npm run typecheck`。
- 无共享业务源码放行；旧网页/Expert/三个专项、桌面D1、schema/migration/client、生产routes、包与锁文件全部冻结。本批不安装依赖，不启动数据库或应用，不读取环境/真实凭据，不做网络模型调用、付费、部署、commit/push或真实worker。

## 3. 协议与信任

服务是无默认IO的注入式核心。`authenticateBrowser(context)`只由未来经过同源/CSRF校验的服务端适配器提供；`resolveAccount(accountId)`返回当前允许scope或null。两者是可信端口，调用失败仅返回固定安全错误。不得从模型文本、工具参数或用户提交accountId构造可信browser context。本批测试只用明确合成账号。

固定clientId `lampstage-desktop`。授权请求只接受严格普通对象和白名单字段；state与S256 challenge为43字符base64url；verifier为43–128字符RFC7636字符集。redirect仅接受显式端口1–65535的字面量 `http://127.0.0.1:<port>/oauth/callback` 或 `http://[::1]:<port>/oauth/callback`；禁止userinfo、别名、查询、fragment、编码、非规范端口。允许显式80；不用URL序列化丢失端口，绑定原文精确相等。后续接收器须验证state并只监听实际操作系统分配的loopback端口。系统浏览器与loopback来自[RFC8252](https://www.rfc-editor.org/rfc/rfc8252)，S256与verifier规则来自[RFC7636](https://www.rfc-editor.org/rfc/rfc7636)。

scope固定为 `account.read`、`model.execute`、`assets.read`、`assets.write`、`images.read`、`images.propose`、`images.approve`、`images.submit`；请求必须是1–8个唯一scope，并且均在可信当前权限内。拿到 `images.approve` 不代表模型获得批准工具，未来批准仍须可信UI及服务端快照验证。未获scope不会静默升级。

code/access/refresh均由Node crypto生成32随机字节，使用不同前缀；仓库仅存带类型域的SHA256摘要。令牌通过Host私有调用返回，不写日志、UI、报告或导出。测试失败也不得打印完整合成令牌。deviceLabel只作可选显示标签，1–80字符，禁止控制字符，不作为设备身份凭据。

默认授权码120秒、access300秒、refresh闲置7天、授权家族绝对30天。可注入有界TTL供fake时钟验证。授权码固定user/client/redirect/challenge/scopes；正确交换一次原子消费，错误证明不消费。只有完整PKCE和redirect证明通过后的code重放才撤销已发家族；并发两次正确交换可能使第一份响应随即失效，此时重新登录。

refresh严格一次轮换，旧摘要保留至家族绝对到期。旧refresh重用提交家族撤销后再返回invalid_grant，不能通过事务异常回滚撤销。轮换同时使旧access generation失效。公开客户端的refresh轮换和重用检测依据[RFC9700](https://www.rfc-editor.org/rfc/rfc9700)。后续Host必须单飞刷新；丢响应或取消不能盲目重试旧refresh，不设宽限窗口，需重新登录。

每次access认证检查家族撤销/绝对与闲置到期、generation、access到期和最新账户权限；请求scope不足拒绝。账户消失或原授权scope被收回后该家族永久撤销，需要重新授权。未来付费事务仍须在自己的原子提交边界重新检查身份/权限，本核心查询不解决跨服务TOCTOU。

通过refresh撤销幂等且不泄漏未知令牌是否存在；可信浏览器可以列出自己的安全设备摘要和撤销自己的家族。返回字段只含公开familyId、标签、scope、创建/到期/撤销状态，无token或hash。撤销不依赖未过期的access。

## 4. 内存模型与错误语义

内存仓库仅用于本地协议测试，不作为生产fallback或持久适配器。一次同步事务通过串行mutex与copy-on-write实现；事务throw/thenable均回滚，返回值与提交状态深拷贝，不允许逃逸可变引用。未来PG适配必须另行规格化按行锁/条件写入的持久实现，不能直接整体读取此内存state用于生产。

有界清理：过期code/access删除；家族与历史refresh在绝对到期后删除。授权请求、交换与轮换均在插入前检查全局行数上限；每账户待交换code、活动家族有上限。上限到达固定capacity_exceeded，不驱逐尚有效授权或删除重用检测证据。

公开输入在第一个await前验证并复制，拒绝accessor、symbol、自定义prototype、未知字段、稀疏/带额外属性数组。取消在可信异步检查后与事务提交前检查；提交后响应丢失属于不确定结果，不伪造回滚。所有对外错误使用固定DesktopAuthError，不附cause或原始外部异常；本安全模块不按仓库通用建议打印原始warn，防止凭据回显。

## 5. 验收

新测试覆盖正常PKCE、错误verifier/redirect、过期、授权码重放、并发交换/刷新、严格家族撤销、账户权限收回、scope、设备归属、refresh撤销、事务回滚/引用隔离、输入变异/accessor、取消、容量/清理、固定错误与仓库不存原始令牌。统筹实际运行聚焦测试和全局typecheck，记录真实输出；不重跑D1构建。无生产HTTP入口是本批明确限制。

## 执行记录

已完成本批代码与统筹实测；主线程验收记录见CONTROL55，任务按仓库约定保留待验收标记。

- 新增7个 `lib/desktop-auth` 文件和1个测试文件，准确范围见上表；实现授权码/PKCE、短期access、refresh轮换与家族撤销、可信身份/权限端口、设备安全投影和有界内存事务。本批无旧业务/桌面/shared schema源码变更。
- 三项接缝盘点实际spawn均为 `gpt-6-sol / medium / fork_turns=none`；独立测试实际spawn同样为 `gpt-6-sol / medium / fork_turns=none`，初稿18项；协议安全审查实际spawn `gpt-6-astra / high / fork_turns=none`，仅只读，最终无可证实剩余P1/P2。主线程负责所有协议决策、实现、补充8项和最终实跑。
- 初次18项17过1失败，原因是异常测试新建的service未注入与grant一致的fake时钟，令牌先按真实日期过期，未到故意抛错端口。主线程补同一时钟，保留原错误断言，没有放宽实现。随后补容量、到期清理、权限恢复不复活、撤销/迟到刷新、非法输入与引用逃逸覆盖。
- 最终统筹实跑 `tsx --test scripts/tests/desktop-auth-core.test.ts`：**26 tests / 26 pass / 0 fail / 0 skipped / exit 0**，TAP duration_ms 528.8524；`npm run typecheck`：**退出0**。完整输出 `.codex-tmp/commerce-agent/desktop/d2a/core-tests-final.log` 和 `website-typecheck-final.log`。初跑及扩展中间记录单独保留，不替换最终证据。
- 审查中关于JS正则末尾换行的初报被审查者按ECMAScript官方规则撤回；统筹仍补实际回归，确认无m标志的现有严格正则拒绝末尾换行，不作无依据实现修改。
- 仅为本地内存协议验证：无持久PG、HTTP/CSRF宿主、系统浏览器回调或Host令牌接线，不称桌面登录/D2完成。下一批先设计持久仓库事务接缝，不能把整个内存state直接读取/锁存为生产数据库实现。
- 没有重跑未变化D1构建；未启动数据库/桌面/服务/worker、未安装依赖、未读取环境或真实凭据、未付费/生产迁移/部署/commit/push。没有为复刻目的触碰Hypit源码。无需要用户再次决定的本批本地事项。
