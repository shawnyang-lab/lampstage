[已暂停] LAMP-AGENT-DESKTOP-D2C3C — 显式本地模型模式与Electron/隔离PG组合

## 1. 已授权设计与本批唯一负责人

沿用户2026-10-17已接受的Harness桌面设计和CONTROL61继续本地实施。本批只将已验收Host接缝接到真实Electron、系统浏览器model.execute授权和新隔离PG组合fixture；默认仍离线，只有启动者显式提供两个可信loopback origin才启用模型联调。模型和图片工具仍为标记清楚的固定fake。没有正式商家登录、供应商Key、真实模型/费用、生产挂载/迁移、Prisma generate、部署、commit/push、真实worker或Hypit访问。两个历史保留目录不动。

主线程拥有架构、共享文件、凭据/scope决定、Electron和全部数据库/全局最终验证。已进行两项独立只读盘点（实际spawn均gpt-6-sol/medium/fork_turns=none）；不委派共享状态写入或运行数据库。新fixture、独立新测试可逐文件交给普通开发代理，交接前冻结文件；复核由独立只读代理，主线程最终接受。

只释放下列八个既有实现文件，均主线程唯一写（P=apps/desktop-harness）：

- P/Start-Lampstage.ps1：新ModelFixtureOrigin参数。
- P/apps/desktop/scripts/dev.ts：新model-fixture启动参数、成对解析并转交Electron。
- P/apps/desktop/src/lampstage-auth.ts：可信双origin及固定scope意图校验；原单auth模式兼容。
- P/apps/desktop/src/main.ts：显式参数读取、独立opener校验和Host env覆盖；renderer通用导航不能打开两个服务origin。
- P/apps/desktop-host/src/index.ts：启动前校验公开fixture环境，不能由renderer传入地址。
- P/packages/lampstage/desktop-auth/src/broker.ts：Host私有modelAccess选项、固定申请scope、缺scope显式重新授权。
- P/packages/lampstage/desktop-auth/src/index.ts：从经启动链验证的公开模型模式选择broker选项；Remote不变。
- P/packages/bundle/lampstage-desktop/cordis.patch.yml：显式模式条件模型mount、固定journal与默认route/persona条件值；其余允许清单不改。

准确新增文件：P/apps/desktop-host/src/lampstage-model.ts；P/apps/desktop-host/tests/lampstage-model.spec.ts；P/apps/desktop/tests/lampstage-model-fixture.spec.ts；P/packages/lampstage/desktop-auth/tests/model-scope.spec.ts；apps/web/scripts/fixtures/desktop-combined.ts；apps/web/scripts/desktop-model-fixture.ts；apps/web/scripts/tests/desktop-model-host.test.ts。主线程写前一实现；fixture两文件可独立委派一个负责人；三个Host新测试可独立委派；跨workspace新测试在fixture接口冻结后另委派。旧测试不改，失败必须诊断。没有新包/依赖/lock/tsconfig修改需求。

文档只额外释放P/packages/bundle/lampstage-desktop/README.md与P/packages/lampstage/desktop-auth/README.md，主线程在实现验证后更新显式模式/重新授权说明，保留canonical结构和未完成生产范围。C3B model-client README不改；它仍准确说明Electron/授权不由该包提供。

C1/C2全部实现、原auth fixture/脚本、B1锁/schema/迁移、C3A identity.ts及C3B整个model-client继续冻结。只有上列broker/index及启动链文件按本规格释放，不能顺手重写其他模块；若真实组合暴露协议缺口，先记录准确扩展范围与原因再修。旧网页Agent、原三专项和官方AgentLoop/Session格式冻结。

## 2. 启动链和固定模型选择

开发入口接受--auth-fixture=<origin>及可选--model-fixture=<origin>；Electron只接受私有--lampstage-auth-fixture=<origin>及--lampstage-model-fixture=<origin>。每种只能一次、等号形式。保留原auth-only兼容；model参数必须有auth，两个值不同。模型origin严格为规范http://127.0.0.1:1024..65535，无userinfo/path/query/hash、前导零、重定向或localhost替代；模型模式中的auth也必须高端口规范origin。非法配置只固定错误，不回显值。

启动器既有环境白名单继续剔除继承的两项fixture变量。Electron重新从显式参数得值，再以LAMPSTAGE_AUTH_FIXTURE_ORIGIN与LAMPSTAGE_MODEL_FIXTURE_ORIGIN覆盖Host环境（未给值则移除继承值）；Host启动前再次验证模型模式必须成对/不同/高端口。不能因为原进程有环境值就启用模型。无新增Remote/renderer设置，不接受模型请求覆盖地址。

新Host纯配置函数只解析调用方给的公开环境映射，不读磁盘/.env或凭据；auth service内部也独立验证模式组合。C3B ModelHttpTransport继续作最终origin校验。静态bundle仅在模型变量存在时挂model-client，config给固定dshHomePath('lampstage-model-journal.sqlite')和该origin，默认provider/model切换为lampstage-fixture/fixture-stream-v1；无变量时仍lampstage-offline/demo-v1且新插件禁用。persona同样固定在两种本地测试说明间选择。

offline-demo插件保留，以提供原唯一无害图片工具与作品投影；其离线adapter不被模型模式选中。既有工具guard不放宽，其他模型/工具、遥测、更新和外部profile继续禁用。UI已有模拟商家/离线作品标识仍准确，本批不伪称正式云服务或添加另一套planner。

## 3. model.execute只经新浏览器同意

BrokerOptions新增可选modelAccess布尔值，默认false。false申请原account.read；true只申请固定有序字符串account.read model.execute。Electron opener按自己独立验证的模型模式，严格接受相同固定scope字符串；没有任意scope列表。其他授权URL、origin、state、PKCE、callback、deviceLabel、attemptId去重保持原校验，原Remote仍getState/start/cancel/signOut/verify五方法。

modelAccess=true且持久ready principal缺model.execute时，getState返回既有sign-in-required/sign_in_required，不显示已验证；restore/verify不提高scope、不自动开浏览器。用户点击既有连接才启动新浏览器授权，CAS替换为pending，取消旧活跃identity，并尽力撤销旧grant。新授权成功须实际获得model.execute且/me绑定一致；缺scope响应固定失败，不保存为可用模型身份。refresh仍要求原scope集合一致，不能把旧account.read refresh成更高权限。

浏览器拒绝或取消保持需重新连接，不能恢复旧grant。默认false的既有C3A合成grant测试仍可验证自身scope；业务调用继续由streamWithIdentity(['model.execute'])逐次检查，不把UI状态代替实际权限。授权码/令牌只进Host与DPAPI，截图、日志、审计和包中没有值。

## 4. 独立新组合fixture

新增withDesktopCombinedFixture(run, options?)核心拥有一个withIsolatedAgentPostgres和一个Prisma client，完整已存在迁移链仅加载隔离库，另显式加载冻结C2 schema.sql。只建两个模拟User。复用冻结的PG auth repository/service与createLocalDesktopAuthFixture；resolveAccount允许account.read/model.execute两个scope，实际请求仍决定授予范围。auth和model服务分别绑定独立随机127.0.0.1高端口，不能共origin或把browser cookie传向模型。

每个模拟账户预置固定route的ModelPolicy（随机budgetId、revision1、动态未来expiry、有限requests/token reservations）；不移除B1/C2全局锁。复用冻结C2 repository/gateway/native HTTP及createFakeModelProvider。新provider仅按最后boundary消息选择：真实user文本精确“生成演示图片”使用既有tool fake；tool-result边界或其他文本使用既有text fake。只做一轮provider响应，不执行工具；唯一Harness AgentLoop调用原本地demo工具后再发新boundary，不能让网关运行规划器。可调每帧延迟0..2000ms，默认25，供取消/长等待实测，无外部供应商地址或付费选项。

核心handle只暴露公开authOrigin/modelOrigin与安全snapshot()；snapshot含create/read/events/cancel/provider计数、固定账户标签的PG账本聚合（phase/usage/reserved等数字/枚举）和auth route/status枚举，不含token、cookie、数据库URL、请求正文或授权URLquery。可包装gateway方法计数，必须保持原签名、signal、iterator return/close语义；新包装不能改C2安全检查。生命周期先关闭model listener/gateway，再auth listener/handler，再Prisma，最后helper停PG和清理；全部await，不吞清理失败。

CLI必须--isolated-local-model-fixture，接受ready-file/audit-file/delay-ms。ready只含两origin、明确fake模式和PID。审计仅以上安全snapshot，序列化写入，退出前最后落盘；stdin stop、EOF、SIGINT/SIGTERM和30分钟上限均可请求正常停止，finally排空全部资源。无项目.env或现有凭据读取。新fixture不变更旧脚本。

## 5. 验收边界和准确证据

先独立规格复核，再实现；受影响纯Host测试由主线程运行，旧未变化阶段不广泛重测。三份新Host测试覆盖双origin唯一/成对/严格端口、固定scope意图与普通导航、模型模式缺scope重新授权及默认scope兼容、Host env校验。不用as unknown掩盖类型错误。

跨workspace新测试由主线程串行运行真实隔离PG+原生auth/browser consent+Host broker/journal/adapter，调用实际新scope授权，不直接注入合成ready grant。真实固定fake provider：文本完成、相同boundary重复与journal重开只有GET、工具结果新boundary产生第二次sampling、未知/not_found不补发、取消与账户更换旧journal conflict/拒绝；所有临时路径、socket、子进程拥有并关闭。保持C3B本体冻结，组合测试不替代Electron。

真实Electron从显式双origin启动，经真实系统浏览器选择A并同意account.read/model.execute；在原UI发文本，证明PG操作/provider计数增加且显示固定文本；再发“生成演示图片”，证明唯一AgentLoop发工具、原工具执行一次、tool-result形成新模型boundary、作品仅一件。正常退出并同一fixture/home重开，DPAPI验证、聊天/作品恢复，provider无自发新增调用。需要证明同一journal重开GET回放的是跨workspace测试；不能将仅打开历史的Electron截图冒充再次执行模型恢复。

另实跑UI/Host取消或退出活动流与账号B新消息隔离，验证旧lease不能发晚回；对POST到events订阅间窗口只说明本地排空与保守journal，不能声称远端撤销。所有故障窗口具体结果分组记录，不将此前单测加总为一轮全绿。Electron模式完成后在退出前显式登出，关闭本批浏览器页/服务，记录全部已知PID/端口与PG目录，不能关闭用户其他页/进程。

主线程受影响artifacts/check串行，再网站typecheck；对改动的bundle结构做必要窄检查。所有日志/SHA/资源和红绿证据放.codex-tmp/commerce-agent/desktop/d2c3c/，报告2026-10-18-lampstage-desktop-d2c3c.md，控制单和自动跟进据实际状态更新。C3C通过也只完成本地fake模型贯通，D2的确定性图片业务和商家发行仍未完成。

## 执行清单

- [x] 读CONTROL61及两个独立盘点，主线程固定以上文件、scope、启动和组合语义。
- [x] 独立只读规格复核，未发现可证实P1/P2或实施阻断，准确scope已记录。
- [ ] 主线程启动/scope/bundle最小实现；独立负责人只写新fixture和新测试，逐文件冻结交接。
- [ ] 主线程纯Host红绿/定向验证、受影响构建及类型检查；串行新隔离PG组合验证。
- [ ] 真实Electron系统浏览器、文本/工具、重启、取消与换账号验收，收齐资源/只读恢复证据。
- [ ] 独立静态复核闭合、报告/manifest/CONTROL及自动跟进更新，准确保留未完成范围。

## 用户暂停记录（2026-10-18，本地）

用户明确要求“暂停本项目，过段时间再开启”。主线程立即停止推进，并将lampstage-agent自动跟进设为PAUSED；本地实现/测试子代理已中断并通知冻结。没有安排自动恢复，须等用户明确开启。

暂停前完成本准确规格、两项只读盘点及独立规格复核；新fixture负责人写了`apps/web/scripts/fixtures/desktop-combined.ts`和`apps/web/scripts/desktop-model-fixture.ts`，仅报告单文件transpile语法检查通过。新测试负责人写了上列三份Host测试，尚未运行。上列八个既有生产实现文件和新Host配置实现仍未修改/创建；跨workspace组合测试尚未写。没有启动本批PG/HTTP/Electron/浏览器，没有运行本批测试、构建或全局检查。文件保留，不删除或回滚。

已知待恢复核对项：新`model-scope.spec.ts`对新授权exchange或/me缺scope的issue断言写成`sign_in_required`，规格要求这类无效授权响应为`invalid_response`；旧ready记录缺model scope的安全UI状态才用既有`sign_in_required`。恢复时由主线程先核对并修正新测试，保留行为断言，然后再继续生产实现和实际红绿验证。目前五个新文件均未验收，不能把子代理语法检查当完整类型/运行通过。
