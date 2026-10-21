# [待验收] CLIENT-W5E — 素材上传工作台交互与独立浏览器验证

状态：**已完成并冻结，待统筹验收（2026-10-17）**。唯一实施负责人为原图片聊天 `01a144e5-aa97-7cd0-aa6a-fdf67533f32c`。本批仅前端契约和独立夹具；纯38/38、局部strict tsc退出0、HTTP上传15/15、原交互9/9及commit受控fetch1/1均通过。W5D继续独占PG，全局检查及真实后端装配由统筹另批安排。

## 1. 精确授权与并行边界

- 仅允许修改 `apps/web/lib/agent-client/{api.ts,types.ts,schemas.ts,studio-types.ts,controller.ts}`、`components/agent-studio/{AgentStudio.tsx,StudioView.tsx,StudioView.module.css}`；可新增同目录上传专用纯前端小文件及 `scripts/tests/agent-client-upload-*.test.ts`。仅在类型适配必需时最小修改现有agent-client测试的fixture，不删除或放宽既有断言。
- 所有backend、core/model/ledger、jobs（含image-agent-runtime）、app factory/dispatcher/HTTP桥接、session/read/assets、生产routes/页面/导航、全局样式、Expert/视频、schema/client/migrations、package/lock/helper及旧W4B/W4C夹具/截图/日志冻结。本批明确不挂载生产POST，不把已有32KiB JSON桥接放宽。
- 当前内核W5D独占PG，本批**完全不得运行数据库、migration、generate或原W4C真后端demo**。可跑前端纯测试、只包含本批前端文件的局部typecheck与独立浏览器HTTP夹具。全局typecheck由统筹等双方冻结后串行执行。
- 新预览、HTTP fixture、构建及浏览器脚本/截图/日志放 `.codex-tmp/commerce-agent/image/w5e/**`；可只读参考旧W4B脚本，再创建本批独立副本，不能覆盖旧验收证据。只能临时loopback、假身份/假DTO/固定小图片，拒绝外部请求，所有server/browser/context结束后关闭，不留常驻服务。

## 2. 入口与API契约

1. 为AgentStudio添加显式可选 `uploadsEnabled?: boolean` 能力prop，默认false保留现有调用方行为；独立W5E预览显式true。false时不显示可操作上传入口，也不发POST，不猜测当前backend是否已挂载。该能力只控制UI，不作为认证或服务器授权；sessionEpoch仍是唯一会话隔离标识。
2. 新API `uploadAsset(file/immutableBlob, signal?)` 向固定同源 `/api/agent/assets` POST，FormData仅一个`file`字段，原bytes不变；不设置Content-Type/boundary，不发owner/query/自定义credential/幂等key，不转base64或放入32KiB JSON。credentials=same-origin、no-store、redirect=error，与已有路径保护一致。
3. 单文件1..5MiB，客户端提示/预检仅允许JPEG/PNG/WebP声明MIME（image/jpg可规范）；不把前端预检当真实解码。文件名仅本地文字提示或固定安全multipart名字，不作为key/身份；多文件、空文件、超限和不支持类型在发送前固定错误且零请求。浏览器File/Blob原bytes做不可变快照，不能通过重试时重新读取选择框换成其他文件。
4. 唯一成功为200且严格投影 `{asset,reused:boolean}`，asset复用已冻结AssetDTO形状和固定contentPath校验，不接收外部URL/私有字段。成功没有百分比/视觉合格推断，reused只表示同账户内容复用。
5. 请求有有界deadline/AbortSignal和有限JSON响应读取，错误只展示白名单中文说明。当前代际401触发现有失效清理；契约明确拒绝的400/403/404/405/409/413/415固定失败。**499/request_aborted必须按发送后取消视为未知**：冻结服务可在DB已提交后的停止检查返回499。408、网络/超时、开始发送后的客户端取消、5xx（含503/504）、成功状态却无有效回执及其他不能证明未注册的响应均视为结果未知，保留同一bytes意图供用户明确重试，禁止自动POST重试。发送前取消/预检失败可明确为未发出；不能根据客户端abort断言服务器没注册。
6. 旧JSON写API、事件观察和错误行为保持兼容；新增multipart可用单独受限helper或可证明兼容的共享层，不能让老POST默默变成FormData或放松响应限制。真实上传权限/Origin仍由已冻结backend执行，前端不伪造它。

## 3. 独立上传状态与会话隔离

1. 同一工作台至多一个上传意图，状态至少区分可上传、发送中、结果未知、明确失败、成功。原File/Blob只保留在controller私有内存，不进StudioState公共快照、localStorage/sessionStorage、URL、日志或SSE。公开状态只含必要显示信息、固定错误和可执行动作。
2. 提供选择文件、明确上传、取消本次等待、原文件重试、放弃本地意图。发送中禁止第二次上传；未知时不能选另一个文件冒充原请求。取消只终止客户端等待，清楚提示服务器可能已收到；放弃只清本地保留，不删除已上传资产或取消已有run。重试重新构造multipart但必须是同一原bytes/MIME快照，不依赖文件名相同。
3. 上传状态不能覆盖原create/approve/cancel的pending与幂等快照。上传sending/unknown时禁止创建新任务或新授权，避免误认为未确认素材已包含在计划；既有run的取消仍按原独立规则可操作。若已有JSON写pending则不启动新的上传；不能互相清掉intent、解锁或错误提示。上传不清空当前brief/selected/顺序/标签，不自动更改已确认计划。
4. 每次await返回均核对当前session identity与上传attempt generation；取消/重试/放弃后旧响应（含旧401）不能插列表、覆盖新错误或影响新session。reset/epoch切换/dispose/401必须abort并清空私有文件、状态和相关预览；onSessionExpired一次且只对当前请求。组件沿用sessionEpoch同次render keyed remount，不能等effect才隐藏旧账户内容。
5. 浏览器fetch取消可能先于底层结束；保证迟到响应被消费/取消且不会更新状态，清理本次监听器/reader/timer。不能为了等待任意不遵守abort的fixture而让新session显示旧内容。可合理依赖原生fetch停止契约，测试须实际释放所有人工gate后关闭宿主。

## 4. 素材列表与页面行为

1. 成功仅把服务端返回的asset纳入当前账户可选目录，按id去重，用户手动选择并设置角色/标签；不自动选中、创建run、发送审批或启动任务。重复同bytes返回同id时目录不重复。
2. 上传成功会改变目录排序：取消并使旧asset读请求失效，旧分页cursor立即失效，重新从第一页获取cursor后才可继续分页。迟到的旧第一页/旧append不能覆盖新上传条目或恢复旧cursor。与run/thread读状态分离，不重置当前任务。
3. 返回的reused资产可能很旧且不在第一页；至少保留最近一次成功回执对应条目供立即手选，即使随后第一页不包含它。该保留只属于当前session，按id合并且有界，不制造服务端分页项数/排序或伪造下页cursor。后续loadMore仍按服务端cursor取并去重。
4. 上传区放在现有“素材与需求”的素材选择前，保持1440桌面和390手机布局。单文件原生file input +明确上传按钮即可，不要求拖放/多文件/裁切/压缩。用真实不定进度“正在上传”，不要假百分比。可不做本地预览；若用object URL，选择变化/取消/会话销毁都必须revoke。
5. 显示实际限制“JPEG、PNG、WebP，单张不超过5 MiB”；键盘可访问、标签关联、状态用role=status，错误role=alert。`uploadsEnabled=false`保留原空列表说明；true时空列表引导上传。状态文案不暴露DB/SHA/幂等实现细节。
6. 能力prop变化不应在同session内悄悄重新挂载整个表单或丢失brief/selected；若从true变false，停止并清理上传意图/入口，保留既有工作台状态。true恢复后从空上传状态开始。服务器数据仍按原sessionEpoch隔离。

## 5. 验证与交付

- 纯API测试：准确单file multipart且无手工boundary、原bytes、固定path/headers、0/超限/type/多文件零请求、200严格DTO/reused、401/403/409/413/415明确拒绝、499/request_aborted及408保留同bytes未知意图、503/504/网络/超时/发送后abort未知、响应大小/污染字段/外部contentPath拒绝、无自动重试。
- controller测试：发送前单飞锁；原bytes未知重试；重复id；cancel/abandon/retry代际晚回隔离；旧401不影响新session；epoch/dispose清文件；与JSON pending/create/approve/cancel互不覆盖；上传success中旧page/append晚回不覆盖，旧reused不在第一页仍可见，后续分页去重；开关变化保留brief/selected（涉及React的用浏览器验证）。
- 独立浏览器fixture必须是真multipart分支，在旧fixture的32KiB JSON处理之前路由。固定已知bytes生成asset响应，对同bytes返回同id，以此验证前端行为；不能把fixture结果写成真实PG防重或后端贯通已验收。
- 浏览器实际操作至少：1440/390选择真实小图片并明确上传→目录出现→用户手选；同bytes复用；服务器已模拟接收但回503→原文件重试；发送中取消并放弃后的迟到结果隔离；epoch切换和401；超限/不支持零POST；旧JSON创建/审批基本行为回归；uploadsEnabled默认关闭/动态关闭保留当前需求；桌面/手机截图、控制台错误/外部请求0、全部资源关闭。
- 只重跑受影响旧agent-client纯测试和本批新增测试。可在本批独立构建目录运行旧浏览器回归逻辑验证兼容，不能重写旧截图/报告。全局typecheck及后端浏览器贯通留给统筹后续安排，不擅自启动W4C。
- 交付实际命令/通过失败跳过/退出码、截图和资源清理、被修改旧文件与新文件SHA冻结清单、能力prop与未知上传说明。完成后保持冻结，等统筹验收及后续app装配规格。

## 6. 执行记录（2026-10-17，待统筹验收）

- 已实现默认false的uploadsEnabled、原Blob不可变快照/单file multipart、严格200回执、有限响应与deadline；499/408/网络/超时/发送后取消/5xx保留同bytes未知意图且无自动重试。私有文件不进入公开state/日志/存储。上传与JSON pending独立，现有run取消保留旧规则。
- controller先失效旧asset read/cursor再取第一页，单回执pin保留很旧reused供手选；不自动选图/run/审批。能力变化保留需求、选择、标签、角色和顺序；epoch同render key隔离。补充layout cleanup使旧controller在卸载commit失效；受控RED时signal未abort，GREEN已abort，两次均未观察宿主失效误通知。
- 修改8个列名原前端文件和1个旧controller测试fixture（仅新增required API成员，不放宽断言），新增upload.ts及2个上传测试文件，共9改旧/3新增源码测试文件。独立脚本/构建/HTTP fixture/截图/报告仅位于image/w5e；完整文件列表与实际命令见delivery.md及freeze-manifest.json。
- 最终新API8+新controller11+旧API/controller19，**38/38，失败/取消/跳过0，1567.569ms，退出0**。局部strict tsc含本批预览最终退出0；外置预览首次缺React类型解析的历史记录保留，局部config显式指向现有web类型后通过，未修改依赖。未运行全局tsc/DB/migration/generate/W4C真后端demo。
- 产品最终修复后实际重跑HTTP上传15/15及原交互9/9，另commit受控fetch1/1。1440/390真实固定小图multipart、同bytes复用、503/499重试、2018旧回执、旧首页/append、新cursor、cancel/abandon/epoch/401、0POST预检、动态能力保表单和既有run取消均通过。主代理实际查看桌面/手机截图，无横溢出；fake HTTP不证明真实PG/生产上传。
- 最终25个context/server关闭、410个handler结束、7个HTTP gate及1合成fetch gate结束、25端口ECONNREFUSED、外部请求0。新场景应用console/pageerror0，另4条故意原生HTTP；旧场景8条故意资源错误逐项复核且pageerror0。保留一次历史布尔端口探针失败（未保存code，不能归因）；增加原始probe记录且未放宽拒连断言，8次独立诊断与最终完整验证通过。
- 独立审查无未关闭P1/P2。主代理和低风险独立哈希复核W5C41/W4C49均0差异；W4B14源项仅授权9项变化，其他5项不变。最终SHA/bytes清单与复算在本批目录，源码/测试/夹具保持冻结，等待统筹联合验收。
- 未修改backend/appfactory/image runtime/生产routes/页面/导航/全局样式/schema/client/migrations/helper/package/lock及旧证据；未读真实凭据或业务env、未外网/付费/生成、未commit/push/deploy、未读取或复制Hypit上游源码。无待用户拍板事项，不自动扩围或推进下一批。
