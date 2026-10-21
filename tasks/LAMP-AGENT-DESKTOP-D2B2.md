[待验收] LAMP-AGENT-DESKTOP-D2B2：本地浏览器授权与 Host 私有身份

日期：2026-10-17。依据用户接受的桌面方案、CONTROL54/56及当前持续本地实施授权。B1服务、逐记录仓库、schema与迁移保持冻结。此规格明确释放B2文件，不代表生产登录或商家发行。

## 1. 实施范围与唯一负责人

主线程掌握协议、持久状态机、共享文件、集成与验收。新增网站 `apps/web/lib/desktop-auth-http/{contracts,handler,node-server,index}.ts` 和 `apps/web/scripts/tests/desktop-auth-http.test.ts` 由HTTP子代理独占；新增桌面 `packages/lampstage/desktop-auth/src/{transport,loopback}.ts` 及两个同名 `.spec.ts` 测试由网络子代理独占。两个子代理均使用实际spawn参数 `gpt-6-sol / medium / fork_turns=none`，不得改彼此文件、B1、manifest或运行全局/DB验证。主线程先发布双方契约，审查者只读。

主线程释放以下准确增量：桌面新包 `packages/lampstage/desktop-auth/**` 的其余文件；`packages/lampstage/client-workbench/src/client/LoginStatus.tsx`、其样式/测试及现有index/manifest/tsconfig；新包与workbench的根tsconfig路径、bundle/lampstage-desktop的manifest/cordis.patch.yml、pnpm-lock.yaml；`apps/desktop/src/{main,host-process}.ts` 与新 `lampstage-auth.ts` 及对应测试；`apps/desktop-host/src/index.ts` 与新 `lampstage-auth.ts`、两个app的manifest/tsconfig（仅新增包接线）；桌面显式本地fixture启动参数及其既有脚本测试。`Start-Lampstage.ps1` 可增加可选公开fixture-origin参数，默认仍离线。仅重建受到源码改动影响的D1构建产物。

主线程另可新增网站 `apps/web/scripts/desktop-auth-fixture.ts`、`apps/web/lib/desktop-auth-http/fixture.ts` 及 `apps/web/scripts/tests/desktop-auth-integration.test.ts`；复用既有隔离PG helper和迁移链，不改helper/schema/旧迁移。证据放 `.codex-tmp/commerce-agent/desktop/d2b2/**`。本规格、D2B计划/报告/CONTROL由主线程维护。旧网页Agent、三个旧专项、Expert/部署工作冻结。无新增第三方依赖、真实账号/凭据/费用、生产迁移、部署、commit/push、真实任务worker或Hypit源码访问。

交付说明补充：主线程可同步 `apps/desktop-harness/LAMPSTAGE-DESKTOP.md` 的本地fixture启动、停止和阶段限制。fixture CLI可提供可选audit-file，仅写最多256条固定路由/方法/Origin分类/Fetch-Site分类/状态码，不写URL查询、Cookie、Authorization、请求体或令牌。

## 2. HTTP v1

构建接线补充（仍由主线程唯一写入）：根 `tsconfig.host.json` / `tsconfig.client.json` 各新增本包对应face引用；Typert发现只读取aggregate直接引用，不能以desktop-host的传递引用代替。新包使用独立host/client叶配置及solution配置，hostPhase提前产出安全Remote契约。

独立注入式 `createDesktopAuthHttp({origin,service,browserIdentity,now?})` 返回 `{handle(Request):Promise<Response>,dispose()}`。可信browserIdentity由服务器注入，返回 `{subject,label,context}` 或null；context仅传B1的authenticateBrowser，永远不把请求体中的accountId当作身份。GET授权和POST确认都重新取得当前浏览器身份，subject必须一致。只绑定显式origin，URL/Host重复、非规范路径、额外query、超限内容均固定错误，不反射输入或异常。

- GET `/desktop-auth/authorize`：唯一query字段clientId、redirectUri、state、codeChallenge、codeChallengeMethod、scopes（空格分隔）及可选deviceLabel；调用B1 parseAuthorization，URL上限4096。已认证后生成短期5分钟、最多256条内存intent，随机独立intentId、cookie绑定值与CSRF值。cookie为HttpOnly、SameSite=Strict、Path=/desktop-auth；https加Secure。本地fixture使用127.0.0.1 http，明确测试用途。表单只包含intent、csrf、decision。
- POST `/desktop-auth/confirm`：必须精确Origin，同源Sec-Fetch-Site（若有），URL无query、Content-Type application/x-www-form-urlencoded、UTF-8 body上限16KiB、唯一字段intent/csrf/decision。校验cookie、CSRF、当前subject及TTL；在异步authorize前原子移除intent。approve后303到已验证loopback的code/state；deny后303到同一loopback的error=access_denied/state。任何重放不得再创建code。HTML全部escape，CSP无脚本，form-action仅同源及本次已验证的精确loopback origin，frame-ancestors none；表单HTML使用same-origin Referrer-Policy保证同源POST有可核验Origin且跨源不带Referer，API及确认303保持no-referrer；所有响应no-store，不加载第三方资源。真实Chrome实跑发现原no-referrer会把POST Origin置为null，因此修正页面策略，严格Origin校验不放宽。
- POST `/desktop-auth/exchange`、`/refresh`、`/revoke`：只接受无Origin、无Sec-Fetch-*的原生JSON请求、无query、16KiB上限。请求体与B1的exchange/refresh原样契约；revoke同refresh。exchange/refresh返回原始DesktopGrant JSON，revoke返回204。禁止CORS/OPTIONS/表单请求。错误仅 `{error:允许的固定错误码}`。
- GET `/desktop-auth/me`：原生请求、无query，精确Bearer头，B1 authenticate要求account.read，返回DesktopPrincipal（不含token）。它是身份确认依据，health/capabilities不作为凭据验证。

Node adapter仅本地测试：`listenDesktopAuthHttp(factory)` 绑定127.0.0.1:0，将真实origin传给factory；返回origin与close。严格唯一Host，拒绝任意absolute-form请求，16KiB流式上限、5秒request/headers超时；关闭时销毁残留socket。无访问日志、URL/query/body/header输出。通用handler本身也做有限body读取，不能依赖adapter才限流。

## 3. Host wire / loopback

新包的 `types.ts` 是主线程拥有的独立wire类型，不从网站运行时导入。`AuthClientError`只使用固定code、不带cause或原异常。transport只接受显式规范 `http://127.0.0.1:<port>` fixture origin；未来生产域名另需规格。方法exchange、refresh、authenticate、revoke；固定path、redirect:error、credentials:omit、5秒可取消请求、16KiB响应流上限；逐字段验证grant/principal、不接受多余字段或未知scope；不会把URL/响应/secret写进错误。

loopback `startLoopback({state,signal?,timeoutMs?})` 真实listen(0,'127.0.0.1')，返回redirectUri、code Promise及close。仅GET `/oauth/callback`、精确唯一Host、最多1024字符URL，query仅唯一state与code或error=access_denied。state固定43字符，code严格dca_格式；错误state/无效path不能消费合法尝试。唯一合法callback先claim再返回固定无资源HTML并关闭监听，第二次不可消费。超时/abort/close都会固定失败并释放socket；不得把code交给renderer。

## 4. 私有持久状态机

仅Host拥有 `lampstage-desktop-auth/session` kind:grant记录。包内私有store adapter通过credentials.modifyRecord作原子CAS，undefined表示保持原记录；网络不在DPAPI/file锁内。payload固定version/origin/epoch/phase与必要私有grant/principal，origin必须和当前显式配置匹配。每次登录、登出、刷新预占使用新随机epoch，所有迟到响应只能按原epoch与phase条件提交。记录错误和provider错误均固定脱敏。

ready是经真实HTTP `/me` 验证后的grant。pending仅保存epoch，没有code/verifier。刷新必须先原子写refreshing再发送旧refresh，进程内单飞和跨进程CAS只允许一个发送；刷新不确定、丢响应或启动读到refreshing时必须重新登录，禁止自动重试旧refresh。refreshing保留旧grant只用于撤销，不允许业务使用。启动读到pending同样要求重新登录，不能自动重开浏览器。signed-out/reauth是无token的持久墓碑，不能用删除记录绕过并发。

signOut首先成功持久化新epoch无token墓碑，再取消本机登录并尽力撤销旧refresh；本地持久化失败不能显示登出成功。cancel只作用于相同attemptId。已取消/已登出后得到的新grant应尽力撤销，不能写回旧epoch。重启ready须真实/me验证；网络不可用只显示unverified，不能称已认证。私有业务取access前再次验证；该方法不装饰Remote。dispose释放listener并等待在途操作，不自动删除合法grant。

## 5. Electron 与 UI

默认没有fixture origin时登录显示未启用，原离线生成不变。显式公开origin由Electron启动参数读入、严格解析、加入净化后的Host环境；不读项目env或真实凭据。Host产生 `{type:'lampstage-auth-open',attemptId,url}` 私有IPC，只含授权request（无token/code/verifier）。Electron独立核验固定origin/path/query并按attempt去重，然后shell.openExternal。失败只回固定错误，不日志URL。renderer通用window.open/navigation不得成为该登录URL的替代通道。

renderer的Remote仅getState/start/cancel(attemptId)/signOut/verify与安全状态stream（若需要）；只返回status/accountId/attemptId/固定issue和fixture标记。无authorize URL/token/code/verifier/任意origin或accountId参数。新sidebar登录卡明确“本地账号验证 / 模拟商家”，显示连接、取消、退出、重新验证；不能把此fixture称真实Lampstage登录。保留唯一Harness AgentLoop。

## 6. 本地fake身份与验收

fixture只能在隔离PG与127.0.0.1运行，seed两个合成User。单独fixture adapter显示“模拟商家A/B”选择页，独立随机cookie/session、同源CSRF与TTL，选择表单映射到服务器固定两账户，不提供任意用户id登录。普通授权handler永远只看到可信cookie解析端口。未来正式网站session adapter、生产部署/账号不在范围。

主线程串行跑新HTTP真实socket测试、Host transport/loopback/broker测试，再隔离PG端到端；覆盖CSRF、cookie/subject切换、重复字段、Origin/CORS、容量/超时、PKCE与撤销、刷新并发/不确定、重启、logout/callback竞争和secret不出安全DTO。需要实际Windows DPAPI grant独立进程恢复及真实Electron卡片→系统浏览器→loopback→已验证状态、退出/重开验证；不可用测试替身宣称实际UI验收。随后重建受影响桌面、网站typecheck、必要相关回归，检查本批监听/进程/PG归零。历史adG8r9保留目录不删除、不当本批遗留。所有未实际通过项在报告列明，D2B/整体状态不得提前改完。

## 执行记录

主线程已完成本批本地集成验收；按仓库流程保留待验收标记。报告：`docs/superpowers/reports/2026-10-17-lampstage-desktop-d2b2.md`。

- 已实现上列HTTP/CSRF、隔离PG fixture、Host私有broker/transport/loopback、DPAPI grant、Electron受限浏览器IPC及登录状态卡；B1身份核心/表/迁移未修改，没有生成Prisma客户端。模型与图片业务尚未接入。
- HTTP、网络、broker测试、DPAPI测试、UI与PG集成测试由独立文件负责人交付；普通任务实际spawn为`gpt-6-sol / medium / fork_turns=none`，安全审查与真实UI诊断为`gpt-6-astra / high / fork_turns=none`。主线程修正共享接线、持久竞态与浏览器策略并统一实跑；末轮只读复核无剩余可确定P1/P2。
- 最终桌面构建artifacts **7通过/0失败/0跳过，69.64秒**，check **2通过/0失败/0跳过，22.60秒**；网站typecheck退出0。新HTTP最终**6/6通过**；真实PG/HTTP集成组合**Node统计13/13通过**（6个HTTP用例及6个PG子场景与1父项）。二者重叠不相加。
- Host等8文件62项均通过；最初9文件综合测试另含登录UI3通过1失败，失败原因是新测试在mount后才开启fake timer，已修正计时器安装时机而保留旧读不得覆盖登出断言。随后真实UI又发现API实例替换使busy卡住；新增回归实际红灯后修复。最终受影响3文件**7/7通过**（登录5、workbench生命周期1、真实Gateway/registry消费者注入1）。各组有重叠，不伪称一次综合运行全绿。
- 真实Windows DPAPI三独立进程合成grant写入→恢复/me→登出→再启动无旧grant通过。真实Electron经系统Chrome选择A并授权，HTTP交换/me成功；正常退出后同home重开，实际refresh/me成功，卡片显示A已验证；退出后再经系统浏览器连接B并显示B已验证，最终退出账号。旧离线会话保持1件作品、同一jobId，未重跑生成。
- 实跑修复了Cordis namespace未声明注入、浏览器no-referrer导致Origin:null、回调CSP精确端口许可和UI生命周期busy卡死。失败截图、脱敏HTTP审计、红绿日志及最终截图均保留，不把代码审查代替运行验证。
- 最终所有本批桌面/Host/启动器/fixture进程已退出；24个已记录端口全部拒绝连接；当前/非预期临时PG目录0、postgres进程0。历史`lamp-agent-pg-adG8r9`原样保留。专用home保留DPAPI密文及无token登出墓碑，未出现明文.credentials.yaml。
- 未做：正式网站session适配、真实账号/模型/供应商、生产迁移/部署、真实worker、计费、commit/push或商家安装器。为复刻目的触碰Hypit源码：否。无新增用户拍板问题；后续先写D2C单次流式网关准确规格，D2及整体产品尚未完成。
