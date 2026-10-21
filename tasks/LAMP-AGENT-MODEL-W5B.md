[待验收]

# MODEL-W5B — 独立模型授权、持久提交意图与用量占用

状态：实施与专项验证完成，保持冻结，待统筹实际验收。唯一实施负责人：原运行内核聊天 `01a144e5-a748-7f62-b6ca-357e408222f4`。前置 MODEL-W5A / UI-W4C 已经统筹验收，见 CONTROL 第35节。本批是未接入运行链的服务端持久原语，不代表真实模型收费链已可启用。

## 1. 授权与文件边界

- 只新增 `apps/web/lib/agent-model-ledger/**`、`apps/web/scripts/tests/agent-model-ledger-*.test.ts`；可维护本任务和 `.codex-tmp/commerce-agent/core/w5b/**`。
- 本批唯一 schema/client 写者为原内核负责人：`apps/web/prisma/schema.prisma` 仅追加 `AgentModelAuthorization`、`AgentModelAttempt` 两个模型及 AgentRun/AgentModelTurn 必需反向关系；新增一份独立 `20261017*_agent_model_ledger/migration.sql`。允许为新表设计必要复合外键、唯一索引与 CHECK，禁止修改旧模型已有字段、默认值或旧 migration。授权与attempt必须在数据库层绑定同一 owner/run，attempt再绑定同run的model turn；不可只靠调用方先查。
- 可在无 `.env` 的新 ASCII 临时目录复制 schema、使用白名单环境和固定不可连接的本地占位 datasource 执行 validate/generate/schema-to-schema diff；参考已有隔离 Prisma 工具，但新脚本只写本批目录，不能覆盖旧证据。禁止从项目 cwd 让 Prisma 自动加载真实配置。只用已安装依赖，不 install、不改 package/lock。
- 其余全部冻结：旧 core/repository/runner/contracts/policy/prisma-state/model-client、W5A sampler、session/compiler/routes、app工厂、UI、jobs、视频、Expert、账户/导航、旧Prisma模型语义、原PG helper。允许只读导入已有公共函数或类型，不改变旧 `beginModelTurn`/`saveModelTurn` 行为。
- 完成独立只读规格复核并由统筹正式派发后，**本批独占本地隔离PG及client生成时段**。用原 `withIsolatedAgentPostgres` 新建实例并执行完整migration链；禁止既有库/生产连接、真实模型/供应商/存储请求、真实凭据读取、后台worker、部署及commit/push。全局typecheck由统筹待最终冻结后串行运行。

## 2. 当前缺口与本批范围

现有 core 在 `beginModelTurn` 后、`saveModelTurn` 前进行模型请求；重启复用sampling turn但再次调用并计数。旧工具审批只覆盖工具动作和image_credit等单位，不能推断为模型收费同意。本批不修改这条旧链，也不提供 `ModelClient.complete` 或自动sampler包装器。

新仓库提供纯注入的 Prisma 服务端端口，导入/构造无IO，不读env、不自行创建client。它证明自己管理的授权、唯一意图、提交门和回执/占用一致性；测试通过既有core显式创建run、取得lease并创建sampling turn，然后单独调用新端口。未经未来集成，不得声称旧runner已防重复模型请求。

本批只分别记录**请求尝试次数、输入token、输出token及provider_reported用量**，不引入金额、平台扣费、兑换价格、真实账单或退款。调用方提供的输入预留上界属于可信策略值，未验证供应商tokenizer/费用硬上限；所有DTO/文档必须准确命名此证据边界。输入实际超出预留时保留事实并阻止后续提交，不能丢弃usage或伪装硬封顶。

## 3. 独立授权

1. 新授权固定 owner/run/planDigest、provider/model、policyVersion、maxRequests、maxInputTokens、maxOutputTokens、expiresAt、客户端幂等键/请求摘要和独立revision；只准明确的session actor及新权限 `agent.model.authorize` 创建或撤销。它是未来已认证服务的内部端口，本批没有HTTP/UI入口，只有显式fixture授予权限，不从旧审批转换、不由worker/模型授予。
2. 创建带 expectedRunRevision/current planDigest，首次写入需当前run未取消/关闭且 revision匹配；owner、scope和上界校验在同一事务。expectedRunRevision只用于首次创建的CAS，不能要求后续每次core状态变更后仍等于该值；后续核独立授权revision与plan/scope。所有计数为安全非负整数，创建上限必须为正并有合理实现上界，时间与过期判断使用DB clock。授权完整快照不可修改。
3. **本批每run只允许一个模型授权**，DB唯一约束；同key同完整请求只回放原授权并附当前有效性，不续期、不恢复revoked；同key异参或另一key试图为同run重建都冲突。此有意保守范围避免换授权重置未知占用，暂不实现续期/增加额度/改模型。计划改变使新提交失效，历史证据仍可恢复；再次授权产品流程后续另列。
4. revoke必须校验owner/session权限，持久revokedAt/revision且重复撤销幂等。它阻止后续submit，不声称已发请求被取消；不能删attempt、回执或清零占用。无授权/过期/撤销/模型或策略变化/plan不匹配均fail closed。

## 4. attempt与唯一提交门

1. `prepareAttempt`（可用等价明确名称）接受当前core LeaseToken、sampling turnId、authorizationId，以及可信服务冻结的requestDigest、provider/model/policyVersion、每次input/output预留量与必要版本标识。requestDigest必须为规范SHA-256；本批不存原始messages、headers、端点凭据、任意URL或推理链，也不能声称已验证未来网络body与此digest相等。未来连接器必须负责该绑定。
2. 验证owner/run/turn、当前planDigest、授权范围、最新sampling turn、run=running、当前worker/fence及DB未过期lease；prepare和gate还须可信ActorContext含 `agent.model.execute` 权限，不能由请求body或模型补充。拒绝旧turn、已saved turn、跨run/owner。同一turn最多一个attempt（DB唯一），保存完整不可变请求身份及稳定attemptId；同时在锁内从当时plan固定有界action身份摘要（actionKey/toolName/inputDigest，非原始prompt/完整input），供未来迟到completion校验。相同请求重复prepare返回原记录，异参冲突，重复不能增加占用。任何既有attempt回放均不能隐含发送权。
3. 首次prepare在同一run锁事务原子占用一个maxRequests槽以及input/output预留，状态 `prepared`。授权内累计**所有**attempt的次数（含未发送终态，保守不循环补发），token计入仍占用上界或已报告用量；并发不得各自用同一余额。prepared占用尚未等于已发请求。
4. `acquireDispatch`是唯一发送授权门：在同一锁内重验当前lease/fence/run/plan/授权与全部限额，且attempt的turn仍是该run最新sampling turn，其planDigest与attempt/授权/当前run一致；prepare后turn已保存或推进时拒绝旧prepared发送。通过后把prepared原子变为 `submitting`、记录submissionFence/worker/时间，返回一次性dispatch决定和稳定提交句柄。相同或不同client/新fence再次调用只能回放无发送权的existing结果。lease过期前后接管prepared只在合法新token下获得这一次门；已经submitting/unknown永不自动重发。
5. acquireDispatch提交成功即视为**可能已经调用transport**；崩溃在提交与实际调用之间也保留未知占用，不能由超时或未看到response推断未发。提交门成功后未来调用方应立即调用注入sampler，DB事务内禁止网络/credential/provider/任意callback。这里不执行sampler，本批只有离线计数桩证明门最多一次。
6. prepared可由当前合法lease的显式 `abandonPrepared` 释放token预留，保留attempt和已消耗次数；即便run取消、授权撤销或过期，也允许该无发送意图的明确释放。submitting/unknown不可用此入口释放。取消、撤销、plan change与gate共享锁序竞争，先完成的决定生效；gate已提交的一侧继续保留可能发送事实。

## 5. 结果证据、迟到与恢复

1. 提交句柄绑定owner/run/attempt/原submissionFence和请求身份；可信连接器可持此句柄记录对应请求的结果。记录证据允许原lease已过期/新fence接管、run已取消或授权已撤销，因为已发生事实仍需保存；但它不能改变core run/turn/step、生成新发送权或代替用户授权。不得拿当前新token伪装成原提交句柄。无HTTP/模型直接写证据入口。
2. 证据使用有界严格联合类型：`not_submitted`只接收可信连接器明确证明transport未调用的本地前置结果；`unknown`表示可能发出未得到可用结果；`response_received`表示确有Response，并独立记录已验证completion或固定失败码，以及usage。不能用HTTP错误/解析失败/超时/缺usage推断免费。不得接收raw provider body、Error/cause、Authorization、签名链接等不安全payload。
3. completion仅接受经验证的 `ModelReply` 私有投影（有界assistantText、完整toolCalls/finish），按该attempt在prepare时冻结的action身份摘要验证tool/action/input身份及现有私有数据规则。`AgentRun.plan`可被替换，迟到回复不得使用当前新plan代替原摘要；plan改变只阻止新gate，仍允许原句柄对原请求记录已验证completion/usage事实。无效回复仍可保存固定失败和用量事实，但不能存污染正文或执行工具。不得保存思维链。它供未来同请求恢复读取，本批不调用saveModelTurn或任何工具。
4. `not_submitted`为最终无发送证据，input/output占用释放，usage为null且来源准确；次数不回补。`response_received`可保存completion但usage缺失/无效时仍保留原token占用并标记未知。`unknown`同样保留。**存在任意submitting/unknown或usage未知的已发attempt时，不允许新的dispatch**；历史completion可重放，但不能把重放当新调用。
5. 完整usage严格验证安全整数、input+output=total、cache一致性，保留来源 `provider_reported`（非已核实账单）；按实际input/output结算token占用并释放差额。任何维度超预留/授权时必须保存完整实际usage并标记overage，后续prepare/gate停止；不能截断成上限、丢弃事实或把超额算成负释放。金额始终不存在，不以token值假冒费用。
6. 未收到终态的submitting可由当前lease显式标记unknown；unknown不是允许重发的终态。可信原句柄的迟到Response/确切not_submitted证据可收敛原attempt并按上条规则结算，不要求旧lease仍活跃。确切终态一经记录不可覆盖：同规范证据摘要幂等、矛盾结果冲突；已记录Response后禁止降级为not_submitted。unknown重复可幂等，不得覆盖已有终态。
7. 为保持范围清晰，本批不提供人工“清零未知成本”、新的retry attempt、补账查询或更新已记录终态usage接口；缺usage一直保守阻挡后续发送，未来真实凭据/供应商核对流程另定。不把其他请求的receipt嫁接到原attempt。
8. 读取端口必须显式owner/run，返回有界快照/单attempt，外人固定not_found且不写任何行；无公开SSE/HTTP投影。敏感私有completion只能由此内部同owner读取，本批不得进入日志/冻结报告。

## 6. 事务、停止和兼容性

- 写入沿用 `lockRun` 的 User→Run→旧approval/step/reservation锁序，再按稳定ID锁新授权/attempt；不先拿新表锁再请求旧锁。可只读导入 `lockRun` / `databaseNow`，不能改其旧语义。所有写入必须原子，不以进程Map/先查后写替代数据库约束。
- lease有效性读取同一事务的DB clock。新仓库不修改core run的status/revision/model_calls/lease，不创建model turn或旧event；侧车有自己的revision。旧core继续忽略新增表，原工具授权/账本完全独立。
- mutation接受可选AbortSignal；开始、拿到所有锁之后、最后一次提交前检查。停止导致事务回滚，不能出现等锁后已经放弃等待却继续授权gate/结算。提交前最后检查是可撤销边界，已进入commit不承诺撤销。使用明确有界事务（与原core maxWait/timeout不超过15s+15s），调用方实际等待事务结束，禁止race返回冒充清理。
- 只记录固定安全错误和统计，无原始DB异常、私人prompt/回复、credentials、datasource URL。日志/交付可记录测试计数、摘要和清理布尔值。
- 新migration需证明完整链在新PG应用成功、数据库约束拒绝跨owner/run/turn和非法token量/计数，已存在核心表/数据语义不变。client生成由本批唯一负责人串行执行后冻结，其他专项不得同时生成或测试DB。

## 7. 必须实际验证的行为

1. 纯合同校验、无IO构造、授权权限/幂等/撤销/过期/plan变更；旧工具审批不能当新模型授权。数字边界、固定错误、私有数据保护及usage不一致/缺失/超额。
2. 真实core顺序形成历史attempt，再让双Prisma client对当前同一turn并发prepare/gate：历史占用参与剩余额度，同turn只有一条/一份占用/一次dispatch，异参冲突；prepared经新fence接管仍原attempt，同run更换授权不能重置。冻结core不支持两个同时latest sampling turn，禁止用这种不可能状态声称业务并发通过；人工跨turn/owner行仅用于FK/CHECK约束反例。
3. 用真实core创建run/lease/sampling turn：DB重连与重建仓库恢复submitting/unknown不获新发送权；回复保存到新表后模拟在core保存前崩溃，重建仓库取回同completion，桩发送计数仍一次。此只验证独立原语，不接旧runner。
4. 同锁竞争cancel/revoke/plan与gate，过期fence不可提交；原提交句柄迟到证据可在新fence/取消后落原attempt，不写旧core。相同receipt重复幂等，矛盾结果拒绝，已有Response拒绝not_submitted，缺usage/unknown不自动释放或补发，真实超额保留并阻断。
5. 用实际PG锁屏障验证等待锁时signal中止→事务结束/零副作用，不能只靠固定sleep假定窗口；失败/中止后所有client disconnect、helper PG停止且目录清理。全部实际Promise结清后退出。
6. 新migration及generated client改变了共享基础：实施方在独占DB下运行新增专项及既有core/session最小兼容回归，记录命令/通过失败跳过/退出码；无需重跑UI浏览器或无变化视频广泛回归。统筹最终可串行选择core/session/image/app代表性DB兼容与全局typecheck，不把一次新表纯测试当全部兼容验证。

交付：接口/状态转移和信任边界说明、schema增量及migration、准确测试/清理日志、源码测试与schema/migration的SHA冻结清单。最后明确保持冻结、释放PG/client时段并等统筹实际验收；不得自动接入sampler/生产或继续下一批。

## 执行记录

- 实现 `apps/web/lib/agent-model-ledger/{contracts,validation,rows,repository}.ts` 与目录 README：显式注入 Prisma client，导入/构造无 IO；独立 session 模型授权、单 turn attempt、唯一提交门、明确 prepared 放弃、unknown、原句柄迟到回执及同 owner 内部读取。完整授权幂等请求含首次 CAS，后续 core revision 变化不影响原请求回放；每 run 单授权，次数永不回补。预留/实际 token 分维度结算，汇总使用 BigInt 十进制字符串，超额事实完整保留。
- schema 只追加两个模型和 Run/Turn 三个虚拟反向字段；新增 `20261017120000_agent_model_ledger/migration.sql`。复合 FK、唯一键和 CHECK 覆盖归属、turn、数字及状态相关占用。独立审查发现 SQL NULL 三值逻辑漏洞后，两个复合 CHECK 改为显式 `IS TRUE`，并实际验证 NULL fence、NULL digest 和空 JSON 证据均被拒绝。
- 新增 `agent-model-ledger-validation.test.ts`、`agent-model-ledger-postgres.test.ts`、`agent-model-ledger-locks.test.ts`。纯验证补齐稀疏数组/继承权限/getter 拒绝、私有污染投影、MAX_TOKEN_LIMIT、MAX_SAFE_INTEGER 与精确汇总。实际 PG 用真实 core 顺序形成 turn、双 client、重建仓库和 pg_locks/pg_stat_activity 屏障，验证单次 gate、历史占用、迟到事实、不改 core、未知阻挡、约束反例与 abort 回滚。
- 最终命令（`apps/web` cwd）：`node --import tsx --test --test-concurrency=1 scripts/tests/agent-model-ledger-validation.test.ts scripts/tests/agent-model-ledger-postgres.test.ts scripts/tests/agent-model-ledger-locks.test.ts scripts/tests/agent-core-postgres.test.ts scripts/tests/agent-session-postgres.test.ts`。实际 **47 tests / 47 pass / 0 fail / 0 cancelled / 0 skipped，exit 0**；其中新增专项 28 项、既有 core/session 兼容 19 项。完整输出在 `.codex-tmp/commerce-agent/core/w5b/frozen-tests.log`。新增测试数包含容器 test；既有测试文件与断言未改。
- 严格局部 tsc 明确列出四个新 TS 源码与三个新测试：`--noEmit --strict --skipLibCheck --esModuleInterop --target ES2022 --module esnext --moduleResolution bundler`，exit 0。全局 typecheck 按本批规格保留给统筹串行运行；没有重跑 UI/视频广泛回归。
- 隔离工具 `prisma-tooling.cjs validate/diff/generate` 均实际 exit 0、`cleanup=true`；无 `.env` ASCII 临时目录、OS 环境白名单与固定本地不可连接占位 datasource。generate 仅由主实施方串行运行。generated schema 经 Prisma 格式化并含隔离复制时的绝对 output 路径，去除该行及格式空白后与当前源 schema 一致；哈希分别冻结。
- 旧源码/测试冻结清单核对 42 项无变更，16 份旧 migration 无变更；移除新增虚拟反向字段与两模型后原 schema 完全一致。所有测试 clients 在 finally disconnect；helper 正常返回，实际 PG 临时目录、W5B Prisma 工具临时目录与 helper postgres 进程均为 0。清理证据在 `final-isolation-audit.json`，源码/测试/schema/migration/client 冻结在 `freeze.sha256.json` 与 `generated-client-freeze.sha256.json`。
- 子任务使用实际 spawn 参数：纯校验、Prisma 隔离脚本、PG 测试和校验复核为 `gpt-6-sol / medium`；最终跨模块只读审查为 `gpt-6-astra / high`。主实施方拥有 schema/migration/client、仓库实现和最终接受决定；子任务未运行 DB/client 生成。已复核最终实现，无剩余重要阻塞项。
- 未触碰用于复刻目的的 Hypit 源码：**否**。未读真实凭据、未进行真实模型/供应商/生产数据库请求，未新增依赖，未改旧 runner/sampler/session/UI/jobs/video，未 commit/push/部署。旧 runner 尚未接入本账本，不能据此声称其重复模型请求缺口已解决；用量仍非账单、金额或退款证据。
- 需要用户拍板的问题：无。本批保持待验收与冻结，释放本地隔离 PG/client 生成独占时段，等待统筹验收及下一批明确派发，不自动接线或推进下一阶段。
