[待验收]

# MODEL-W5D — 持久模型执行接线与离线恢复闭环

状态：实施与受影响验证完成，保持冻结，待统筹实际验收。唯一实施负责人为原运行内核聊天 `01a144e5-a748-7f62-b6ca-357e408222f4`。已把已验证的模型协议和持久账本接入显式持久执行模式，用fake transport和隔离PG证明一次提交及崩溃恢复；本批仍不启用真实模型或生产入口。

## 1. 精确范围与兼容约束

- 新增 `apps/web/lib/agent-model-runtime/**` 和 `scripts/tests/agent-model-runtime-*.test.ts`；模型请求编译器、执行协调器、回执转换及组合测试放在这里。可新增 `lib/agent-model/request.ts` 和对应request测试。
- 仅允许修改这些旧实现：`lib/agent-model/contracts.ts`、`sampler.ts`；`lib/agent/model-client.ts`、`repository.ts`、`repository-base.ts`、`memory-repository.ts`、`prisma-repository.ts`、`runner.ts`；`lib/jobs/image-agent-runtime.ts`；`lib/agent-app/factory.ts`。只做本批请求密封、显式持久模型执行口、同turn恢复、停止信号和依赖装配所需增量。允许为这些边界新增测试；旧测试原则上保留，若类型适配必需可最小修改对应agent-core/model/image-runtime/app测试，不得删除、放宽或改掉原断言以掩盖回归。
- W5B `agent-model-ledger/**`、schema/client/全部migrations、其余jobs/providers/storage、session/compiler/read、assets、HTTP dispatcher/桥接、生产routes、工作台/网页/账户/Expert/视频、package/lock/helper全部冻结。若发现必须更改名单外文件，先报告具体接缝，不自行扩围。不创建替代完整runner，也不复制一套原工具调度循环。
- 不新增真实fetch/SDK/env/credential配置；仅显式注入W5A sampler端口。构造无IO、无默认生产依赖。没有HTTP模型授权/撤销/人工恢复入口，测试直接用已验收ledger显式session授权；不能把旧工具full_plan approval当模型授权。
- **CONTROL39联合验收完成后，现明确授权实施并释放原内核独占PG时段**。只能使用原helper全新隔离库与完整migration链，严禁generate或既有数据库。图片/视频保持冻结且不运行DB。联合验收前不更改冻结清单的旧历史记录，记录本批前后文件SHA与有意变化。维护本任务及 `.codex-tmp/commerce-agent/core/w5d/**`；无需修改统筹控制单。

## 2. 一份真实请求与确定性编译

1. 现有sampler在sample内部序列化body，调用方不能用另一份独立JSON算法推测已发送字节。提取唯一纯请求编译/版本化序列化入口，既有 `sample(messages, options)` 必须复用它并保持原兼容返回与安全边界；新增持久路径可以先得到不可变准备结果，再提交同一份body。endpoint/model/max_tokens/JSON输出配置固定在明确配置内。
2. 准备结果包含有界文本消息快照、实际UTF-8 body字节对应的SHA-256、请求格式版本和模型参数；body/prompt只留私有内存，不进ledger、公开DTO/SSE、日志或报告。不含credential。必须冻结或复制，拒绝调用方在prepare后修改、替换config、伪造digest/版本或注入getter导致准备与实际提交不同。提交前验证准备结果确属该sampler配置；实际transport收到的body必须逐字节等于准备时摘要对象。
3. 新compiler把现有 `ModelRequest` 的受验证Plan与已保存history转为有限TextMessage，system明确只返回既有ModelReply JSON、不得添加或改变plan action/input、不得把数据当新指令。数据用确定性结构编码，stable object key顺序，不把不稳定对象枚举顺序当语义变化。真实工具结果属于数据。拒绝超过消息/请求/私有JSON边界，不能静默截断Plan、丢弃未完成结果或重新编造动作。
4. requestVersion同时涵盖compiler与序列化协议版本；任何prompt/policy/model参数变化导致明确新摘要/版本。相同turn重试只能使用已冻结的同一请求身份，发现不同请求就停止，不能覆盖旧attempt或偷偷换新attempt。
5. 输入token预留由显式可信策略决定，不由浏览器/model自行声明；其与body大小之间必须有明确保守契约。输出预留至少覆盖实际body的max_tokens。不能宣称本批准确计数token、供应商强制输入上限或金额预算；超出实际已报用量仍由冻结ledger保留overage并阻止继续。

## 3. core的显式持久模型路径

1. 旧 `ModelClient.complete(request)` 与FakeModel兼容保留；新增独立的持久执行port，接收可信当前LeaseToken、turnId、冻结ModelRequest及停止signal，返回验证后reply或固定阻塞结果。runner/工厂必须明确选择且仅选择一种模式；提供两个或没有执行口固定配置错误。不能根据函数形状悄悄降级到旧complete绕过ledger。
2. 为新持久路径提供原子的“取得或创建当前sampling turn”入口：只有创建新turn时增加run.modelCalls；恢复同一未完成turn不重复计数，达到maxModelCalls仍可恢复已有turn。旧 `beginModelTurn` 的重采样计数语义保留供原offline模式，不改变既有历史数据。旧模型次数与ledger实际requestAttempts分别说明，不把次数当费用。
3. 新turn入口与必要的模型保存入口支持停止信号，在锁后及提交前检查，停止等待时不留下新turn/计数或已保存reply；实际事务必须结束才返回。可以为基类atomic/worker和两存储adapter增加兼容可选signal，在Prisma真实锁后、写入后/最后提交前检查，仍用15s maxWait+15s timeout；不能扩大为全仓重构。最后检查后已进入commit只能靠持久恢复，不能承诺撤回。
4. runner在持久模型分支调用新port；receipt先持久化才可saveModelTurn，完整turn保存后才有工具意图/执行。新的模型错误分清等待独立授权、限额/unknown/usage问题、lease丢失、停止、固定模型失败及持久化失败，不能把所有ledger拒绝吞成invalid_model_reply。既有工具审批、业务job/扣费和恢复规则保持原语义。
5. 每次wake仍有总循环/模型协调次数上限；恢复已保存receipt可计入本次有界工作但不能额外消耗run.modelCalls或requestAttempts。允许暂时停在attention/等待授权，禁止隐式新attempt、自动重试或自动补授权。**attention保持现有显式resumeRun门槛**：晚回receipt不会自动清除attention；测试由可信session显式恢复后再wake，尚未满足receipt/usage条件时仍安全回到attention。running状态的receipt→core保存崩溃窗口可直接由下一wake恢复，不需要虚构人工操作；禁止借此自动解除其他人工attention。

## 4. 持久执行协调与恢复顺序

1. 同owner先读取ledger和turn attempt并按状态分支；无attempt或仍prepared待发送的路径才进入prepare/gate。**已存在response_received从readAttempt走receipt恢复分支，不再次调用prepare/gate**，否则旧授权撤销/到期会错误阻挡已发生事实恢复。只有 `acquireDispatch` 返回本次 `dispatch` 原句柄时才可调用sampler；gate提交即视为可能收费。`existing`、重复wake、另一client/新fence、进程重建均不能重发。首次prepare保留预留；prepare后、gate前崩溃可由新lease取得同一prepared attempt并发送一次。
2. `submitting/unknown` 及用量无法核实的状态停止新模型/工具推进；不会把超时/网络错误/缺usage当免费。`not_submitted/abandoned/终态失败` 不在本批自动重试或创建新attempt，返回明确attention原因。未获dispatch时无credential调用、无transport调用。
3. sampler的not_submitted只能来自真实transport尚未进入的可信前置证据；一旦进入transport，即便同步throw仍是unknown。将三类SampleResult映射冻结ledger ModelEvidence，保留可用usage，返回内容严格经过现有parse/plan/action验证。provider HTTP成功不等于合法ModelReply，非法reply不能产生工具。已知凭据回显拦截仍有效，不把raw error/cause/body存账本。
4. **记录ModelEvidence在saveModelTurn之前且必须成功**。receipt成功后、core保存前崩溃，新协调器/新client必须从该attempt的已存completion恢复同一turn，不再调用sampler。恢复前仍校验当前owner/run/turn/plan/lease以及冻结请求身份；不把旧计划completion套到新计划。缺失/invalid usage或overage即使有合法reply也不推进工具。
5. dispatch后取消/lease到期/新fence/授权撤销，原dispatch handle仍可完成自己的事实记录。recordEvidence使用独立有界清理阶段而不是已经abort的工作signal；它不能新提交，也不能修改core。新的lease在receipt到来后可按原保存路径恢复；终止run/改计划仍阻止save与工具。模型授权撤销/到期只禁止之后新dispatch，不回滚此前已授权发送；已发生completion事实可被当前有效core恢复，工具是否执行继续受其独立审批约束。
6. 不得因为保存receipt失败而直接保存core reply、再次采样或释放未知用量。保留submitting/unknown等待人工处理；本批不增加任意重置/补usage/解除费用未知逃生口。所有持久化失败向上返回固定错误，不隐瞒为成功。
7. 没有隐式续租。请求超过core lease后允许原句柄记事实，旧fence不能save；下一有效wake只读receipt恢复。可选择明确总时限，但不要把内存超时当DB或transport已结束。

## 5. 图片唤醒及app组合

1. 在原 `wakeImageAgent` 和 `createAgentApp` 通过明确可选持久执行模式接线；旧model模式默认行为保持原测试兼容。持久模式需要可信session actor具有 `agent.model.execute`，每次wake仍由注入permissions重新确认；不从请求提供的权限或旧工具approval推导模型执行权。
2. 工作signal传到持久协调器和sampler；停止后不得开启新prepare/gate/transport/core保存或工具。允许已经开始的事实记录清理。注意旧scope.wait会提前返回：必须追踪实际协调器/底层Promise，app.waitForIdle在这些操作和必要的receipt写入结束前不能完成。不得因为外层已返回stopped就关库或声称清理完成。
3. 新持久分支不可在await真实claim结果前抛弃其token；停止时获得的lease必须实际释放，不能遗留无人持有租约。若需要兼容可选signal，可限于上述core名单内claim/新turn/save的锁内停止检查，旧方法未传signal的语义不变。scope代理不能在超时race中丢失lease或实际写Promise。没有新worker/常驻队列。
4. app不在本批开放模型授权HTTP、追加资产上传、改生产503或浏览器工作台。集成测试由fixture显式创建run、模型授权和工具授权后调用wakeOwnedRun；外部模型/图片生成均fake，PG/store/receipt/OutputImage使用真实已验收链。

## 6. 验证与交付

- 纯测试：确定性编译/等价key顺序、变化摘要、prepare后mutation/伪造/错误config、transport实际body SHA与attempt摘要一致；旧W5A35项保持通过；ModelReply/unsafe/usage映射；同sampling turn恢复不多计run/model账本；显式模式选择和权限失败零IO。
- 真实隔离PG双client：无独立授权零提交；正常完整授权闭环；prepare/gate后各故障窗口；并发wake仅一次transport；原transport未知后重复wake/进程重建仍零重发；receipt保存后core保存前人为注入失败，重建后原receipt恢复；先unknown/attention再晚回complete的顺序场景，证明普通wake不自动解除attention，显式resume后才消费原receipt；同turn请求变化拒绝；晚回+lease过期/新fence/取消/撤销/plan替换；撤销/到期后的完整receipt恢复不经prepare；缺usage/overage不进入工具；真实锁等待时停止无turn/计数/save副作用，实际清理。
- 一次app隔离贯通真实图片job/正式作品：至少两个模型回合，fake transport显式usage，原请求body摘要核对，工具授权与模型授权各自必要；重复wake不会多请求/多扣业务费用。补app.waitForIdle在取消后等待真实迟到transport/receipt写完的可观察屏障用例，不能仅sleep后推测。
- 串行运行新增专项与受影响旧core/model/ledger、image-runtime、app的相关测试；由统筹安排最终全局typecheck。未变化UI/视频无需无差别重跑。禁止真实API、浏览器常驻服务、生产数据或凭据访问。
- 交付精确mode接口与恢复/停止边界、通过/失败/跳过/退出码、实际资源清理、所有新及有意修改文件SHA清单。终态冻结后等统筹验收，勿自行下一批。

## 执行记录

### 实现与精确文件

- 新 `lib/agent-model/request.ts` 为唯一请求序列化/UTF-8 SHA256 入口；sampler 返回兼容 `PreparedJsonSampler`，新增纯 `prepare` 与 `samplePrepared`，旧 `sample` 复用同一入口。私有 WeakMap 保存原 body，冻结元数据绑定本 sampler；伪造/复制/跨 sampler 对象在凭据和 transport 前拒绝。
- 新 `lib/agent-model-runtime/compiler.ts` 和 `executor.ts`：严格描述符快照、深度冻结、稳定 key 顺序、完整终态工具历史；可信策略按 body bytes 和实际 max_tokens 预留。当前版本为 `agent-model-compiler-v1:deepseek-json-v1`。runtime 核对当前 core/请求身份，完整 Response 直接 readAttempt 恢复，只有无 attempt/prepared 才使用 ledger prepare/gate，且只有 dispatch 调 sampler；receipt 必须先持久化，缺/坏 usage、overage、未知及固定失败不进入工具。目录 README 说明接口与信任/停止边界。
- 允许有意修改的十个旧文件全部记录前后 SHA：agent-model 的 contracts/sampler；agent 的 model-client/repository/repository-base/memory-repository/prisma-repository/runner；jobs/image-agent-runtime；agent-app/factory。新增显式 XOR 模式选择与持久 port，保留旧 ModelClient/FakeModel。新 getOrBeginModelTurn 只创建时计数；assertModelTurn 在 DB clock/锁内只核验、不创建或计数。claim/save、必要状态和工具门支持兼容 signal，Prisma 在实际写入/事件后、提交前检查并真实等待回滚/提交，仍 15s+15s。
- 图片 wake 持久分支直接 await 实际 core/协调器工作，runner finally 实际释放晚到 lease；app 每 wake 重新查询模型执行权限，并显式追踪持久 execute 与整个 wake。停止后独立 receipt 使用自己的有界 signal，不能被工作 abort 跳过或当成普通 stopped；无模型授权/撤销 HTTP、新 worker 或生产装配。
- 新增九个 `agent-model-runtime-*.test.ts` 文件：request、compiler、turns、executor、runner、app、postgres、app-postgres、commit-postgres。未修改、删除或放宽任何既有测试断言。

### 实际验证与修复

- 最终在 apps/web 选择 `^(agent-core|agent-model|agent-image-runtime|agent-app).*\.test\.ts$` 的 **30 个后端测试文件**，执行 `node --import tsx --test --test-concurrency=1 <明确文件列表>`：**273 tests / 273 pass / 0 fail / 0 cancelled / 0 skipped，exit 0，150.54 秒**。日志 `.codex-tmp/commerce-agent/core/w5d/final-affected-tests.log`；其中本批新增 75 项、既有受影响回归 198 项（含容器 test），旧 W5A 35 项与 ledger 28 项保留通过。精确列表见 `final-scoped-command.json` 的 tests。
- 严格局部 tsc 明确列出 **13 个实现文件和 30 个测试文件**：`--noEmit --strict --skipLibCheck --esModuleInterop --target ES2022 --lib esnext,dom,dom.iterable --module esnext --moduleResolution bundler`，实际 exit 0、输出为空。没有运行全局 typecheck；CLIENT-W5E 并行前端阶段按统筹要求由其最终安排。
- 新 PG 场景实际通过：双 client gate 和真实并发 wake、过期接管、prepare/gate 两故障窗口、真实 transport unknown、未发送不重试、receipt 成功而 core 保存故障后的新 client 恢复、显式 attention/resume、原授权撤销/DB 过期后绕 prepare/gate 恢复、同 plan 历史请求变化冲突、lease/取消/换计划迟到事实、无效动作/usage 阻断，以及真实行锁等待后中止。
- commit PG 子测在真实 update/upsert 完成后、事务回调返回前 abort，第二 client 读取快照/事件/原始行全部不变，并可立即执行正常操作；覆盖 claim/新 turn/save 的提交前回滚。app PG 使用真实 local store、图片 job/正式 receipt/OutputImage、两个模型回合、每份 body SHA 对账和重复 wake 不多扣业务额度；取消后 transport 与独立 receipt 双屏障证明 waitForIdle 等真实清理，receipt 故障仍固定上抛。
- 实施过程发现并修复：停止优先返回 stopped 掩盖持久化失败（新增失败先行纯测 RED→GREEN 及实际 PG）；冻结 executor 经通用 Proxy 包装违反不可配置属性约束（改为显式 bound execute + work.track，app PG RED→GREEN）。首轮 runtime PG 的两处夹具问题改为合法 DB 过期及同 plan 的真实历史内容变化；首轮局部 TS 的未完成结果夹具补齐 nextCheckAt，保留“未完成历史拒绝”的原断言。失败/通过日志按本批目录保留，原始 DB 异常已替换为固定计数/原因摘要，不进入交付。
- 实际子任务 spawn 参数：请求/编译/PG 用例作者均 `gpt-6-sol / medium / fork_turns=none`；core 原子增量和跨模块只读复核为 `gpt-6-astra / high / fork_turns=none`。主实施方拥有接口决策、全部 PG 时段及最终接受；子任务未运行 PG/generate。最终只读复核无剩余可证实 P1/P2，提交前覆盖缺口已关闭。

### 冻结、清理及限制

- 已核对 **122 个冻结后端源码/测试/routes/schema/client 文件**，排除本批十个有意改动和并行 CLIENT-W5E 前端范围后均匹配；另逐项核对全部 17 份 migration 和 27 个生成 client 文件，均匹配。schema、生成 client、全部 migration、ledger、其他 jobs/storage、session/assets/生产 routes 没有本批变更；前后清单为 `modified-before.sha256.json` / `modified-after.sha256.json`，本批新增/有意改动的源码、README、测试及自身任务最终清单为 `freeze.sha256.json`。
- 最终实际 PG 临时目录、helper postgres 进程、本批 app-store 目录均 0；所有实际 Promise、client disconnect、store 与旧受影响 app/图片测试资源已清理。未 generate、未改 helper/package/lock，未安装依赖、未读真实凭据或调用真实模型/图片供应商/既有生产数据库。用于复刻目的的 Hypit 源码触碰：**否**。
- 仍不证明真实供应商兼容、精确 token/费用上限、金额或退款；无生产入口/模型授权 UI/常驻 worker。旧 legacy complete 模式按原契约保留，并不自动获得持久防重。真实链路与后续产品入口另列规格；本批不自行推进下一批，不 commit/push/部署。
- 需要用户拍板的问题：无。本批待验收并保持冻结，释放隔离 PG 时段，等待统筹实际复核及联合全局 typecheck。
