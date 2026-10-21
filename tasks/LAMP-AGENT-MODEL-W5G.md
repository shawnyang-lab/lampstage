[待验收]

# MODEL-W5G — 模型授权审阅与访问服务前置层

本批只把已验收ledger的独立授权、撤销和有界摘要组织为可注入的服务/HTTP工厂，供后续UI审阅和装配使用。规格已独立只读复核可实施，无P1/P2阻塞，现正式授权原内核执行。W5F原图片仍独占PG；本批纯fake端口验证，不开放公网或执行模型。

## 1. 准确范围

- 原运行内核聊天 `01a144e5-a748-7f62-b6ca-357e408222f4` 唯一实施。仅新增 `apps/web/lib/agent-model-access/**`、`apps/web/scripts/tests/agent-model-access-*.test.ts`，维护本任务和 `.codex-tmp/commerce-agent/core/w5g/**`。
- 不修改任何既有实现/测试、ledger/runtime/core/session/assets/client/app/dispatcher/node-http、schema/client/migration/helper、生产route/UI/认证/Expert/视频/package。禁止DB、migration、generate、浏览器、网络、真实凭据/业务env或全局typecheck；可做本批纯测试和明确只含新增文件的局部严格类型检查。
- 构造/导入无IO，无默认Prisma、fetch、sampler、worker、env或全局服务状态。依赖最小只读core load端口、ledger的authorize/revoke/readSnapshot三个方法、可信固定policy及显式clock。不要传入readAttempt/prepare/gate/recordEvidence等执行端口，更不能把私有completion投影到HTTP。
- 不新增resumeRun、wake、enqueue、授权更新或unknown清除。授权成功和撤销均不执行模型/图片、不改变原工具审批、不自动恢复attention；后续明确人工恢复入口另批处理。

## 2. 固定可信策略与输入语义

1. factory接收并在构造时严格快照/冻结一个当前policy：provider/model/policyVersion、maxRequests/maxInputTokens/maxOutputTokens/maxLifetimeMs。范围不得超过冻结ledger常量；模型名仅使用现有协议允许值。固定model/provider来自服务器配置，不让body自由选择端点、供应商或凭据。配置无效立即固定错误、零依赖调用。
2. 人类首次授权提交精确字段：`expectedRunRevision`、`planDigest`、`policyVersion`、`maxRequests`、`maxInputTokens`、`maxOutputTokens`、`expiresAt`。runId来自经过校验的路径，clientRequestId来自规范Idempotency-Key；HTTP body不接受owner/source/permissions/model/provider/money/pricing或其他字段。expiresAt是绝对毫秒时间，重试不能重新计算。
3. 新授权需policyVersion准确匹配当前policy，各请求额度正整数且不大于服务器上界，到期时刻满足当前可信clock与maxLifetimeMs；超界固定拒绝，不静默缩小用户确认内容或提高额度。ledger仍负责最终owner、planDigest、expectedRunRevision、DB clock、唯一键与单run不可变授权的原子验证，服务预读不代替数据库CAS。clock用于服务策略检查，不宣称与数据库时间完全原子同步。
4. **相同key的原授权回放不能被当前新policy、时间流逝、run revision变化、原grant撤销/到期错误转成新授权或重写。** 在同owner/run的readSnapshot已含相同clientRequestId时，严格核对本次所有用户确认字段与原授权快照；一致则用原provider/model及原完整AuthorizeInput调用ledger.authorize取得真实created=false和当前validity，不再套新policy/当前有效期规则。任意字段改变固定幂等冲突；不能只凭key返回成功。新factory换policy后旧key也须此语义。权限撤销仍优先阻止未获权限者写入口。
5. 其余并发/跨run key冲突仍交ledger处理；不可先查后在内存承诺唯一，也不能做新的本地缓存。单run已有授权即使过期/撤销也不能另建grant、续期或复活。输入、actor和配置在首次await前做不可变快照，拒绝getter/继承污染等动态形状，避免await后被调用方改字段。

## 3. 服务端口与公开白名单

1. 服务仅提供 `review/status`、`authorize`、`revoke` 三类能力。所有操作必须来自可信session actor，读只准同owner；写要求 `agent.model.authorize`。不得从旧image.generate/full_plan推导该权限。直接服务调用仍严格验证actor；HTTP从认证结果重新构造actor并每请求重新查询权限。
2. review取得同owner的core run基本信息（id/status/revision/planDigest）及ledger摘要，返回当前可信policy和现有授权安全投影；不返回原plan/actions/inputs/history/模型回复。跨这两次读取不是原子快照，展示内容只供审阅，提交仍依赖ledger CAS；不自动因审阅更改状态、续期或补授权。
3. 授权安全投影可含id/runId、provider/model/policyVersion、planDigest、授权revision、三项limits、createdAt/expiresAt/revokedAt与ledger给定validity；不得包含userId、clientRequestId、requestDigest/identityDigest、worker/fence/submission handle、原始evidence/receipt/私有文本、providerRequestId或内部异常。
4. 计量只投影requestAttempts、精确十进制的accountedInputTokensDecimal/accountedOutputTokensDecimal、unresolved、overage，可选有界attemptStateCounts；不得展开attempt记录或其id/turnId/digest。十进制字符串严格验证并保持精确，不能转Number再求和/四舍五入；计量可能混合策略占用与provider报告值，不能命名为已付金额/已核实费用。策略与DTO明确单位是请求次数/token，金额预算尚未配置，不能产生“可真实执行/费用封顶”能力声明。
5. 成功响应必须白名单逐字段构造并验证返回身份/数字/枚举/时间，返回依赖污染数据时固定503，不回显额外字段或getter。授权结果保留created和当前validity；revocation以ledger.revoke的幂等语义实现，只撤销指定run/authorizationId，之后合法原句柄仍可记录已发生事实，不能暗示已取消在途transport或免费。

## 4. 独立HTTP工厂

1. 导出处理函数，但本批不新增app/api route或挂dispatcher。工厂必须显式可信origin，来自宿主配置且为严格http(s) origin，不能从Request Host/Origin取可信值。固定未挂载契约：`GET /api/agent/runs/:id/model-access` 审阅；`POST /api/agent/runs/:id/model-access/authorize` 授权；`POST /api/agent/runs/:id/model-access/revoke` 撤销。revoke精确body仅authorizationId，不要求新幂等键，重放指定id保持幂等。
2. 路径仅现有安全ID字符，拒绝编码/尾斜线/额外段、空或非空query及hash；method错误405/准确Allow，路径错404，绝不返回原请求文本。GET只读；写必须准确Origin。认证前不读取body；认证后、写权限与origin检查完成才解析JSON。服务未注入时先鉴权，再固定503，不调用任何模型端口。
3. 每请求authenticate返回安全user id，随后permissions重新查询，不接受浏览器提供的actor/权限。未登录401、无权限/错误origin403、跨账户/不存在404。read只需当前session与同owner，不凭持有runId获得其他账户摘要。
4. JSON body实际流计数最多32KiB，严格application/json、fatal UTF-8、精确字段，无自动重试。结合request.signal与可配置有界deadline；取消/超限/非法流实际cancel并等待reader/底层收尾，监听器/timer清理。身份解析/权限/ledger等注入端口必须最终settle；无信号的只读ledger调用也必须等其真实结束再返回，不能用race伪造工作结束。
5. authorize/revoke把合并停止signal传ledger，开始、各await后及返回前检查；已进入commit之后的abort/超时只能返回未知结果语义，不能承诺撤回。固定499/timeout/503错误必须可供未来客户端保留原key及原绝对expiresAt明确重试；服务不得补发变更。HTTP未接客户端，本批只记录该契约，不改W5E。
6. 返回private,no-store JSON；所有错误通过固定白名单code/status映射，未知错误固定503，无raw cause/stack/URL/body/凭据到日志。变更与读取无SSE/event写入，不造成core run revision/modelCalls变化。

## 5. 纯验证与交付

- 用注入fake core/ledger/clock覆盖无IO构造、权限每次刷新、纯session/owner隔离、精确policy与额度/有效期拒绝、原完整CAS参数转发；参数await期间被外部修改不影响本次请求。
- fake ledger模拟原快照与原子结果，验证同key同输入、scope/policy变更后重放、撤销/过期/closed后原有效性、变更字段冲突、跨run键冲突、并发调用仍由ledger决断；不能把fake测试称为证明真实PG并发，真实ledger原验收继续沿用。
- review/revoke/authorize公开投影全字段断言；在依赖返回值嵌入私有哨兵、额外key/getter、非法计量/时间/枚举确保拒绝或安全白名单且无泄露；大整数十进制精确保留。零readAttempt/sampler/wake/job/工具授权调用，用接口与计数证明。
- HTTP真实Request流：方法/路径/query/可信origin、未登录/无写权限、未装配、严格JSON/UTF-8/超实际字节、重复/非法Idempotency-Key、signal/deadline/慢读取取消。可释放gate证明等待实际underlying work/reader结束，包含已提交后中止返回499再原请求回放；不要留永远pending fixture或用sleep推测清理。
- 仅运行新增纯测试与局部严格类型检查。交付接口/字段/error表、fake性质、当前缺金额/HTTP装配/UI/恢复/生产能力、实际结果/命令/资源清理、全部新文件SHA。冻结后等统筹验收，不自行借用W5F的数据库。

## 执行记录

### 实现与文件

- 本批新增 `lib/agent-model-access/{contracts,errors,validation,body,service,http}.ts`、目录README及四个 `agent-model-access-{validation,body,service,http}.test.ts`；没有修改任何既有实现或既有测试。接口/公开字段/error表详见新目录README。
- 服务仅提供review/authorize/revoke，依赖仅为core load、ledger authorize/revoke/readSnapshot、固定可信policy及显式clock。构造/导入无IO，没有默认Prisma/fetch/env/凭据、执行口、全局服务或缓存。每次严格session与同owner验证，写权限独立要求agent.model.authorize。
- 当前policy在构造时严格复制冻结；七确认字段与actor在首次await前按描述符复制冻结。原key先逐项比较确认值，一致才以原provider/model、原expectedRunRevision和原全部scope/limits/绝对expiresAt交ledger实际回放，保留真实created及validity；原授权自身revision与原CAS revision分别保留。新key才接受当前policy、全局额度及可信clock检查，不续期/复活，不替代ledger原子CAS和唯一性。
- 公开DTO逐字段构造并校验，摘要保留精确十进制字符串，明确requests/tokens单位及monetaryBudget=not_configured；无私有授权key/owner/请求摘要、attempt/turn/handle、模型内容或原异常。HTTP再次执行公开白名单清洗，不访问readAttempt。
- 未挂载HTTP工厂导出精确三个GET/POST契约，固定可信origin、路径/方法/Allow/query/hash/key及32KiB真实流限制。每请求重新认证/权限，写权限与origin通过后才读body；未装配先鉴权再503。合并signal/deadline并真实等待已开始端口/reader/cancel结束，清理timer及监听；写入499/504/503结果可能未知，README要求未来客户端保留原key和绝对expiresAt明确重试。

### 实际验证与缺陷修复

- 主线程在apps/web串行执行四个新增专项文件：`node --import tsx --test --test-concurrency=1 <明确文件列表>`，实际 **48 tests / 48 pass / 0 fail / 0 cancelled / 0 skipped，exit 0，1129.23ms**。分项body13、HTTP13、service18、validation4。日志 `.codex-tmp/commerce-agent/core/w5g/final-tests.log`，精确文件与命令见 `final-commands.json`。
- 只明确列出本批六个新实现和四个新测试根文件执行局部strict tsc：`--noEmit --strict --skipLibCheck --esModuleInterop --target ES2022 --lib esnext,dom,dom.iterable --module esnext --moduleResolution bundler`，实际exit 0且输出为空，日志 `final-scoped-types.log`。未运行旧测试、全局typecheck、DB或浏览器。
- 统筹早期指出的P2已以实质RED→GREEN关闭：1MiB单chunk原先在拒绝前发生一次完整复制；现先取原生TypedArray真实长度核对剩余额度，只按已验证长度分配并复制。测试观察超限副本/超额分配为0，同时证明实际cancel收尾未结束前不返回；限额内producer复用缓冲仍不改变已保存chunk。
- 独立只读复核另发现并关闭两项P2：总空chunk超过64即固定拒绝，空chunk不分配/保存，非空chunk受32KiB限制，使循环与abort reaction数量有界；有限65空chunk夹具从原先成功转为invalid_json，cancel gate证明等待实际清理。原key合法基础类型的越界/0确认值现在先比较并409；新key同值仍400，形状/缺额外字段/getter/错误类型仍400；HTTP和服务同步采用两阶段确认快照。对应实质RED日志为 `large-chunk-red.log`、`empty-chunk-red.log`、`replay-order-red.log`。
- pure fake验证覆盖新policy/model/更低额度及clock不可访问时的原key、expired/revoked/plan_changed/run_closed各有效性回放、七字段冲突、完整CAS、独立权限/账户隔离、fake并发同key由ledger决定一新建一回放、输入await期间mutation、私有哨兵/getter/非法DTO、精确大十进制、路径/重复key/Origin、未装配/未登录零body读取、非法JSON/UTF8/真实字节、端口中止等待、deadline慢body cancel/reader释放、已提交后499再原请求回放、父signal监听移除。
- 初始服务与HTTP缺模块RED保留；测试作者中间两处夹具错误已修正，其首轮完整服务用例完成晚于主实现，未声称全部18项均先观察到实现失败。最终计数只以主线程48项为准，不累计子任务重复运行。
- 子任务实际spawn参数：独立校验/流读取/服务测试作者为 `gpt-6-sol / medium / fork_turns=none`，只读规格与实现审查为 `gpt-6-astra / high / fork_turns=none`。主线程决定接口与关键回放/HTTP语义、修复缺陷并接受最终结果。最后只读复核确认两项后续P2关闭，当前无剩余可证实P1/P2；该审查本身不替代实际测试。

### 冻结、资源与限制

- 核对本批开工前记录的 **145 个既有冻结文件SHA，变化0**，包含全部17份migration和30个生成client目录文件；排除W5F获准改动的http-dispatcher/node-http，不读取或干预其验证资源。依据为 `frozen-before.sha256.json` / `frozen-scope-audit.json`。本批新源码/README/测试及自身任务的最终清单为 `freeze.sha256.json`。
- 所有纯测试真实settle且node进程exit0，屏障用例释放全部gate、reader及cancel，HTTP timer和父监听清理。本批未启动DB、server、browser、worker或store，无自身上述资源待清理；未运行migration/generate/global检查、外网/真实模型/供应商/凭据/付费工作，未安装依赖、commit/push或部署。用于复刻目的的Hypit源码触碰：**否**。
- fake并发只证明本层把决断交给ledger，不证明新的真实PG原子性；既有ledger验收沿用。本批没有金额预算/定价、HTTP生产挂载、UI、resume/wake/enqueue/unknown恢复或真实执行能力；不把token额度当金额费用封顶。deadline不是强制事务回滚或端口结束时限，已commit后的中止仍可能已授权/撤销。
- 需要用户拍板的问题：无。保持本批待验收冻结，等待统筹针对性复核与联合全局检查；不自行使用W5F的PG时段或扩围。
