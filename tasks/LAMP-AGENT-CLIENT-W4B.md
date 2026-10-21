[待验收]

# Agent Wave 4B：独立图片工作台组件与浏览器客户端

依据：用户已授权本地整体实施；W3A/W3C 的浏览器 API 已验收冻结。APP-W4A 正由图片专项实现依赖装配。本批与其并行，只依赖稳定公开 HTTP 契约，形成可审阅的工作台组件和前端夹具预览，不启用生产或覆盖现有网页设计工作。

## 1. 唯一所有权与执行限制

- 原运行内核聊天仅新增 `apps/web/lib/agent-client/**`、`apps/web/components/agent-studio/**`、`apps/web/scripts/tests/agent-client-*.test.ts`、本任务单及 `.codex-tmp/commerce-agent/core/w4b/`（浏览器预览/夹具/截图/日志）。
- 不新增或修改 app 页面/route、导航、账户页、现有 components、全局 CSS/i18n/品牌、Expert、旧上传或下载接口、core/session/read/jobs/video、APP-W4A 的 agent-app/demo、schema/helper/client、package/lock。仅允许 type-only 导入已冻结公开 DTO；浏览器 bundle 不能引入 Prisma/Node crypto/fs/私有 planner/provider/server 代码。
- 本批**不运行数据库**；APP-W4A 图片专项继续独占隔离 PG。纯测试与浏览器夹具预览可运行，不使用真实登录、cookie、凭据、账户数据、外网、付费服务或默认应用服务。预览仅监听 loopback，使用独立端口并清理自身进程。
- 实际后端/browser 贯通待 APP-W4A 冻结后另派，不声称本批完成了真实全栈验证。全局 typecheck 由统筹在双方冻结后运行。

## 2. 公开契约与可用界面

目标是“从已有素材创建一次图片任务，查看范围并审批，再看进度与正式作品”。不要制造当前 API 没有的聊天消息、标题、计划文案或作品版本。

- 桌面采用约 260px 会话目录 + 可伸展主工作区；移动端目录折叠为可切换区域，主区一列。主区顺序：素材与需求表单、范围/审批卡、状态与进度、作品网格。使用现有深色暖灰配色与字号层级（只读 globals.css）；本组件 CSS Module 提供同名变量的局部 fallback，不改全局样式、静态 Logo、账户布局。
- 会话显示创建时间和简短 ID；run 列表显示状态和短 ID，不把 UUID 升序说成最新任务。目录“加载更多”只跟随 nextCursor；支持空 items 但有 cursor 的素材页，每次点击最多加载一页，不循环补满。用户可刷新首屏发现并发新增项。
- 素材由 GET assets 取得，缩略图仅使用经校验的同源 contentPath。选择 1–6 个不同 asset，保持明确顺序，每项选择角色并填 1–80 字标签；支持既有六种 role。普通 character 素材不伪装固定人物版本，本批无人物库版本选择，不编造 character_version_id/image_index。
- 需求为用户输入，长度 1–4000；输出 1–4 张；仅显示已支持 1:1。模型/平台风格由服务器决定，不能给客户端未实现的下拉选项。仅提交 brief/reference_assets/image_count，不能把 SHA、userId、prompt、价格、provider 等字段塞入请求。
- 本批不增加上传/视频/局部修改/反馈/模板按钮，素材为空给出明确空态；已有上传语义留给后续集成，不能直接调用旧上传后假设其对象位于当前 Agent store。
- 创建 run 回执只有 runId/status，随后 GET run 取得完整 DTO；createThread 则是 id/createdAt（毫秒 number），W3C thread 目录的 createdAt 为 ISO string，校验器不可混用。审批卡显示模型、1:1、图片数量、参考顺序/角色/标签、授权上限及审批状态；不把范围卡称为已生成的文案方案。budget 各 unit 分开显示，image_credit 是本计划授权积分上限，不等于账户余额或供应商账单；confirmedSettled/Released 也只是授权计量，不能标成实际扣费/退款。
- 仅在 DTO actions.approve/cancel 为真时启用对应动作；审批按钮明确为“同意本次范围并开始”，绑定刚展示的 planDigest/revision。审批 HTTP 200 也可能是 created:false 且 validity 为 expired/revoked/plan_changed 的历史回执，需准确显示并刷新，不能只凭 200 提示已开始。unknown 是 step 状态，attention/cancel_requested 是 run 状态；分别表达结果待核对/需要处理/正在停止后续任务，不能显示已完成或已退款，也不提供重新生成替代原任务。
- 进度来自公开事件和当前 GET 快照，作品仅来自 artifacts 列表。只展示已返回的正式图片；父 run 尚未完成时允许展示已成功的部分作品。按 planDigest/stepNumber/position 分组区分历史计划，不创造版本号或把旧作品算成本次新输出。visualReview 为 not_performed 时显示“尚未进行视觉审核”。
- 作品卡提供同源预览与 downloadPath 链接，不发原下载 POST、不修改下载标记。固定展示媒体加载失败和重试；不暴露私有对象地址或 provider 异常。

## 3. 浏览器 API 客户端与状态边界

1. 新客户端只使用固定同源 `/api/agent` 路径，ID 按既有规则校验并单次编码，query 由 URLSearchParams 构造。fetch 使用 credentials:same-origin/cache:no-store/redirect:error；浏览器自然发送 Origin，不能伪造身份或接受任意 endpoint/baseURL/header 配置。测试可显式注入受控 fetch；生产组件无 fake 默认分支。
2. 对 JSON 做有限大小读取和最低必要结构校验；列表项只取白名单字段，拒绝类型错误、不安全整数/状态、外部地址、SVG/data/javascript URL。所有 contentPath/downloadPath 必须与对应 id 的固定同源 API 路径一致，不能仅判断“以 / 开头”。错误统一映射有限中文文案，未知原文不渲染。React 文本输出，不用 dangerouslySetInnerHTML。
3. 每个明确创建 run 的用户意图生成一次 Idempotency-Key，保存当次不可变请求快照；网络中断/结果未知时保留同 key 和同 payload，仅由用户显式“重试本次请求”重放。编辑不应改变该待确认请求，也不能静默换 key 再提交。409 idempotency_conflict 必须停止并提示冲突。
4. approve 同样冻结 key/revision/digest；重放原请求不扩授权。revision_conflict/plan_changed 后先刷新当前 run 并要求重新审阅，新审批只由新的明确点击产生，不自动在最新 revision 上重试。cancel 传当前 expectedRevision，冲突后刷新状态，不自动批准/重开任务。
5. createThread 没有幂等协议：双击互斥，发送后结果不明不能自动再次创建。提示刷新会话目录选择已有会话，或由用户明确另建；不要以随机重试制造空会话。所有写操作有同步互斥标志，不能只靠下一次 React render 才禁按钮。
6. 本批请求恢复仅保证组件当前会话生命周期；不把私有 brief、请求体、审批或身份存入 localStorage/sessionStorage。刷新后加载服务器会话目录，不自动重放 POST；不宣称能恢复未拿到响应的客户端意图。写锁覆盖实际在途 POST，期间禁用本组件的会话切换；有界超时后进入“结果未知”并保留原快照，用户可显式重试或明确放弃本地意图后导航，放弃不代表服务器取消。宿主强制 sessionEpoch 改变或401优先清空和隔离迟到 POST 回执，不能被写锁阻挡；卸载同样不再落 UI 结果，不能把 abort 当服务器未提交证据。
7. 组件接收宿主的非秘密 sessionEpoch 标识和 onSessionExpired 回调（不把 sessionEpoch 当服务器身份）。标识改变或401时中止在途读、清空素材/请求快照/run/作品和事件 cursor，再通知宿主；不能让上一账户迟到结果进入新账户。组件不实现登录/密钥输入，也不接触真实账号管理。
8. 所有异步读取有 AbortSignal 和有界超时；run/会话切换、卸载、隐藏时停止后续自动读取，用 epoch 防迟到覆盖。读取失败可保留同一账户已展示作品并明确标旧状态，但401清空全部私有内容。

## 4. SSE 与有界刷新

- 实现独立可测的增量 SSE 解析，只消费既有 `run_status`/`step_status`，验证 id、data.seq、event/type 一致及安全递增整数；stepNumber 为1-based。支持 UTF-8/chunk/CRLF 边界、注释和 retry 行，拒绝超大帧、超量事件或不合法 JSON；有限页最多100事件，单页总字节上限256 KiB。
- 保存每个当前 run 已连续接收的最高 seq（从0开始）；重连只用 after（不同时发送两种 cursor），重复 seq 可忽略但不能回退、重复插作品或触发 POST。收到高于下一期待值的 seq 时停止本页，不推进到该 seq，保留最后连续接受的 cursor 后重读，不凭空补事件或越过缺口。解析/传输失败及部分帧断流同样保留最后已接受 cursor，下一次读取重放，连续失败仍受下述3次上限约束。
- EventSource 的自动重连不适合本批有限页协议；使用受控 fetch 读完一页后明确调度。最多一条读链，完成一页后按需刷新 GET run/artifacts，以 GET 快照判断当前状态，不由历史事件覆盖更新 revision。
- queued/running/waiting_job/cancel_requested 时可每3秒刷新，连续失败3次或单次观察5分钟即停止并显示“手动刷新”；attention/waiting_approval/waiting_review/终态不无限轮询。页面隐藏时暂停，恢复可手动刷新。一次 page 请求和重连都不运行/唤醒任务。
- SSE满页时允许有界追读（例如每轮最多3页）以推进 cursor，之后仍等待下一轮；空页不忙循环。离开当前run时取消订阅，不发送cancel API。未实现WebSocket或自定义无限长服务。

## 5. 验证与交付

- 纯客户端测试覆盖路径/response schema/媒体路径、32 KiB请求上限、幂等快照不变、写互斥、409刷新但不自动POST、未知createThread不重发、401/会话切换迟到隔离、分页空页和cursor推进。
- SSE解析与调度用可控chunk/时钟/Promise验证分片、重复/非法id、坏JSON、上限、分页结束、重连cursor、隐藏/卸载停止、旧快照不覆盖新revision、不会触发写操作。测试行为，不镜像实现。
- 在本批独占临时目录制作 React 预览与受控 HTTP/浏览器网络夹具，使用现有已安装编译和浏览器工具，不新增依赖或启动真实Next服务。夹具只模拟公开DTO/同源媒体；页面清楚标注“离线界面预览”。不导入正在实施的 agent-app 或 demo，不占DB。
- 实际浏览器检查桌面1440px与手机390px：选择/排序素材→填需求→创建→审批→进度→部分作品/unknown→完成下载；同时验证未配置503、未登录401、响应丢失同key重试、计划冲突、切换run迟到结果，以及键盘操作/焦点/可见label/空态/加载/错误态。保存本地截图与可复核检查结果，不称为真实生成效果测试。
- 遵循现有已安装 browser/playwright 工具规范；只操作本次创建的loopback页面，完成后关闭自己的server/browser resources。不得操作用户已有页面或账户。
- 记录实际命令/测试计数/浏览器结果/截图路径/清理证据，状态改待验收，冻结新增产品文件与测试 hash。全局验证及真实后端贯通由统筹后续协调。
- 明确未完成生产页面挂载、上传、真实模型/供应商/费用、反馈修改；声明未为复刻读取或复制Hypit源码。不把本批界面预览当整体项目完成。

## 执行记录（2026-10-17，CLIENT-W4B）

本批独立工作台组件、浏览器客户端和离线 HTTP/浏览器验收已完成，新增产品及测试文件已冻结，等待统筹验收。没有挂载生产页面，没有启动数据库，也没有执行真实后端贯通。

### 实现及文件

新增产品代码共 10 个文件：

- `apps/web/lib/agent-client/types.ts`、`schemas.ts`、`api.ts`：公开 DTO 的 type-only 引用、白名单投影、固定同源路径和媒体路径校验、256 KiB 响应/32 KiB 请求上限、总时限、有限中文错误。GET/cancel 响应 runId 必须与请求目标一致，createThread 的毫秒日期与列表 ISO 日期分别校验。POST 成功头部后的坏 JSON、截断或超限响应保持结果未知。
- `apps/web/lib/agent-client/events.ts`、`observer.ts`：分片 UTF-8/CRLF SSE、有界帧/页面/事件数、连续 cursor、重复去重及缺口停止。单读取链每轮最多三页、3 秒间隔、3 次连续失败或 5 分钟停止；401立即停止，隐藏后暂停并要求手动恢复。观察器接收已展示快照，只有不低于已知 revision 的快照可以更新状态及调度依据。
- `apps/web/lib/agent-client/studio-types.ts`、`controller.ts`：同步写互斥、不可变幂等意图、未知写显式同 key 重试、未知 createThread 不重发、409 刷新并重新审阅、身份/视图代次隔离、读取取消、当前任务目录状态同步。分页作品不会被自动首屏刷新覆盖；历史审批回执准确表达 validity。
- `apps/web/components/agent-studio/AgentStudio.tsx`、`StudioView.tsx`、`StudioView.module.css`：宿主仅传 `sessionEpoch` 和 `onSessionExpired`；账户标识变化同次 render 更换内部组件，401 更换表单 key 并清空内容。桌面 260px 目录、移动折叠目录、素材选择与排序、六角色/标签、需求表单、范围授权、事件提示和正式作品下载。所有样式局限在 CSS Module；没有生产 fake 分支和私有本地存储。

新增纯测试 4 个文件：`apps/web/scripts/tests/agent-client-api.test.ts`、`agent-client-controller.test.ts`、`agent-client-events.test.ts`、`agent-client-observer.test.ts`。

预览、HTTP 夹具、构建及浏览器脚本、截图和日志均在 `.codex-tmp/commerce-agent/core/w4b/`。`preview-entry.tsx` 明确显示“离线界面预览”，PNG 为纯色占位素材；`fixture-server.mjs` 只监听 `127.0.0.1` 随机端口，未导入 agent-app/demo。

### 实际验证

在仓库根执行（PowerShell）：

```powershell
$w4bTests = @(rg --files apps/web/scripts/tests -g 'agent-client-*.test.ts' | Sort-Object)
node apps/web/node_modules/tsx/dist/cli.mjs --test @w4bTests
node apps/web/node_modules/typescript/bin/tsc --noEmit -p .codex-tmp/commerce-agent/core/w4b/tsconfig.json
node .codex-tmp/commerce-agent/core/w4b/build-preview.mjs
node .codex-tmp/commerce-agent/core/w4b/run-browser-checks.mjs
```

- 纯客户端最终输出：`tests 32 / pass 32 / fail 0 / cancelled 0 / skipped 0`，退出 0。API 10、控制器 9、SSE 5、观察器 8。日志 `client-tests.txt`。
- 局部严格类型检查退出 0，`scoped-typecheck.txt` 无诊断。配置关闭 incremental，包含本批客户端/组件/测试及 next-env；未运行全局 typecheck。
- 浏览器构建 19 个输入，metafile 检查服务器运行时代码为 0；未将 Prisma、Node crypto/fs、agent core/session/read/app 或 provider 代码打包到浏览器。证据 `bundle-metafile.json`。
- 使用已安装 Playwright/Chromium，未安装 CLI 或依赖，未使用真实 Next 服务。桌面 `1440×1000` 和手机 `390×844` 均完成素材选择/排序、填写需求、创建、审批、部分作品与 step unknown、完成、真实浏览器 GET 下载。下载文件 PNG 签名正确，没有旧下载 POST。
- 浏览器共 **9/9 场景通过**：桌面完整流程、手机完整流程、响应丢失后的同 key 同 payload 重试、计划冲突后新点击新 key、新旧 run 迟到隔离及宿主 epoch 清空、401清空并通知宿主、503不可用、媒体错误原路径重试、加载及素材空态。另验证 390px 无横向溢出、可见按钮最小44px、可见 label、键盘 Tab 焦点描边、浏览器 localStorage/sessionStorage/cookies 均为空。
- 浏览器未捕获页面脚本异常，外部请求为0。完整逐场景结果在 `browser-report.json`。最终浏览器运行结束时间 `2026-10-16T17:50:17.934Z`。

首轮控制器测试先因缺少模块失败，然后实现并通过。复核中修正了 POST 坏响应的未知结果标记、冲突后旧审批仍可点击、旧 revision 终态误停观察和作品分页被首屏覆盖的问题；均补充对应行为测试。浏览器首轮暴露的是夹具/驱动问题：选择器改用实际可访问名称对应的 combobox；断流夹具从连接立即关闭改为成功头部之后截断响应体，避免浏览器网络层重试直接取得原回执。没有为通过测试而改变业务断言。

### 浏览器证据

- `desktop-partial.png`、`desktop-complete.png`：桌面部分作品/结果待核对及完成下载界面。
- `mobile-approval.png`、`mobile-complete.png`：手机范围审批和完成界面。
- `unknown-request.png`、`plan-conflict.png`、`session-expired.png`、`service-unavailable.png`、`loading.png`、`empty-assets.png`：恢复、冲突、失效及空/加载/错误态。
- `desktop-final-aria.txt` 及各场景 `*-initial-aria.txt`：可访问性快照。
- `fixture-download.png`、`mobile-fixture-download.png`：本地 HTTP 夹具的浏览器下载证据，不是模型生成作品。

### 复核、冻结与清理

按实际原生 spawn 参数分工：API、SSE 初稿、展示组件分别为 `gpt-6-sol / medium / fork_turns=none`；独立状态边界只读复核为 `gpt-6-astra / high / fork_turns=none`。主代理承担状态控制、宿主组件、集成、浏览器与最终验收；SSE 类型诊断及调度边界由主代理接管修复。只读复核列出的4项均已闭环，最终复核未发现新的必须修复项。上述模型信息依据实际 spawn 参数，而非子代理自报。

- `.codex-tmp/commerce-agent/core/w4b/freeze.sha256.json` 冻结 **14 个新增产品/测试文件**。
- W3C 原冻结清单20个文件重新核对，变化0；没有改其公开接口或实现。
- 最终9个 loopback 端口关闭后均连接验证为 `ECONNREFUSED`，专用浏览器已断开，所有专用 context 已关闭；清理结果见 `cleanup.json` 和 `browser-report.json`。未操作用户已有浏览器页面。
- 本批没有运行 PG，没有生成 Prisma client，没有读取凭据/env，没有真实登录、真实账户、外网调用或付费调用；没有 commit/push/deploy，没有修改生产页面、路由、导航、全局样式、数据库/helper、agent-app/demo 或他人进行中的文件。
- 未为复刻目的读取或复制 Hypit 源码：**否**。

### 未做、限制与待确认

本批只验收独立组件和受控公开 HTTP 夹具。生产页面挂载、APP-W4A 真实后端贯通、已有素材上传接入、真实模型/供应商/账单、视频、反馈修改均未实施；界面中的授权计量不等于余额、扣费或退款。请求意图只保存在当前组件会话内，刷新不自动重放 POST。全局类型检查及真实后端贯通由统筹在并行批次冻结后另行协调。

本批无新增需要用户拍板的问题，等待统筹按原规格验收。
