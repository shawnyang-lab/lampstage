[待验收]

# Agent 会话 Wave 3C：素材、会话目录与图片作品只读接口

依据：用户已授权本地整体实施；CORE-W3A 已验收，IMAGE-W3B 正在独占 jobs 实施。本单先由统筹审查定稿，收到明确派发后执行。目的是为后续站内页面补齐素材选择、重新打开会话、作品展示与下载的安全读取契约，不扩大为 UI、上传写入或生产装配。

## 文件所有权与执行门槛

- 原内核聊天独占本批新 `apps/web/lib/agent-session/read-*.ts`（可使用独立 `read/` 子目录）、`apps/web/scripts/tests/agent-session-read-*.test.ts`、本任务单和自身临时目录。
- 可在 `app/api/agent/threads/route.ts`、`threads/[id]/runs/route.ts` **仅追加 GET 导出**；已有 POST 导出和语义不变。可新增本单列出的 agent 只读薄 route。新生产 read 装配放独立文件，不修改 W3A 的 production/http/service/dto/compiler 行为。
- 只读导入既有 core/session/jobs 契约；**不改** core、jobs、旧素材/上传/下载/作品路由、旧 storage/provider/auth/credits、UI/Expert/视频/部署、schema/migration/client/helper、package/lock。不得 generate，不连接既有数据库，不读凭据，不真实网络或付费调用。
- 图片 W3B 是当前唯一隔离 PostgreSQL 使用者。可先实现/纯测试/编写 DB 用例，**实际 DB 运行须等统筹明确释放**；不得据“独立临时库”自行并行。全局 typecheck 由统筹在冻结后串行运行。
- 不依赖 W3B 新编排 API；只使用已验收 W2C 表、scope/receipt 校验和稳定存储端口。发现 jobs 导出需改动时报告具体契约，不抢写或复制另一份写入逻辑。

## 1. 路由与公开 DTO

所有接口均为浏览器 session-only，认证失败 401，跨用户/不存在统一 404；API Key 不能代替 session。没有执行、唤醒、续租、审批、扣退费、修复记录、下载标记或对象写入副作用。

| 接口 | 返回 |
|---|---|
| GET `/api/agent/assets` | 当前用户可用于该图片流程的 UploadedAsset 目录 |
| GET `/api/agent/assets/[id]/content` | 已归属素材的校验后原始图片字节 |
| GET `/api/agent/threads` | 当前用户会话基本元数据 |
| GET `/api/agent/threads/[id]/runs` | 已归属会话的 run 基本状态 |
| GET `/api/agent/runs/[id]/artifacts` | 该 run 已正式发布的图片作品元数据 |
| GET `/api/agent/artifacts/[id]/content` | 已归属图片作品的校验后字节 |

- 列表统一 `{ items, nextCursor }`，不返回 total 或私有数据。允许 query 仅 `limit`（默认 20，整数 1–50）和 `cursor`；重复字段、空 cursor、非法编码/超长/多余字段均 400。内容 GET 只允许 `download=1`，否则默认 inline；未知/重复 query 拒绝，不支持任意 URL、key、尺寸变换或 Range。
- 素材 DTO 只含 `id, mime, width, height, createdAt, contentPath`；不猜测产品/人物/参考角色，角色仍由创建计划时选择与校验。只支持已存在的 UploadedAsset，不能把 OutputImage 或裸 ImageContent ID 伪装为输入。
- thread DTO 只含 `id, createdAt`；run DTO 只含 `id, status, revision`。AgentRun 现无 created_at，本批**不得伪造时间或新增 schema**；run 以 id 稳定升序分页，并在契约中说明不是时间顺序。单个 run 的计划和审批仍用 W3A GET。
- 作品公开 `id` 固定使用真实 OutputImage.id。DTO 只含 `id, kind:"image", planDigest, stepNumber, position, mime, sizeBytes, createdAt, contentPath, downloadPath, visualReview:"not_performed"`；planDigest 来自该作品的持久 step，stepNumber = step.step_index + 1（与既有 SSE 一致），position = slot.output_index + 1，不创造版本号、作品 family 或视觉合格结论。路径是编码 ID 的同源相对 API 路径，不是对象地址。
- 所有 JSON/图片/错误都 `Cache-Control: private, no-store`；图片加 `X-Content-Type-Options: nosniff`，MIME 仅 png/jpeg/webp，固定清洁文件名和 inline/attachment disposition。输出不包含 prompts、brief、私有 Plan/metadata/outcome、素材/图片 SHA、provider/task/attempt ID、storage key、原始 URL 或异常正文；已公开的 planDigest 可用于区分历史计划。
- 错误用固定码和固定状态：非法输入 400、未登录 401、不可见 404、内容损坏/缺失 502、未配置/数据库异常 503；请求中止沿用已验收风格。不得把数据库/供应商报文写入响应或日志。

## 2. 有界数据库读取与归属

1. 在独立 service/repository/handler 工厂中显式注入 Prisma、只读媒体存储和认证。Actor 由服务器 session 构造，拒绝从 query/body 读 userId/权限/存储配置；service 也检查 session 来源。生产薄 route 使用独立未配置装配，认证后固定 503，不自动使用 fake、旧 storage 或环境配置。
2. thread/asset 列表用 `(created_at DESC, id DESC)` keyset；run 和作品列表可用 `id ASC` 的稳定 keyset。cursor 使用严格版本化 base64url JSON，限定列表种类和所需排序字段，长度有上限；游标只定位、不授予访问权，每次查询仍包含当前 user 和父级约束。日期合法且可精确重序列化；拒绝偏移、任意 sort、SQL 片段和可解码但不符合 schema 的游标。无重复遗漏保证针对固定数据集；并发新增的随机 ID 可能位于当前游标之前，重新打开列表需从首屏刷新，不宣称单次遍历涵盖所有新建项。
3. DB 查询本身最多 `limit+1`，先取当前用户拥有的 thread/run，再读其下条目；不能全量获取后 slice，也不能全局查对象再只在返回前过滤 owner。select 只取投影/校验所需字段，不能无界遍历所有 job/step 或读取模型 turns。
4. 素材目录仅查询 `UploadedAsset.user_id` 和关联 `ImageContent.user_id` 均为当前用户的内容；限定支持 MIME、正数尺寸及 `1 <= size_bytes <= 5*1024*1024`、有合法 SHA。尺寸/MIME/大小取 canonical ImageContent；宽高乘积不超过既有 40,000,000 像素上限。两个存储位置分别通过既有归属路径规则检查，读取 canonical ImageContent。没有内容、跨用户内容或非法记录不能成为可选择项。
5. 为避免坏素材造成不受控扫描：一页只校验已取的最多 limit 个候选，不循环补满。不可用条目跳过，nextCursor 仍基于本页最后被检查的原始候选；额外一行只判断 hasMore。允许空 items 且 nextCursor 非空，客户端继续翻页。不得用跳过逻辑漏掉正常候选或让游标卡住。
6. 列表不读取图片对象、不做网络探测，不因“当前列表可见”省略内容 GET 的重新归属与完整性检查。所有服务方法只读，不通过读取触发重算/清理/恢复。

## 3. 正式作品与未决产物边界

- 只有已成功 slot、实际 OutputImage 和可信 AgentImageArtifact receipt 三者完整绑定，才能进入作品列表或内容 GET。receipt-only、未完成 slot、无关联 OutputImage、旧非 Agent 输出不作为此 API 的作品。
- 从当前用户/run 范围查询并验证 owner/run/step/业务 job/core attempt/slot/output_index/output_id 关系；core step 必须 business_managed 且 job_id 正确。使用既有 W2C scope、input/quote digest、artifactId/storage key/receipt 字段校验，不靠仅有 output URL 或数据库 FK 推断全部语义。
- 父 image job 可以仍为 running/attention/partial，其他 slot 可以仍为 unknown，run 也可以处于 attention/cancel_requested；其中已可信成功的作品仍可读取，不要求整个 job completed。unknown 是 slot 状态，不能制造不存在的父 job 状态。反之父状态 completed 不能使不完整槽位可见。
- 同一 run 后续 replacePlan 不隐藏之前已成功作品；历史 step/job 的 planDigest 必须相互一致，但不要求等于 run 当前 planDigest，也不要求旧审批当前仍有效。读取不创建新授权。以公开 planDigest/stepNumber/position 区分来自不同计划/动作的作品，不把旧作品冒充当前计划新输出。
- 列表校验只读 DB 元数据；单条绑定损坏失败关闭（固定错误），不把错误作品包装成 available。不得调用 `writeOnce`、observe、reconcile、settle 或任何间接修复函数。
- 作品查询绝不从客户端接收 receipt/scope/storage key，不把旧 OutputImage.image_url 交给任意 fetch。固定 ID 只定位当前 owner 的数据库关系，由可信 scope 推导存储 key。

## 4. 内容读取与资源边界

1. 先完成 path/query/session/owner/DB 绑定校验，再调用显式注入的只读 store。跨用户、孤儿和非法记录必须 **零对象读取**。
2. 素材上限 5 MiB，生成作品 32 MiB；通过既有图片 inspect/decode 核对真实 MIME、SHA 和大小，素材额外核对可信内容宽高。拒绝 HTML/SVG、伪造 MIME、空/超限/截断/损坏字节，不能只信文件后缀、Content-Length 或 DB 大小。
3. 复用 W2C 的存储 key 归属规则及 scope/receipt finder，或在 read service 组合这些纯校验；不得复制图片写入器。所有对象 IO 在数据库事务外。读取只接受内部推导的固定 key，不接受外部 URL/任意绝对路径。
4. 每个媒体请求有明确总时限（默认 10 秒，可注入短时测试），请求 abort 和 deadline 均停止后续读取、解码及响应。若底层既有 read 无 AbortSignal，只能有界等待并隔离迟到结果；不谎称已中断底层 IO，不启动替代读取或将迟到数据写回 DB。可在兼容端口上使用受支持的 signal，不修改 jobs 接口。
5. GET 默认 inline 可用于图片展示，`download=1` 只改变响应 disposition，**不更新** `is_downloaded/downloaded_at`。原下载入口的写标记保持原样。有效内容只返回原始已验证 bytes，不转码、不压图、不生成新对象。

## 5. 必须验证与交付

- 纯 handler/service 测试：session与API key边界、所有query/path/cursor校验、错误/no-store/disposition/MIME、原 POST 兼容；未配置生产 handler 认证后固定503；JSON/图片错误不泄漏凭据样例、私有 prompt、地址或 provider 原文。
- 假时钟/可控Promise验证中止和超时：owner不符零store调用；中止之后不开始后续DB/对象操作，迟到bytes不返回、不写入、不触发wake。
- 两个用户与混合好坏素材：相同时间戳稳定翻页、空页带游标、无重复遗漏、不跨owner；query事件或注入查询捕获证明DB take<=limit+1及父级/owner过滤，不能只检查最终items长度。
- 实际隔离 PostgreSQL（待释放）使用全量 migrations：会话/素材列表；跨用户run/作品；有效 slot+receipt+OutputImage；receipt-only、旧输出、不一致scope/hash/key/绑定拒绝；父 job 为 partial/attention/running 或其他 slot 为 unknown 时已完成作品可见。以原core准备器/图片持久化接口或已有合法fixture建立数据，不写不可能存在的错误业务表替代真实关系。
- 有效媒体使用真正临时文件存储与真实图片decode+DB receipt至少贯穿一次。图片 W3B 完成且冻结后可引用其真实 local store；之前不追着其未定导出抢改，先完成注入fake测试。故障存储覆盖损坏/超限/错误格式/超时，不调用真实S3或外部URL。
- 对每个只读路径，使用DB写入/存储写入/wake监听证明零副作用；重复GET不改变 run revision、审批、slot、账本、下载标记或存储对象。
- 最终跑本批所有测试及 W3A core/session 回归，记录实际命令、结果与清理。全局/图片回归由统筹在双方冻结后执行。改为待验收并冻结；声明未为复刻读取 Hypit 上游源码，准确列出生产装配/UI/上传/视觉审核仍未完成。

## 执行记录（2026-10-17，实施与实际隔离验证完成）

### 实施范围

- 已完成六个只读 GET 的独立 repository/service/handler 工厂及未配置生产装配。session 身份由认证构造，数据库查询始终包含 owner/父级条件；生产装配认证后固定 503，未接旧 storage、默认 fake 或环境配置。
- 目录采用版本化严格游标和 DB `take=limit+1`。素材基于 canonical ImageContent，并检查两个归属路径；坏候选占用本页位置，游标仍推进，不补扫。run/作品按真实 ID 升序，run DTO 不创造时间字段。
- 正式作品组合已验收 W2C 的 scope、输入/报价摘要、artifact ID、存储 key 纯校验，确认成功 slot、receipt、OutputImage 和 core step/job 完整绑定。保留历史 planDigest，不把当前计划、审批有效性或整个 job 完成状态作为旧作品读取条件。
- 内容 GET 先校验数据库归属和绑定，再读内部推导的固定 key。使用真实 sharp 逐阶段 metadata/stats 解码、MIME/大小/像素/单页/SHA 校验，素材额外核对 canonical 宽高；返回原始 bytes 的独立副本。默认 10 秒总时限包含认证、DB、对象读取和解码，abort/deadline 后不启动下一阶段，隔离不能取消的迟到结果。
- JSON/图片/错误均 private, no-store；图片设置 nosniff 和清洁文件名。download=1 只改变 disposition。无下载标记、DB/对象写入、执行或唤醒能力。

### 文件清单

- 新增 `apps/web/lib/agent-session/read/`：`contracts.ts`、`pagination.ts`、`records.ts`、`repository.ts`、`media.ts`、`service.ts`、`http.ts`、`production.ts`。
- 新增 `apps/web/app/api/agent/assets/route.ts`、`assets/[id]/content/route.ts`、`runs/[id]/artifacts/route.ts`、`artifacts/[id]/content/route.ts`；仅向既有 `threads/route.ts`、`threads/[id]/runs/route.ts` 追加只读 import/GET，原 POST 导出原样保留。
- 新增 `apps/web/scripts/tests/agent-session-read-` 前缀测试：`pagination.test.ts`、`repository.test.ts`、`media.test.ts`、`service.test.ts`、`http.test.ts`、`postgres.test.ts`。
- 本任务单和 `.codex-tmp/commerce-agent/core/` 阶段性测试日志；未修改 core、W3A service/http/dto/compiler、jobs、旧路由或 helper。

### 已实际执行的验证

在 `apps/web` 执行（PowerShell）：

```powershell
$w3cPure = @(rg --files scripts/tests -g 'agent-core-*.test.ts' -g 'agent-session-*.test.ts' | Where-Object { $_ -notmatch 'postgres' } | Sort-Object)
& .\node_modules\.bin\tsx.cmd --test @w3cPure
& .\node_modules\.bin\tsc.cmd -p ../../.codex-tmp/commerce-agent/core/tsconfig.w3.json
```

- 纯回归实际输出：`tests 102 / pass 102 / fail 0 / skipped 0`，退出码 0；其中原 core/session 72 项，本批只读测试 30 项（pagination 6、repository 5、media 8、service 5、http 6）。完整输出为 `w3c-pure-tests.txt`。
- 限定模块/路由/测试的严格 TypeScript 检查退出码 0，输出为 `w3c-scoped-typecheck.txt`。未执行全局 typecheck。
- 覆盖 session/API key、query/path/cursor、owner 和查询 take/排序条件、历史作品白名单、坏绑定零对象读取、真实 PNG/JPEG/WebP、损坏/截断/超限/伪 MIME、下载不写、DB/对象阶段中止与超时、迟到结果隔离及固定错误脱敏。
- 独立审查实际使用 `spawn_agent(model="gpt-6-astra", reasoning_effort="high", fork_turns="none")`；其余独立实现/测试子任务实际使用 `gpt-6-sol / medium / none`。主代理完成代码复核和本节回归。

统筹按控制单第 25 节明确释放后，在 `apps/web` 串行执行全部 16 个 core/session 测试文件，包含原 core DB、W3A session DB、本批 read DB：

```powershell
$w3cAll = @(rg --files scripts/tests -g 'agent-core-*.test.ts' -g 'agent-session-*.test.ts' | Sort-Object)
& .\node_modules\.bin\tsx.cmd --test --test-concurrency=1 @w3cAll
```

- 最终实际输出：`tests 128 / pass 128 / fail 0 / skipped 0`，退出码 0，耗时 41.215 秒。组成是原 core/session 91 项 + 本批纯测试 30 项 + 本批 PG 7 项（6 个子测试及父测试）；日志 `w3c-all-tests.txt`，首轮原始日志 `w3c-all-tests-first.txt`。首轮实际 DB 全部通过；独立复核后补强目录 ID 断言并移除无效假 wake 计数，重新执行同一完整回归后仍为 128/128，没有通过修改断言掩盖运行失败。
- 新 PG 测试使用原 helper 的新临时数据库并应用全量 migrations；双用户、跨 owner ImageContent、同时间戳坏候选空页与游标推进、run/作品稳定分页和 DB take/过滤条件均已真实运行。
- 真实业务准备器及图片持久化接口建立 slot/receipt/OutputImage；验证 running、attention（另一 slot unknown）、partial 以及 replacePlan 后的历史作品可见，receipt-only/旧非 Agent 输出不可见，scope/key/output 绑定损坏在读对象前固定失败。
- 最后一个 PG 子测试只读导入冻结的 `createLocalImageStore`，在本批临时目录落一份原始 PNG，并由正式 artifactStore.writeOnce 发布生成 PNG 和 receipt，再 observe 建立 OutputImage。六个 GET 各重复执行两轮；素材/作品分别验证 inline 与 download、真实解码后原始字节及跨 owner 零对象读取。
- 两轮读取前后比较 run、审批、step、图片 job/slot、reservation、账本、OutputImage、receipt、GenerationJob、model turn 的完整记录，以及真实目录文件清单、大小、SHA 和 mtime。DB 写计数、对象写计数未增加，下载标记仍为 false/null；目录查询零对象读取，并核对本次素材、thread、run、作品 ID 实际出现在对应列表。只读工厂没有 wake 依赖，代码复核确认没有唤醒调用；未把未被工厂消费的假回调计数作为运行时监听证据。
- 最终限定 TypeScript 检查仍退出码 0。新增 PG 本地贯穿的静态检查曾发现 reservation 没有单列 id，已按真实 attempt_id/unit 复合键排序修正；未改 schema 或既有行为。
- 临时 local store 在 finally 中验证绝对父目录、前缀、真实路径及非链接目录后递归清理，并断言路径不存在；所有 Prisma client 断开后由原 helper 停止并清理 PG。测试结束检查 `postgresDirectories=0 / postgresProcesses=0 / localStoreDirectories=0`，记录为 `w3c-cleanup.json`。
- 本轮独立夹具审查实际使用 `spawn_agent(model="gpt-6-sol", reasoning_effort="medium", fork_turns="none")`；主代理独占实际 PG 执行，未与其他聊天或子代理并行使用数据库。

### 发现与修复

- 初期 repository 纯测试暴露对可信 receipt.scope 套用客户端私有输入检查会错误拒绝合法 userId。改为与服务器推导的完整 scope 做精确摘要比较，仍拒绝字段差异；该组 5 项通过。
- 局部类型检查捕获 AgentStep 无 `pricing_version` 字段，移除无依据的选择/断言，仍校验持久 core quote 和 sidecar quote 摘要。
- 对象端口可能复用可变 Buffer。先复制已检查长度的字节，再在同一副本上解码、哈希和返回；回归先失败后通过。
- 独立审查复现：既有 inspectImageBytes 内部 metadata 迟到后仍会启动 stats，即使外层已中止。未改冻结 jobs；只读媒体改为使用同一 sharp 解码器并分别等待 metadata/stats，保留既有校验规则。新增可控 Promise 回归实际先出现 `statsCalls=1`（预期 0），修复后 abort/deadline 两种情况均不启动 stats，媒体测试 8/8 通过。

### 冻结交付与限制

- 本批实施与实际隔离验证已完成，状态改为 **[待验收]**。20 个产品代码/路由/测试文件冻结于 `w3c-freeze.sha256.json`，不自行标记已完成；后续全局和图片回归由统筹执行。
- W3A 冻结清单复核：仅授权追加 GET 的两个 route 哈希改变，旧 POST 保留；IMAGE-W3B 冻结清单 20 个文件全部匹配。schema SHA256 仍为 `F7ECDB5FFD45FD6C011A8117239FA8C65CBAC17F3800C1369627C0CC0A041895`；既有 Agent migration 仍为 `1FEB0F32B62D065AF64BCEB841A6B70896FDB16C422BEAFBB5A45999331BB68B`。
- 未做生产依赖装配、UI、上传、新授权、真实模型/供应商/网络或付费调用、视觉审核；未读取凭据、未 generate、未 commit/push/部署。
- 本次是否为复刻读取或复制 Hypit 上游源码：**否**。
- 无新增产品决策需拍板；待统筹冻结后的最终全局检查与验收。
