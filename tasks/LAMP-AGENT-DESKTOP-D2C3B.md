[待验收] LAMP-AGENT-DESKTOP-D2C3B — Host模型请求journal、传输及adapter

## 1. 当前范围与唯一写负责人

CONTROL60已验收C3A私有身份能力。此规格仅实现可由明确Loader配置挂载的Host模型插件；C3C浏览器model.execute授权、Electron参数、组合PG fixture和默认模型开关继续冻结。当前普通桌面保持离线，不把合成grant测试当实际模型登录。所有真实模型/费用、生产数据/迁移/generate、部署、commit/push和真实worker均未授权，两个历史保留目录不动。

新增 `apps/desktop-harness/packages/lampstage/model-client/`，准确文件为package.json、tsconfig.json、README.md、src/{index,contracts,codec,journal,transport,adapter}.ts、tests/{codec,journal,transport,adapter,loader-composition}.spec.ts、tests/fixtures/journal-child.ts。主线程唯一拥有contracts/journal/adapter/index、包与文档；codec实现/测试只委派给独立codec负责人，transport实现/测试只委派给独立transport负责人，其余新测试由主线程或后续准确单文件委派拥有。任一交接须先冻结该文件，不能两人同时改。

共享文件只释放Harness根tsconfig.host.json（加新Host包reference）、tsconfig.base.json（只加新包source-plane paths一项）、packages/bundle/lampstage-desktop/package.json（加resolver可见的内部dependency）、pnpm-lock.yaml（仅对应两个importer）、scripts/product-package-policy.ts（optional分类与理由）。纯Host普通tsconfig即可，workspace和tsdown glob已发现新包，不改根workspace规则或构建器。包只依赖已存在的Cordis及其Loader/Include、schemastery、llm、desktop-auth、brand、测试credentials内部包与Node内置模块，无新第三方组件。允许主线程做必要内部链接，不下载新依赖。

2026-10-18窄检查补充范围（先记规格再改）：受影响`verify-product-use`发现既有独立Lampstage产品的五包未声明非上游默认角色。只再允许主线程在同一policy文件为`packages/bundle/lampstage-desktop`、`packages/lampstage/client-workbench`、`packages/lampstage/credentials-windows`、`packages/lampstage/desktop-auth`、`packages/lampstage/offline-demo`各增加optional及准确原因。它们仅由显式Lampstage产品配置选择，不能为通过检查改默认mount或放宽检查器；五包源码/构建/配置仍冻结。保留失败日志，修正后只重跑该窄检查。

C3A五文件、C1/C2/B1/B2、官方llm/agent-loop、Session持久格式和旧网页Agent继续冻结。另只释放四份既有README的格式修正：bundle/lampstage-desktop、lampstage/client-workbench、lampstage/credentials-windows、lampstage/offline-demo。只加必要frontmatter、canonical Model Experience和limitations结构，保留事实，不改其代码或功能。所有共享文件与README由主线程唯一写。C3C前不改cordis.patch.yml、Electron、Start脚本或默认模型设置。

子代理不得运行全局检查、PG/浏览器或跨进程数据库验证。SQLite与原生HTTP最终验证均由主线程串行拥有；独立实现者可做自己的纯codec单测，其他新测试先写后交主线程实跑。无环境文件或真实凭据读取。

## 2. 固定Host配置及注册

新函数插件name=lampstage-model-client，inject=llm和lampstageDesktopAuth。挂载后仅注册provider `lampstage-fixture`、model `fixture-stream-v1`，不选择为默认。providerRetryPolicy显式normal/maxRetries=0；不启用llm-retry。其他listener要求retry也只能重新读取已存在journal记录。

Config必须显式给journalPath（绝对独立SQLite文件，不接受:memory:或相对路径）和modelOrigin（精确http://127.0.0.1:<1024..65535> origin，无userinfo/path/query/fragment）。这些仅供可信Host配置，不能通过Remote或用户模型请求覆盖；未来Electron须另行可信传参。本批不读继承环境来选择模型地址。

经schema验证的可调项为maxOperations默认128、范围1..128；maxJournalBytes默认384MiB、范围1MiB..512MiB；lockTimeoutMs默认2500、范围1..5000；requestTimeoutMs默认30000、范围100..60000；identityCheckIntervalMs默认250、范围10..1000且不大于requestTimeoutMs。整数约束必须生效。协议固定请求256KiB、128消息、每消息64块、16工具；流每帧64KiB、总计2MiB、最多4096帧，与C2一致。

注册随Cordis effect卸载，先撤销adapter路由，再取消并等待实际请求/iterator结束，最后关闭journal。新插件不增加Remote、工具、模型提示或另一套AgentLoop。真实cordis.yml通过Loader挂载测试，允许只mock外部HTTP和非确定输入，断言实际LlmRuntime输出、journal耐久记录及卸载移除路由；不能用纯手工ctx.plugin单测替代组合验收。

## 3. GenerateOptions与单次请求

在任何身份/网络await前，将GenerateOptions投影为独立不可变请求快照。仅接受固定provider/model、有sessionId、purpose未设置、存在持久消息ID的会话请求。从尾向前选最后一条role=user且source.kind=user，或role=tool且source.kind=tool的消息ID作为boundaryId；runtime-context和其他注入来源不创建边界。临时RequestUserInput、title/compaction、缺会话/真实边界、采样控制temperature/maxTokens/stop/reasoningEffort均明确拒绝。

精确发送version=1、固定route、sessionId、boundaryId、messages和可选system/tools。每条消息保留id/role/有序content；tool保留toolCallId与isError。只支持text、assistant reasoning、assistant tool-call（原始arguments字符串），不丢块。HTTP返回的tool-call ID验证后用Harness ToolCallId品牌构造。原始image/file、tool-addition/removal、未知块或工具deferLoading明确拒绝；不重新解释Harness已经完成的合法文本投影。非空toolHistory.updates暂不支持，空更新可使用完整tools。provider/model/replayState只是Host元数据，历史replayState不产生发送权，不能恢复或生成业务ID。

工具schema须为有界有限JSON；拒绝不能无损表示的值，保留字段和数组顺序，object key按规范顺序计算SHA256。请求正文JSON及其digest在await前定型；不依靠对象后续可变内容计算不同的请求。错误使用固定LlmError code/message，不包含模型文本、HTTP body、token或供应商原始错误。

## 4. 独立SQLite journal与一次创建权

journal独立于普通storage KV和Session JSONL。Node DatabaseSync、参数化SQL、STRICT表；PRAGMA foreign_keys=ON、journal_mode=DELETE、synchronous=FULL、busy_timeout取验证配置，max_page_count按page_size与maxJournalBytes限制DB页数。首建metadata记录maxOperations/maxJournalBytes，同一库后续配置不一致立即拒绝，不能让不同进程使用不同容量上限；本批没有调整持久上限的迁移。接受SQLite提交期间同步阻塞事件循环的有界限制，不在事务中做鉴权、网络或其他文件IO。

只有全新空文件可初始化。schema/版本读取及首次初始化同样置于BEGIN IMMEDIATE跨进程写事务，避免双进程初始化竞态。使用独立application_id及user_version=1，已有非本应用/非当前版本/未完成schema/损坏数据一律拒绝，不迁移、不清空或重建。创建目录/文件使用owner-only POSIX mode；Windows沿可信Host用户目录继承ACL，不声称chmod提供Windows隔离。关闭时不删除库或业务行。maxJournalBytes约束数据库本体，SQLite临时rollback文件可能另外占空间；没有自动容量清理。

请求表PRIMARY KEY(sessionId,boundaryId)，不可变保存authOrigin、modelOrigin、accountId、operationId、requestKey、requestDigest、规范requestJson。operationId和requestKey均为独立随机UUIDv4且唯一。family/epoch只属于活跃lease，不持久化token、Bearer、lease或refresh。绑定同一boundary后换账户、origin或请求digest都固定conflict，不为新绑定重新采样；新真实消息才形成新boundary。

reserve在BEGIN IMMEDIATE内读取已有边界：若绑定及请求完全相同则只返回existing；否则拒绝。没有记录时先检查全局operation容量，再INSERT并COMMIT，唯一胜者才返回created及第一次POST权。锁等待有界，事务异常ROLLBACK、固定失败，不自动重试。提交是否成功不明确时不返回created；下一次只能重新读已有记录，绝不推断未发出。所有请求行永久保留，事件保留受协议上限约束；容量满固定失败，无自动TTL/prune/reset。明确删除/篡改整个可信Host数据目录超出本地耐久承诺，插件不提供此操作。

只要reserve曾完成，后续进入相同boundary只GET原operation/events，即使第一次实际上未POST、进程在提交后退出、提交后抛错或GET not_found，也不再次POST create或生成UUID。第一次POST调用即使只因本地预发送失败也不补发；C1/C2服务端幂等是另一层保护，不能用其替代Host一次创建权。

事件表PRIMARY KEY(operationId,seq)，在同一事务内检查operation存在、连续seq、单帧/总字节/总帧/终态，再保存规范完整envelope并更新nextSeq/totalBytes/terminal。完全相同的已存seq可幂等确认，不同内容或跳号固定拒绝；finish后不能追加。每帧须在提交后才可向Harness发布。读回需验证request digest、绑定、计数、序列、JSON和帧类型，损坏不自动修复或重新创建请求。

journal固定错误分类：reserve绑定/digest不同、append不同既存seq或终态后新帧为conflict；操作容量/总流/总帧超限为capacity；跳号、负seq、单帧超限或错误operation为invalid_request；版本/损坏/SQLite/提交未知为journal_unavailable；关闭后为disposed。读回损坏始终journal_unavailable，不透出原始SQL或正文。

## 5. 原生HTTP、身份与恢复

只使用node:http访问配置的严格loopback origin，不跟重定向，不携带Origin/Cookie/Sec-Fetch-*或任意调用方header；每次请求包含Harness attributionHeaders。Authorization只在真正发送前await lease.authorization取得，随后同步检查取消。响应固定检查status/content-type/大小，UTF-8致命解码，错误只返回稳定分类。

每次adapter调用通过auth.streamWithIdentity(['model.execute'], callback, signal)取得一次lease；绑定lease.origin/account到journal。模型传输等待期间按配置周期串行调用assertCurrent，失败立即关闭本次socket，计时器/监听器/迭代器全部由同次操作拥有并在finally停止/排空。每个发送、事件持久化及输出前仍须检查，周期不能替代实际使用点验证。旧epoch、退出、换账号或dispose后不得发布迟到结果。

created路径最多一次POST /desktop-model/operations，正文为已有journal的operationId/requestKey/request；收到或丢失响应均不自动重复。existing路径先GET /operations/:id。GET not_found/错误/unknown/not_sent都保守固定失败或仅保留已有前缀，不发创建请求。submitting/prepared可只订阅已有events等待结果；同账户同origin完成后才能恢复正常响应。

GET events?after=<最后已持久seq>，初始-1。解析有界NDJSON，验证operationId、连续seq及块/usage/finish顺序，先耐久保存再输出。活跃首次请求可增量发非终态块；finish保存后须等待HTTP完整结束并GET核对服务器terminal及nextSeq，再发布最终finish。断流、坏帧、缺终态或终态核对失败不伪造成功，不重新POST。

existing请求恢复时先验证本地前缀，补齐远端剩余事件并核对terminal及计数；确认completed后从已持久的完整流回放，不把重放前缀再次当新provider输出。unknown/not_sent仍输出固定失败，保留前缀供只读诊断，不擅自补stop或usage。缺usage的completed保持服务器unsettled事实，不在Host释放服务端预算。恢复不要求旧family/epoch复活，但必须当前同账户、同auth/model origin且model.execute有效。

消费者取消/插件卸载必须先abort本地HTTP并等待socket/iterator真实结束。合法events订阅断开由C2执行现有取消；若取消发生在POST响应与合法events订阅之间，不宣称已撤销远端执行，journal保守保留并只读恢复，服务端有既有deadline/身份监测。不得为清理旧账户请求而使用新账户Bearer，或绕过已取消lease再次发送。C3C需实跑这些窗口，不能把本地关闭当远端成功撤销。

## 6. 验收与证据

主线程串行实跑：真实临时SQLite重开、两个独立子进程争同boundary只一created、绑定/digest冲突、容量/版本/损坏/序列/终态、提交后丢确认无二次创建；原生动态端口HTTP合法头/拒重定向/UTF8/断帧/有界输出/超时/周期身份/取消/真实排空；真实auth broker合成model.execute身份与LlmRuntime/Loader组合，验证只有首次一个create，重入/重开只GET，未知/not_found不补发，账户换代不输出，工具回合新boundary与retry listener不增加旧请求采样。

测试只用合成grant、明确fake HTTP/provider或独立临时SQLite，不用真实凭据/PG/外部模型/费用。每测试拥有并关闭临时目录、socket、端口和子进程；删除操作须先核对绝对目标位于本批明确临时目录，两个历史保留目录不碰。测试数量分组有重叠时不累加。独立静态复核后主线程受影响artifacts/check及网站typecheck；此前未变阶段不重测。四份README格式欠项只做已释放修正并实跑两项窄文档检查。

执行记录必须含实际结果、失败/修复、未做范围、源码SHA和关闭资源证据，留在`.codex-tmp/commerce-agent/desktop/d2c3b/`及新报告。C3B通过只表示显式Host Loader接缝，不代表Electron/正式商家登录/商家安装器完成。

## 执行记录

2026-10-17：先完成SQLite/Host路径和插件/adapter两项只读盘点。新盘点实际spawn为gpt-6-sol/medium/fork_turns=none；adapter盘点复用同参数的原代理。上述架构与授权清单由主线程决定，规格待独立只读复核后实施。为复刻目的触碰Hypit受限源码：否。

独立规格复核（复用实际gpt-6-astra/high/fork_turns=none代理）未发现可证实P1/P2或实施阻断；已按其关注点固定schema初始化事务。主线程开始精确范围内实施。四份README低风险格式委派实际gpt-6-luna/low/fork_turns=none；主线程修正规范短句与heading fragment后，两项347包结构检查实跑通过，后续新包加入后仍需最终检查，不把中间结果充当最终验收。

2026-10-18最终本地验收：主线程五个新测试文件串行39/39通过、0失败/跳过，4.45秒，日志`model-client-tests-final-2.log`；分组或早期结果不累加。真实SQLite双独立进程只一created，提交后丢确认/重开/冲突/容量/坏库回归通过。原生HTTP发送、周期身份、取消、超时和真实排空及真实Loader/Include+LlmRuntime装配通过；组合fixture只模拟HTTP和凭据provider，不含真实Electron或C2 PG组合。

主线程修复codec四个真实红灯（当前tools而非historical tools、C2 unknown/not_sent空finishKind和usage边界）；独立复核另找到transport第二帧交接窗口可能永久等待的P2。11相位探针修前4个相位不排空，修后11/11排空，并加永久回归；复核确认闭合，无剩余可证实P1/P2。最初adapter回归因非法空retryableCodes配置1失败，保留断言修正后通过；最终策略maxRetries=0。

受影响Build-Lampstage实跑artifacts七项通过/102.38秒；随后的初次check暴露三份新测试的TS2352、可选值与unchecked-index类型错误。主线程使用有效合成image ref、明确undefined guard和完整观察行类型修正，未加as unknown或弱化断言；最终单独build:check两项通过/108.89秒，网站typecheck退出0。产物实现未再变，不重复artifacts；初次失败和最终日志均保留。两项README窄检查最终各348包全通过。product-use先发现五个既有Lampstage包的角色欠项，先补准确policy范围再只加角色理由，窄检查最终退出0（274 default/33 optional/2098 source modules），默认配置未改。

内部pnpm链接尝试分别被NO_TTY模块清理保护和离线supply-chain元数据不足阻止，未强行清理、禁用供应链策略或下载。主线程仅为现有内部包创建九个缺失workspace junction；第三方安装0、已有modules删除0。最终测试/构建使用固定本地pnpm并显式跳过自动安装前检；不宣称干净安装验证通过。

源码冻结SHA：C1七项、C2十一项、C3A七项全部未变；B2原59项只有累计七个明确释放路径改变，其他52项未变。22个探针端口均拒绝连接；六个最终两轮测试日志记录PID均结束，测试case和Loader临时目录0，postgres进程0；本批未启动PG或浏览器，两个历史保留目录未动。实际委派参数见review-summary.json，普通实现/测试sol/medium、文档luna/low、复核复用astra/high，均fork_turns=none；关键设计、修正与最终验证归主线程。

报告`docs/superpowers/reports/2026-10-18-lampstage-desktop-d2c3b.md`，证据`.codex-tmp/commerce-agent/desktop/d2c3b/acceptance-manifest.json`。**C3B只验收显式Host Loader接缝；C3C、D2C、D2及商家产品仍未完成。** 当前浏览器仍account.read，Remote仍原接口；合成model.execute身份不代表真实模型授权。下一步先写C3C准确文件/唯一负责人、双origin与授权/组合fixture/Electron/唯一AgentLoop验收规格，再本地实施。无真实凭据、费用、生产迁移、Prisma generate、部署、commit/push、真实worker或Hypit访问。
