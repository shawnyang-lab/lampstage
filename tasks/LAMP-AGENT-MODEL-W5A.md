[待验收]

# Agent Wave 5A：模型 JSON 采样协议与离线传输验证

依据：当前 core 只持久化 modelCalls 次数与完整回合，没有模型请求/usage/货币预算；未保存的 sampling 回合可能再次调用。session compiler 仍只允许 offline planner。下一步先实现可被后续持久调用层使用的独立协议，不直接将收费模型接进运行内核。

## 所有权与范围

- 由原运行内核聊天负责。只新增 `apps/web/lib/agent-model/**`、`apps/web/scripts/tests/agent-model-*.test.ts`、本任务单及 `.codex-tmp/commerce-agent/core/w5a/**`。
- 冻结 core/session/read/app/jobs/client/工作台/旧LLM/provider/视频/Expert/生产routes、schema/migration/generated client、package/lock/helper/部署；不得修改或启用它们。
- 本批无 DB、浏览器或外网测试，无真实模型调用、凭据读取、环境配置访问、安装依赖、generate、commit/push/deploy。UI-W4C 的真实浏览器/隔离PG继续归原图片专项独占。
- 只做低层 `sample()` 协议，不实现/导出能直接注入现有工厂的 `ModelClient.complete()`，不把收费 planner 伪装成 `mode: offline`。不新增生产入口或自动调用。后续持久请求claim/预算/审批、ModelRequest投影和受控装配另批实现。

## 1. 官方协议及明确配置

- 依据官方 DeepSeek Chat Completions 和 JSON Output 文档（统筹2026-10-17核对）：
  - https://api-docs.deepseek.com/api/create-chat-completion/
  - https://api-docs.deepseek.com/guides/json_mode/
- 本批窄支持官方非流式 JSON 输出：`POST /chat/completions`，`stream: false`、`response_format: {type: json_object}`、`thinking: {type: disabled}`、显式正整数 `max_tokens`。messages 必须包含要求返回JSON的系统提示。这里不是所有“OpenAI兼容接口”的兼容承诺，不加入 Responses、streaming、tools、vision、任意额外参数。
- 端点由可信宿主显式给定，当前仅接受准确 `https://api.deepseek.com/chat/completions`（无userinfo/query/fragment/其他路径）；模型显式选择官方当前 `deepseek-flash` 或 `deepseek-v4-pro`，无默认值/自动切换/探测调用。响应model必须与请求匹配，错配记固定错误，不静默接受降级。
- 固定端点与模型是协议profile，不代表用户已授权调用。请求体来自本批受限类型，不接受任意headers、endpoint、body扩展。不得调用旧 `chatEndpoint/chatApiKey` 或读取任何环境变量。

## 2. 低层采样契约

1. 构造器必须显式注入 transport、credential provider、endpoint/model、请求/响应实际字节上限、总时限和maxTokens；没有global fetch/SDK/env后备。构造/导入零IO。transport使用明确fetch式接口，始终传`redirect: error`与内部AbortSignal，不跟随重定向，不内部重试任何POST。
2. `sample` 接收由未来可信调用层构造的私有文本 messages（只支持 system/user/assistant），以及可选AbortSignal。不接受owner/价格/审批字段，不提供对外HTTP入口。本批不接收或透传完整ModelRequest/Plan/工具参数；未来调用层负责最小投影。限制消息数量、各content长度、总UTF-8请求字节与嵌套对象，拒绝未知字段/role、空白内容、URL附件、多模态和原型异常。要求至少一个system message和明确JSON指令。
3. 返回受限结果，例如成功 `{status: response_received, json, usage, providerRequestId, model}`；失败 `{status: not_submitted|unknown|response_received, code, usage?}`。`not_submitted`严格表示尚未调用transport；`unknown`表示已调用transport但尚未取得Response；`response_received`表示已取得Response（包括非2xx、坏body、超限），成功仍须完整验证。状态描述本地请求/响应证据，不表示收费、退款或业务成功。返回的json仍是未知外部数据，必须通过本地JSON大小/深度/安全校验；不强转成ModelReply或执行工具。
4. 本批只接受一条index=0的assistant选择，finish_reason必须stop，非空content必须严格JSON对象。拒绝length/空白/多choice/未知model/错误role/tool_calls/流式或非JSON媒体类型。禁止修补markdown fence、截断JSON或用reasoning_content作为正文。思维链/任意上游extra字段不进入返回值、日志或报告。只投影被明确验证的字段。
5. usage单列，不能塞进严格ModelReply。只保留provider_reported的非负安全整数input/output/total/cache计数；缺失值为null，不是0。校验total=input+output、cache<=input、可用cache hit/miss与input的一致性；坏/冲突usage标记invalid/unknown并保留明确状态，绝不假装实际费用为0。成功内容可独立于usage完整性，但报告必须能区分完整/缺失/无效usage。不得计算或声称真实账单，也不做价格抓取。
6. providerRequestId只取实际completion id的受限标识形状，返回上限固定；不能把任意上游header/响应原文作为可公开错误。除最小验证字段外不保留供应商对象。
7. 所有错误为固定代码；不得在Error.message/cause、console、结果、快照、交付报告保存凭据、Authorization、上游原文/URL、messages全文或思维链。测试使用明显离线假凭据且不打印其值；不问用户要key。

## 3. 时限、发出边界与清理

- 全部本地输入/配置校验与已abort检查发生在获取凭据/transport之前。credential provider必须显式接收AbortSignal，失败或停止后不调用transport。header只在发出前本地构造，credential不能进入配置序列化/错误对象。
- 有一个主动执行总deadline覆盖credential获取、发出、响应body读完与解析；timeout/外部abort停止后续操作并取消reader。不能只对响应headers设timer，也不能按Content-Length信任大小，必须逐chunk累计实际字节并在超过上限时cancel。
- transport调用前再次检查停止；一旦调用transport，即使同步抛出、断连/timeout/非2xx，也保守不宣称“绝未发送/免费”。只有本地校验/凭据/发出前中止可not_submitted；响应存在与是否解析成功分别表达，不能把HTTP400/401等自动当成免费或释放预算的证明。
- 不内部自动重试429/5xx/网络错误/无效正文。重复sample是另一次调用，本批没有持久幂等或缓存，文档和测试必须明确这一点。
- 注入端口必须在abort后有界结束。sample返回前等待自己已启动的credential/transport/reader取消与实际操作settle；允许明确清理宽限，active deadline不等于总退出时间。禁止只用Promise.race丢弃晚回操作并声称清理完成。恶意永不settle注入端口不在支持契约内；测试用可控且最终释放的故障Promise证明晚回不会再解析/发送/返回成功。

## 4. 必须验证

- 导入/构造零请求；默认配置不存在；非法endpoint/model/messages/参数、超字节、已abort等发出前失败；credential尚未成功时transport次数0。缺依赖失败关闭。
- 对照官方形状的离线fixtures：请求固定字段、JSON指令、显式maxTokens、关闭thinking/stream与无额外工具；成功对象/usage完整、缺失、坏计数与缓存矛盾；response model错配、finish length、空/非法/数组JSON、多choice、未知字段/思维链不泄漏。
- 单次失败最多一个transport调用，429/5xx/timeout不重试；同步抛错仍unknown。重复sample不能假称同turn/幂等免费。本批没有真实turnId计费语义。
- 响应大chunk、缺/假Content-Length、慢header、慢body、abort于credential/调用前/body途中、取消/晚回实际清理；确认停止后不执行后续credential/transport/解析。
- 错误体/credential异常包含哨兵私密文本时，捕获返回值、错误和console证明不回显。不要将哨兵写入交付日志。
- 用独立fake transport和本地ReadableStream验证，不启动真实HTTP或DB，不覆盖冻结模块断言。局部类型检查允许新目录专用tsconfig；最终全局typecheck由统筹在其他批次也冻结后执行。

## 5. 交付与后续门槛

- 实际纯测试命令/计数/退出码、局部类型检查、改动清单、限制及SHA-256冻结清单；任务改待验收。没有实际运行不得声称兼容供应商实测。
- 明确尚未实现：持久采样request/receipt/usage、原子token/货币预算和审批时机、跨崩溃未知费用恢复、真实ModelClient/planner适配、图片视觉输入/品牌规划、生产装配与真实小样。`maxModelCalls` 不能代替这些门槛。
- 不读取或复制Hypit上游源码；需要改变冻结接口时给最小具体问题，等待统筹分配，不自行扩权。

## 执行记录（2026-10-17，MODEL-W5A）

低层 JSON 采样协议、严格投影及离线传输合同已实现并冻结，等待统筹验收。本批没有接入运行内核、planner 或生产入口。

### 实现与文件

新增产品文件6个，全部位于 `apps/web/lib/agent-model/`：

- `contracts.ts`：独立 `JsonSampler.sample()`、显式配置/端口、三种传输证据状态、usage与清理证据类型。没有 `ModelClient.complete()`，也不引用冻结内核接口。
- `validation.ts`：准确端点和两个明确模型、依赖齐全、配置安全整数、消息数量/长度/原型/自有数据字段、纯文本及 system JSON 指令校验；复制配置与消息后冻结。拒绝附件式输入、嵌套内容及未知字段。构造器缺依赖或坏配置时 sample 失败关闭，没有默认 fetch/SDK/env。
- `lifecycle.ts`：总 deadline、内部 AbortSignal、实际待结束操作集合、停止与清理。凭据、transport及reader操作均跟踪真实 Promise；超时后停止生产性工作，再等待已启动操作和取消实际 settle。
- `sampler.ts`：固定非流式 JSON POST、Bearer 头只在发出前构造、实际请求/响应字节累计、逐chunk读取、严格UTF-8解码、解析前后实际时钟校验、固定错误投影、不重试POST。在清空本次credential前逐项检查拟返回的投影；已知credential若出现在解码JSON键/值、嵌套数组、id/model/usage或原始值字符表示中，丢弃整个投影并返回 `response_received + unsafe_response`。检查不依赖JSON序列化后的includes。日志只含固定前缀和错误枚举，不含原异常、凭据或正文。
- `projection.ts`：仅接受准确模型、受限completion id、一条 index=0 的assistant choice、stop及严格JSON对象；拒绝工具调用、截断与markdown修补。外壳额外字段和reasoning_content不投影；正文按本地深度/节点/字段/字符串/数字及危险键限制重建，仍作为未知JSON交给未来调用层验证。
- `usage.ts`：provider_reported 的input/output/total/cache五类计数；完整、缺失、无效分开表达。核对缓存别名与各部分计数的可行性，缺失字段保持null，矛盾用量为invalid且计数全部null；不计算价格或账单。

新增测试4个：

- `apps/web/scripts/tests/agent-model-sampler-contract.test.ts`：10项合同测试，包含两个模型的明确成功profile、18个坏配置变体、14类非法消息、零默认IO、固定请求形状、HTTP/响应错误、usage状态及不重试。
- `apps/web/scripts/tests/agent-model-lifecycle.test.ts`：12项生命周期测试，包含凭据/headers/body的deadline和外部abort、发出前停止、晚回Response取消、reader.cancel实际等待、真实字节边界、坏UTF-8、配置/消息快照及隐私哨兵检查。
- `apps/web/scripts/tests/agent-model-projection.test.ts`：8项投影测试，包含严格JSON、供应商extra隔离、安全整数/缓存一致性及3125种部分计数组合与独立完整解集的比较。
- `apps/web/scripts/tests/agent-model-credential-reflection.test.ts`：5项已知凭据回显测试，覆盖直接值、前后缀、嵌套数组、键名、合法completion id、引号/反斜杠转义、模型及usage字符串、数字及boolean/null字面量；普通JSON和已丢弃的上游extra保持原语义。断言只输出布尔值或固定状态，不回显假凭据/哨兵。

### 明确本地限制和停止契约

- 必须显式提供 `transport`、`credential(signal)`、准确endpoint/model、`maxRequestBytes`、`maxResponseBytes`、`timeoutMs`、`cleanupGraceMs`、`maxTokens`，没有默认配置。两类字节上限为正安全整数且不超过4 MiB；active deadline不超过120秒；清理宽限不超过30秒；maxTokens为1–393216。
- 消息1–64条，每条纯文本最多32000个UTF-16单元，并按实际序列化UTF-8请求字节再次限额。JSON正文最大深度24、节点10000、每对象128个字段、键长128、字符串262144；拒绝原型污染键和不安全数字。这些是本地协议限制，不是供应商能力或费用保证。
- `not_submitted`只表示没有调用transport；一经调用（含同步抛错）即至少为`unknown`；取得真实Response即为`response_received`，HTTP失败、坏body及停止后清理时的晚回Response也遵循该定义。状态不证明收费、退款、免费或业务成功。
- `cleanupGraceMs`约束注入端口的有界停止契约。宽限到时不会丢弃未结束操作：仍等待实际settle后返回，并将清理证据标为`grace_exceeded`。恶意永不settle的注入端口不在支持契约内；不能把active deadline当作无条件总退出时限。本批通过可控且最终释放的Promise证明不会提前声称清理完成。
- 一次sample最多调用一次transport。调用方再次sample是新调用，本批没有持久幂等、缓存或同turn免费恢复语义。

### 官方协议依据

只读核对了 [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion/) 和 [JSON Output](https://api-docs.deepseek.com/guides/json_mode/)：当前明确模型、关闭stream/thinking、JSON对象输出及usage/cache字段与本批profile一致。文档核对不等于供应商运行验证。没有调用模型API、模型列表或余额接口，也没有进行HTTP合同测试；所有执行用例只使用注入fake transport及本地ReadableStream。

### 实际命令与结果

在仓库根执行（PowerShell）：

```powershell
$w5aFinalTests = @(rg --files apps/web/scripts/tests -g 'agent-model-*.test.ts' | Sort-Object)
node apps/web/node_modules/tsx/dist/cli.mjs --test @w5aFinalTests
node apps/web/node_modules/typescript/bin/tsc --noEmit -p .codex-tmp/commerce-agent/core/w5a/tsconfig.json
```

- 最终纯测试：`tests 35 / pass 35 / fail 0 / cancelled 0 / skipped 0`，退出码0，实际耗时479.277ms。完整输出 `.codex-tmp/commerce-agent/core/w5a/tests.txt`。此前30项及9文件清单仅为修复前阶段结果，已由本次35项与10文件清单覆盖。
- 本批局部严格类型检查退出码0，日志 `.codex-tmp/commerce-agent/core/w5a/scoped-typecheck.txt` 无诊断。配置关闭incremental，只包含本批目录/测试与next-env。没有执行全局typecheck，交由统筹在并行批次冻结后运行。
- sampler缺模块时先运行生命周期/独立合同测试，确认为失败；实现后通过。初次局部类型检查发现测试内可空body的type查询，已改为固定非空引用后通过。
- 独立复核发现一处P2：input缺失时，cache和output/total联合矛盾仍被标missing。主代理先新增反例，实际6项通过、1项失败；补内部计数可行性校验后通过，并加入3125种部分观察组合。缺失字段没有被推导填充。复核者再次只读检查后确认P2闭环，不再阻塞冻结。
- 其后统筹及原独立审查者发现已知本次credential可被合法JSON/id回显。主代理新增测试，先实际1项通过、3项失败；逐项检查解码投影后通过。复核进一步定位纯数字凭据可通过JSON number或usage数字回显，新增回归先实际4项通过、1项失败，再覆盖原始值字符表示后5/5通过。最终完整35项通过、局部类型检查0；独立复核确认目前发现的回显P2均已闭环，不再阻塞冻结。未改动冻结模块或放宽既有业务断言。

### 分工、冻结与边界

纯投影实现和独立合同测试作者的实际原生spawn参数均为 `gpt-6-sol / medium / fork_turns=none`；独立边界复核为 `gpt-6-astra / high / fork_turns=none`。主代理承担低层契约、输入校验、生命周期、sampler、传输故障测试、usage最终修复和最终验收。模型与推理档位依据实际spawn记录，未采用子代理自报作为证明。

- `.codex-tmp/commerce-agent/core/w5a/freeze.sha256.json` 冻结6个产品文件和4个测试文件，共 **10个文件**；本清单已重新生成，替代修复前9文件清单。
- `.codex-tmp/commerce-agent/core/w5a/verification.json` 记录最终35项通过、局部检查0、未启动DB/浏览器/HTTP夹具服务器及实际操作清理验证。
- 原CLIENT-W4B冻结14文件和W3C冻结20文件重新核对，变化均为0。没有修改 core/session/read/app/jobs/client/UI、旧DeepSeek/provider、schema/client/helper/package/lock或生产routes。
- 没有安装依赖、启动HTTP服务器、运行浏览器或数据库、读取环境配置/现有凭据、执行generate、真实模型调用、commit/push/deploy。测试只使用自造离线假值，交付日志不保存其值或私密哨兵内容。
- 没有为复刻目的读取或复制Hypit源码。

### 未做与后续门槛

尚未实现持久采样request/receipt/usage、请求原子claim、token/货币预算与审批时机、跨崩溃未知费用恢复、真实ModelClient/planner适配、视觉输入/品牌规划、生产装配或真实小样。现有maxModelCalls不能替代上述门槛。本批不声称已验证真实供应商兼容性、认证、可用性或账单。

本批无新增需要用户拍板的问题；等待统筹按本规格验收。
