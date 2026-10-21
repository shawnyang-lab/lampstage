[待验收]

# Agent Wave 4C：真实浏览器与隔离后端贯通

依据：APP-W4A 与 CLIENT-W4B 已由统筹验收。现在通过真实浏览器操作已冻结工作台，经已冻结真实 HTTP/Prisma/receipt/local store 链路生成与下载离线 PNG。不得把此结果称为真实模型智能、供应商效果、生产账户或生产站点验收。

## 所有权与授权

- 原图片专项负责，只新增 `apps/web/scripts/agent-local-ui.ts`、`apps/web/scripts/agent-local-ui/**`、`apps/web/scripts/tests/agent-local-ui-*.test.ts`，以及本任务单和 `.codex-tmp/commerce-agent/image/w4c/**`。
- APP-W4A、CLIENT-W4B、core/session/read/jobs/video、旧 UI/API/Expert/账户/导航/全局样式、schema/migration/client/helper、package/lock 和部署均冻结，不得修改。发现冻结模块真实问题时给准确复现交由统筹单独授权，不能复制或重写业务层规避。
- 本批派发同时释放原图片专项隔离 PG 时段；全部检查串行，只用原 helper 的临时实例与全量 migrations。禁止既有/生产库、真实外网/收费调用、环境凭据读取、generate、commit/push/deploy、常驻 worker。全局 typecheck 留统筹交付后执行。

## 1. 可复用的本地浏览器宿主

1. 优先只读复用 `scripts/agent-local-demo/offline-host.ts` 的 `withOfflineHost`。它已提供真实隔离 PG、local store、PNG、两假账户、`app/db/counters/output/owner/other/signal` 与实际有序清理；不要另建一份模拟 API 或复制核心实现。允许该原 helper 按原逻辑创建并删除自己的临时 store；不得覆盖 W4A 的已冻结报告/日志。
2. 在回调内新增第二个 `startAgentLoopbackServer`，仅监听 `127.0.0.1` 随机端口，作为浏览器唯一同源。精确静态路径 `/`、`/bundle.js`、`/bundle.css` 与真实 `createAgentAppDispatcher` 组合，dispatcher 的 origin 必须是这个 UI server 的实际 origin。原 host 自有 API server 可保持存在但不作为浏览器跨源代理，退出由原 host 负责关闭。
3. 静态内容只读本次构建的受控文件或内存，不从请求路径拼接任意磁盘文件，不提供目录列举/源码/报告。仅支持准确 GET；未匹配路径/方法失败关闭。沿用实际 Host 校验、请求体上限、abort 与有界超时。响应不缓存，不启用外部脚本、字体、图片或 redirect。
4. 真实 `AgentStudio` 从浏览器 entry 导入，使用原 `sessionEpoch` 和 `onSessionExpired`，不注入 fake API/fetch，不修改组件或客户端。页首明确“隔离离线演示，模型/图片服务为模拟”，不把 demo 8×8 色块当商品效果。仅外层 preview 样式，不改组件/global CSS。
5. 用已安装 esbuild 编译原组件及 CSS；核对 metafile 无 Prisma、Node/server/core/session/jobs/app 模块进入浏览器。可以复用 W4B 构建方式，不复用其假 API 回执。Playwright/esbuild 仅为本地 harness 依赖，先确认实际解析来源；不得安装或变更 package/lock，缺失则如实报告环境阻塞，不宣称脚本已可移植。
6. 两假身份只由隔离演示驱动选择，复用原 host 的显式测试认证；浏览器组件本身仍是原生同源 fetch。实际 Chromium 原生下载未携带驱动 extraHTTPHeaders，已由统筹授权本批改用**仅此隔离宿主的测试 cookie**作为浏览器传输夹具：driver 用 context.addCookies 在本次UI origin设置固定非秘密 owner/other标签，host在转交真实dispatcher前转换成原 `x-offline-account`。它不是生产认证，不接入production route，不读取真实cookie/token。详见下面的追加约束。所有浏览器流量被驱动限制到本次唯一 UI origin，额外请求立即拦截并使验证失败。
   - 只改本批新增UI宿主/driver/测试。cookie仅由进程内驱动在全新独占context内用本次127.0.0.1 URL设置为host-only，path=/、HttpOnly、SameSite=Strict；cookie本身不按端口隔离。不新增登录/切账户/发token HTTP端点，不构造真实session，不引入随机secret或cookie库。
   - 仅解析准确一个本批固定cookie名及owner/other标签；缺失、重复或非法值一律未认证。host总是删除浏览器传入的x-offline-account，再按有效测试cookie覆写；不能由任意浏览器header绕过未认证。重建Request须保留method/body/Origin及原abort关联，不重写业务handler。
   - other/未认证/epoch切换场景都用真实cookie切换，验证原生下载确实携带它。cookie与header值不写日志/报告。这仍是明确的离线身份夹具，不能据此声称生产登录已验证。
   - 普通流量继续由驱动白名单限制；原生下载已证实绕过route，不能声称route覆盖它。下载点击前须核对真实anchor href是本次已验证artifact的准确downloadPath/唯一UI origin，完成时再次核对download.url()；结合UI server真实请求认证、固定Host/同源路由/禁止redirect及字节SHA证明下载链路，没有任意目标或外部地址。
   - 不需要新增传输代理或第三个监听器。若原生cookie下载仍失败，先提供最小复现，不能转为page.request/get字节伪装原生下载成功。
7. 宿主给进程内驱动提供可信 `wakeOwnedRun(owner, knownRunId, {signal})` 调用，不能暴露 wake HTTP endpoint。驱动在浏览器实际审批成功之后显式调用，审批前与单纯 GET/SSE/刷新绝不唤醒。WakeHint 继续可以丢失；不新增轮询任务发现或把内存回调称为持久调度。

## 2. 一次性入口与证据

- `agent-local-ui.ts` 无参数/`--help` 只显示说明并退出；仅明确 `--offline-ui` 才构建、建临时库、启动浏览器与宿主、运行有界回归、截图/下载、全部清理退出。未知参数失败关闭。正常 import 零副作用，不挂 package start 或真实网站。
- 入口自动完成并退出，不留下常驻浏览器/HTTP/PG。记录实际运行命令、离线标识、场景状态、断言计数、请求/生成次数、byte/hash 校验、耗时、构建 serverImports 与清理字段。错误记录固定阶段/码，不写请求完整内容、私有需求、身份值、连接串、cookie/token 或供应商原文。
- 报告、bundle、截图、下载及元信息只写本批独占目录；用唯一子目录防止覆盖前一次证据或跟随链接。截屏显示本次隔离假数据，不包含机器凭据或其他账户页面。

## 3. 必须真正验证的组合行为

1. 桌面1440宽：用实际工作台点选素材、创建会话、填写需求和2张数量、查看真实报价/授权、点击批准，经显式可信 wake 后看到实际进度及2个正式作品。图片元素须成功解码；实际下载原字节与 host.output 的 SHA-256 相同。用真实 DB 计数/绑定检查 run/step/job/receipt/OutputImage/账本，以及 provider/model计数证明链路完整，至少有 tool call 与结果回填后的最终模型回合。
2. 手机390宽：重新打开同一 owner 的工作台，通过真实列表选择已持久化会话/run，看到相同作品并完成一次下载。证明组件重建/页面刷新不新建 run/job、不再次扣费或调用 provider；无水平溢出，保留桌面/手机真实截图。无需把所有低层或W4B夹具场景全量复制。
3. 未知写入：在新宿主 wrapper 中，对一个真实 createRun 成功提交后的回执仅一次替换成固定503（或有界断连），让真实客户端进入结果未知状态；用户点击原操作重试。对比原 key/规范化请求快照和真实 DB，证明只产生一个 run；之后正常审批执行且无重复job/扣费/provider调用。不能让fake handler代替真实提交，不能生成新key假装恢复。只在测试阶段留必要的非公开比较值，不写报告。
4. 双账户：other context 经真实接口读取 owner run/events/asset content/artifact content/download 均404；差分计数证明零对象读取、零执行。other工作台列表不可见owner数据。未认证context触发401与原组件会话过期处理；如测试同页面epoch切换，先切换隔离测试身份再改变外层epoch，不能把epoch当认证。至少一次真实会话边界清除旧UI/旧结果，并保证晚回不能恢复旧内容。
5. SSE/GET为只读：真实浏览器能接受有限页SSE，重连使用连续cursor，沿用现有客户端 `?after=` 表达，不要求新增 Last-Event-ID 头；浏览器读取、重载、手机查看及订阅断开不创建job、不新增扣费/provider调用。不要让宿主自动根据GET执行。无需为本批改变原事件协议或增加全项目扫描。
6. 失败与中止：至少一个真实浏览器场景在请求/执行途中受控失败或外部Abort，验证失败退出非零，浏览器/contexts/UI server/原host/实际在途操作均结束，PG与本地store无遗留。故障钩子有界且可释放，不能永久悬挂fake Promise来证明清理。

## 4. 生命周期与验收

- `withOfflineHost` 回调的 finally 内先停止本批入口、abort显式wake/请求并释放可控故障，**实际 await** 浏览器contexts/browser、UI server与新增在途Promise结束；随后才允许原 host finally drain app并断开DB/清理PG/store。原 `onCleanup` 只接同步释放函数，不能把异步close塞进去后假称已等待。仅race超时返回不算工作结束。
- 本批自有 AbortController 必须在内层 finally 主动 abort，再等待工作；不能等待只会在外层 finally 才触发的 host.signal，也不能把内层等待的故障 gate 只注册到外层 onCleanup 后形成清理死锁。
- 清理只能针对本次自己创建的PID/端口/目录；删目录先验证绝对父路径、固定前缀、realpath、非链接和原身份。finally失败必须记为失败，不能省略清理错误或写固定true。保留关闭端口连接拒绝、contexts/browser关闭、实际drain、DB/PG/store清理证据。
- 新测试可验证CLI/静态宿主边界/故障控制；组合回归必须实际运行浏览器+临时PG+真实local store，不跳过后仍报通过。不要重复冻结模块所有测试；运行本批新检查后等待统筹最终抽查及全局typecheck。
- 交付准确源文件、一次性命令、实际日志/截图/下载/报告、清理记录及SHA-256冻结清单；任务标为待验收。生产挂载/账户接入/上传、真实模型和成本策略、持久调度、反馈版本、真实供应商及部署仍未完成。
- 本批不读取或复制 Hypit 上游源码。需要超出授权时报告具体最小契约问题，不自行扩大范围。

## 最终执行记录（待统筹验收）

2026-10-17：W4C 已完成并冻结交付。最终源码之后串行运行本批测试、局部严格类型检查和正常一次性命令，全部通过；不再占用隔离 PG 时段。全局 typecheck 留统筹。

- 本机依赖实际解析：esbuild=`apps/web/node_modules/esbuild/lib/main.js`，Playwright=`C:/Users/boss0/node_modules/playwright/index.js`；未安装依赖或浏览器。真实组件 bundle 为20输入、serverImports=0；审查同时拒绝 Node builtin、Prisma、core/session/jobs/app路径与导入边。
- 最终新增测试 **15/15通过、0失败/取消/跳过，退出0，duration28202.583ms**（13个顶层测试，另含真实浏览器/PG故障和Abort两个子测试）；日志 `.codex-tmp/commerce-agent/image/w4c/final-tests.log`。新增文件局部 strict typecheck退出0；日志 `final-types.log`。
- 正常命令 `npx --no-install tsx scripts/agent-local-ui.ts --offline-ui` 在 `apps/web` 执行，退出0，duration19791ms，**5个真实浏览器场景、61项断言全部通过**。最终原始日志 `final-ui.log`；唯一正常证据目录 `ui-run-U8q5m7/`，报告 `report.json`。
- 桌面1440宽完成真实创建/报价/审批、显式进程内wake、SSE连续cursor、两模型回合、2张正式PNG解码和原生下载；手机390宽从持久化会话恢复相同作品、下载并刷新，执行差分为0且无水平溢出。真实提交后丢失一次回执503，客户端锁定未知结果并重试原key/规范化请求，DB仅一个run，后续无重复job/扣费/provider。other所有owner读取路径404且对象读取/执行差分为0；未认证401与伪造header拒绝；真实身份切换后epoch清除旧结果，晚回不能恢复旧UI。
- 正常组合累计真实DB/调用计数：2 runs、2 jobs、3 receipts、3 OutputImages、2消费、4 modelCalls、3 providerCalls/POST；114次UI请求，5 contexts全部关闭，console/page错误0，预期401/404/503资源错误10，externalRequests=0。
- 桌面与手机实际原生下载各95 bytes、8×8 PNG，SHA-256均为 `88675cd864fc4053f53d65a8ed4c599460c85d5d33a158f54ff9b99bb49bde45`，各自与当次host.output原字节一致。截图为 `desktop.png`（1440×3290）和 `mobile.png`（390×4018），另存未知重试/未认证/会话边界截图；它们只展示离线假数据与色块，不代表商品效果。
- 原生下载header问题的最小实验保留于 `download-boundary.md`、`download-diagnostic.log`、`diagnose-download.ts`。依据已更新第1.6/控制33，在本批新增宿主使用测试cookie转换；原handler/组件冻结。原生下载不经过route，已执行点击前准确anchor/发布DTO/OutputImage绑定及点击后download.url/真实200/attachment/原字节SHA核对。没有实现代理或第三个监听器。
- 受控执行中失败与外部Abort实际子进程均退出1，晚回provider与正式receipt真实结束，contexts/browser/UI及原host实际drain完成，端口拒绝连接、DB/PG/store清理均通过。最终故障报告为 `ui-run-Bs1x3X/report.json`、`ui-run-uEc19F/report.json`；最终正常报告12项cleanup全true。最终进程/目录实查：offlineStores=0、isolatedPostgres=0、postgresProcesses=0，见 `final-cleanup.json`。
- 独立只读审查无未关闭P1/P2；此前两项P2已修复复核。W4A冻结24文件、W4B冻结14文件SHA-256均0差异。精确新增文件、命令、限制、下载字节/hash及委派参数见 `delivery.md`、`final-evidence.json`；本批源文件/文档/日志/正式证据的SHA-256见 `freeze-manifest.json`。
- 本批未读业务凭据/环境业务配置、未访问既有库或真实外网/收费服务、未generate/commit/push/deploy，未读取或修改MODEL-W5A范围。为复刻目的读取或复制Hypit上游源码：否。真实模型、真实供应商效果、生产登录/站点、持久调度与部署均不在本次通过结论内。
