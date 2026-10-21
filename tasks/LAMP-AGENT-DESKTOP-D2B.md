[待验收] LAMP-AGENT-DESKTOP-D2B：持久身份与桌面登录接线

日期：2026-10-17。依据CONTROL55及用户本轮跟进授权。D2A内存协议已验收；本规格先释放B1持久仓库。B2的HTTP/Host共享文件须根据B1冻结版本补精确协议后再放行，不能用持久仓库单项冒充桌面登录完成。

## 1. 已核实的接缝与顺序

现有 `DesktopAuthRepository.transaction(MapState)` 是测试模型，不能映射为数据库整表读写。新仓库提供异步逐记录事务接口，服务仍保留一个授权状态机；内存实现继续跑原26项行为，PG实现操作4张独立表。PrismaClient由调用者注入，仅用参数化原始SQL，无需生成客户端或读取全局db/env。

现有User.id为String，删除会cascade关联会话，只有role字段、没有disabled；不得据role臆造桌面scope。账号/权限继续由可信解析端口提供。D2B1隔离测试真实建User并查询其存在，但权限是显式合成策略。

后续B2 Host通过 `ctx.credentials.readRecord/modifyRecord/deleteRecord` 使用独占 `kind: grant` 记录；Windows provider已有跨进程写锁。renderer可访问Host owner RPC，Host/Origin检查不等于账户身份，故所有renderer可达入口只返回登录状态和操作结果。不能把token放入RPC/Fetch响应或复用旧平台授权结果。

Electron现有 `shell.openExternal` 在离线模式被跳过；未来新增专用受限登录意图接线，不恢复旧官方账号watch。临时loopback receiver单独监听127.0.0.1的OS端口，不把code挂到共享Host WebServer。Host生成state/verifier，验证唯一callback后关闭listener，code交换与refresh仅走Host私有transport。刷新按家族单飞；持久记录刷新前置不确定标记，丢响应/重启不能重试旧refresh，必须重新授权。登出与账号epoch阻止迟到响应覆盖新身份。

B2候选新增包 `apps/desktop-harness/packages/lampstage/desktop-auth/`；将涉及 bundle `cordis.patch.yml`、bundle `package.json`、根 `tsconfig.base.json`、Electron `apps/desktop/src/main.ts` 和必要锁文件。本批仅盘点，**B1不释放这些文件**。HTTP将为独立注入式本地宿主，明确同源/CSRF、固定callback、体积/超时/来源限制、无token日志；fake浏览器身份必须明确标注并限制loopback，不能伪装真实账户登录。正式网站登录适配与真实云端部署不在本批。

## 2. B1准确文件范围与唯一负责人

- 主线程：修改 `apps/web/lib/desktop-auth/{contracts,memory-repository,service,index}.ts` 与 README；新增 `records.ts`；为接口适配修改原26项测试中的仓库故障夹具，保留行为断言；本任务/计划/报告/CONTROL与 `.codex-tmp/commerce-agent/desktop/d2b/**`。
- 主线程唯一拥有 `apps/web/prisma/schema.prisma`：只给User增加2个反向关系并追加4个desktop-auth模型；新增唯一迁移 `apps/web/prisma/migrations/20261017130000_desktop_auth/migration.sql`。不改变旧表列或旧迁移，不generate，不运行生产migrate。此为本规格明确的schema授权。
- PG适配子代理：仅新增 `apps/web/lib/desktop-auth/postgres-repository.ts`；按已发布records契约实现，无自行架构或schema修改。
- PG测试子代理：仅新增 `apps/web/scripts/tests/desktop-auth-postgres.test.ts`，不修改helper或旧测试。只有主线程统一执行DB测试/全局检查，避免共享状态争用。
- 独立安全审查只读。旧业务/三个专项、D1桌面、Expert、生产routes、包/锁、环境与部署继续冻结；不引入依赖或默认联网。无真实费用/账号、生产迁移/worker、commit/push或Hypit源码访问。

## 3. 逐记录事务与并发

`DesktopAuthRecordTransaction`提供get/put code/family/refresh/access、deleteCode、listFamilies(accountId)、pending/active/total计数及prune(now)。get返回独立记录；修改必须显式put。`DesktopAuthRepository.transact(async callback)`只包数据库工作和纯同步策略，不在事务内执行浏览器身份解析、权限网络调用、文件IO或真实provider。

内存repo增加上述生产形状的接口，保留测试专用 `.transaction(MapState)` 调试入口及原同步/Promise回滚语义，供原测试继续验证。PG不实现这个debug入口，也不接受/返回全局Map。

当前策略有跨账户全局maxRows。因此PG所有身份事务先获取固定命名空间的事务级advisory锁 `(1818325863, 1684370288)`，再按需要查询具体code/family/token行（FOR UPDATE），最后计数/清理/写入并提交。该全局锁只保护有界身份元数据，确保跨账户容量原子性；它不是全表复制或JSON状态持久化。首批接受身份事务串行这一明确吞吐限制，后续生产容量评估再决定分区配额，不在未验证时悄悄取消全局上限。无其他模块可直接写新表。

固定Postgres lock_timeout 2s、statement_timeout 5s、Prisma transaction timeout 10s/maxWait 5s；等待失败只返回storage_unavailable，不自动重试可能已提交的code/refresh。数据库异常和参数不可写console或外露。每个服务事务保留提交前AbortSignal检查，取消后必须等待实际事务结束；已提交丢响应仍按授权协议不确定处理。

put是仅按主键更新该行的参数化upsert；事务获取全局锁后再读写，更新不绕过当前family/generation/used检查。revoke返回failure值提交后再抛错，继续保留D2A语义。读到的使用者账户标识来自服务端摘要映射，外部请求体无任意userId权限。

## 4. 数据库模型

四表 `DesktopAuthCode`、`DesktopAuthFamily`、`DesktopAuthRefresh`、`DesktopAuthAccess`。列采用contracts记录中的camelCase字段，code/family的accountId指向User.id；token仅存64字符SHA摘要。time列为BigInt毫秒（0到JS安全整数），generation为正Int，scopes为text数组。

code consumedFamilyId是可空FK，指向family，删除family时**Cascade删除code**，不能SetNull使已消费code复活。family→refresh/access均Cascade，User删除code/family也Cascade。索引包括账号/到期、code到期、family绝对到期、token familyId与access到期。约束校验摘要、generation、timestamp、scope集合和数组长度/唯一性；跨账户关联由服务创建并在事务持有锁时维护，数据库FK保证目标存在。

code/family冲突更新不能悄悄改变accountId、PKCE/redirect/scopes/创建/绝对到期等身份绑定；adapter须在upsert冲突中只更新合法可变字段：code consumedFamilyId；family idleExpiresAt/generation/revokedAt；refresh used；access无更新。发生异常冲突固定storage_unavailable。

清理：过期code/access可删除；family只有绝对到期才删除并级联其历史refresh/access/code。闲置/撤销/已用refresh仍保留至绝对期，以检测重用。删除顺序与同事务计数确保容量一致。

## 5. B1验收

原26项行为全部保留（新接口故障夹具仅适配签名）。PG专项从原helper新建临时loopback实例，按排序应用全部已有迁移与新迁移，两个独立PrismaClient模拟多进程竞争和重建。至少验证：正确/错误PKCE、code重放与并发、refresh并发/重用撤销提交、重建后访问、旧access失效、账户权限/设备归属、全局与账户容量竞争、超时/取消回滚、到期保留与User删除级联。检查只有摘要持久化，错误不泄漏参数。

主线程串行运行专项与必要受影响代表性PG回归，然后apps/web全局typecheck；schema使用不读取真实env的离线配置校验。不重跑未变化D1构建。结束检查临时PG目录/相关进程归零并保存日志与哈希。B1完成仅说明持久身份协议通过；B2实际桌面登录、流式模型网关和图片命令仍待实施。

## 执行记录

B1已完成并由主线程验收。后续B2已按独立`LAMP-AGENT-DESKTOP-D2B2.md`释放准确范围并完成本地集成验收；下列B1记录为当时快照，最新B2状态见末尾。

- 主线程发布records逐记录异步事务，重构同一个service及内存适配；原26项行为断言保持，仅仓库故障夹具由transaction改为transact。追加4个schema模型、User的2个反向关系和独立迁移，没有生成客户端或改旧迁移。
- 两项只读盘点及PG适配/测试子代理的实际spawn均为 `gpt-6-sol / medium / fork_turns=none`；适配、测试各自只有一个新文件且无数据库执行权限。独立持久性审查实际 `gpt-6-astra / high / fork_turns=none`，仅只读；主线程统一验证和接管冻结后的修正。
- 审查发现PG额外要求idleExpiresAt单调，合法缩短闲置策略会失败；统筹先新增实际PG回归，确认 `storage_unavailable` 红灯，再删除该额外条件，保留generation与撤销护栏。另补实际写code后abort回滚、非法upsert不可复活、family先到期级联删除code，共4个子场景。最终只读复核确认该P2关闭，无剩余可证实P1/P2。
- 最终统筹串行 `tsx --test --test-concurrency=1` 运行desktop-auth-core、desktop-auth-postgres及旧agent-core-postgres三文件：**Node统计51通过、0失败、0跳过、退出0，29157.826ms**。分项为26个内存用例、13个新PG子用例及其父用例、10个旧PG子用例及其父用例，不把父项算成额外独立场景。日志 `.codex-tmp/commerce-agent/desktop/d2b/acceptance-tests-final.log`。
- 随后 `apps/web npm run typecheck` **退出0**。Prisma 6离线schema验证也**退出0**：复制schema到本批证据目录、只替换两项env声明为不可用loopback字面地址、使用显式prisma.config而不导入dotenv，CLI实际输出 `Prisma config detected, skipping environment variable loading.`。没有连接该校验地址或运行generate/migrate。官方[配置说明](https://www.prisma.io/docs/orm/v6/reference/prisma-config-reference)支持显式配置路径及显式环境加载边界。
- 本批所有PG均由原helper新建隔离库并应用完整迁移链。结束实际核对本批/非预期临时PG目录0、相关postgres进程0；历史已停止并明确保留的 `lamp-agent-pg-adG8r9`（创建于2026-10-16）原样保留。初始全目录计数审计与区分历史后的最终审计均保存，未删除旧遗留数据。证据 `postgres-cleanup-final.json`。
- B1仍未挂HTTP/CSRF、Host、loopback或实际桌面登录；PG身份事务的全局quota锁是明确的当前吞吐限制。没有真实账户/供应商、付费、生产迁移、部署、commit/push、真实worker或为复刻读取Hypit。未重跑未变化D1构建。下一步补B2准确宿主协议与共享文件清单后继续本地实施，无新增用户决策要求。

### B2后续完成记录

2026-10-17，独立B2规格已实施并由主线程完成本地验收：真实Electron→系统Chrome→授权码/PKCE/loopback→Host私有DPAPI→隔离PG已贯通，A重启恢复和刷新、退出、B登录与最终登出通过。B1实现与生产入口未改。具体变更、全部红绿证据、构建/测试和清理见B2规格、同日D2B2报告及CONTROL57。D2B的本地持久身份与登录接线工作已交付，按仓库流程标待验收；正式身份适配、流式模型网关、确定性图片命令和商家发行仍未完成。
