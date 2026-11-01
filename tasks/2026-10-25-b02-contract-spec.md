[待验收]
# B02-contract｜正式视频执行、恢复、交付及费用权限合同

日期：2026-10-25。编写窗口：03 视频接口与后台开发。合同草案标识：B02-20261025-r2（补齐旧网页入口与下层门禁）。

**本文件定稿的是供统筹审定的接口与实施规格，不是已上线合同，也不授权实施。** 本轮唯一可写文件为本文件。业务、schema、迁移、配置、构建、安装、生产与付费均未执行。文中“新增”“必须”“返回”描述后续目标；标注“现有”的才是本轮读到的本地实现。

## 1. 依据、范围与裁定

依据：[第二轮派单](2026-10-25-round02-dispatch.md)、[B01](reports/coordination-20261025/B01-platform.md)、[A01](reports/coordination-20261025/A01-skill.md)、[C01](reports/coordination-20261025/C01-web-account.md)、[C01统筹意见](reports/coordination-20261025/C01-coordinator-review.md)、[PRD §0/§5](../docs/product/2026-10-21-lampstage-platform-prd.md)、[S4](2026-10-21-video-billing-spec.md)、[S6](2026-10-21-vendor-concealment-spec.md)、[DECISIONS顶部费用受众裁定](../DECISIONS.md)。已读根AGENTS全文，未发现本范围下另有AGENTS文件。

沿用用户确认的分工：专家负责理解、裁切计划、提示词、父子修订、质量审阅和剪辑；平台负责执行、身份与授权、状态、恢复、素材结果、账户扣退费及内部成本。平台不新增创意规划器，也不以生成完成代替质量验收。

本规格覆盖五个交付面：正式新任务无Hypit；机器可读恢复合同；单次素材及私有下载；客户Token与调用/退款关联；内部成本事实与专家预算分离。单次API先行；旧整片入口不以“兼容”为由继续承担正式新任务。

### 1.1 费用受众已经裁定，不再作为开放问题

| 视图/主体 | 允许看到 | 不允许看到/权限来源 |
|---|---|---|
| 客户网站、普通API Key、客户使用的专家/MCP | 自己的任务/调用、平台Token报价与扣退、平台流水、结果和恢复动作 | 供应商身份/模型/账号/任务号/域名/计费单位、实际或估算上游成本、原始回执；API Key不因属于内测用户而升级权限 |
| 运营内部成本视图 | 经管理权限校验的成本记录、内部关联、账单修订及核查状态 | 不返回密钥/凭据引用值、素材URL、原始响应；管理权限来自服务端管理员会话，不来自credits_unlimited或客户端参数 |
| 客户专家本地预算 | 平台Token预留与结算；宿主自身费用单独按其真实依据记录 | 不读取平台供应商实账；不能将平台Token换算成供应商费用，也不能继承历史内部测试预算 |
| 受控内部测试预算 | 经运营核账、明确绑定该测试授权的人工回执/内部材料 | 不是客户API的一种查询参数；不打包进客户专家，不给普通Key开放内部成本端点 |

CR09的分列指按权限分别记录。S6执行记录中“当时内部测试保留旧报价数字”的例外，不是向客户公开上游成本的新授权。B01 §5、A01 §7 A02d和C01费用段落中可能被理解为“认证后即可返回RH实扣”的建议，按本节收敛；原报告保留作历史，不原地改写。

**本规格采用内部核账出口，不新增普通Key可读的供应商费用接口。** 如未来需要机器化的内部测试预算服务，由统筹另批专用身份、授权范围、审计和分发方案；本规格不先预留能绕过S6的public开关。

即使管理员本人使用普通客户API、客户网页或客户专家，也只得到客户投影；内部详情仅从独立管理入口取得。不要依据同一用户同时具有管理身份就自动给普通响应追加成本。

## 2. 本地事实与目标的差距

| 本轮读到的本地事实 | 后续目标 |
|---|---|
| direct/route.ts缺默认配置时选择hypit-single-call-v1；显式direct不会失败回旧路 | 正式准入只接受显式且就绪的direct；缺配置拒绝新受理，不默选旧路 |
| video-worker.ts每次心跳仍并行调用旧runner的auth status；Dockerfile安装Hypit及vendor依赖 | 正式web/worker运行及正式构建不导入、启动、安装或打包Hypit |
| 单次请求已冻结身份、资产、顺序和输入摘要；有attention与reconcile | 增加安全机器动作；reconcile只检查/收集原已确认受理的任务，不恢复新提交权限 |
| callView返回output_url/sha/media；delivery-service只取顶层outputMedia | 单次交付明确是待审阅素材，两类下载入口统一身份校验及元数据来源 |
| 单次扣退有确定流水ID，related_job_id为空；客户流水没有调用关联 | 增加经所有权核验的类型化关联；保留旧图像任务外键，不错填VideoJob ID |
| supplier_cost固定null/unknown；客户端候选也固定unknown | 客户端不消费供应商账单；内部成本另建存储/查询规格并处理历史内部预算 |

以上均非当前生产核验。S2/S3仍保留默认关闭、未部署和未真实账号验收边界；本规格不把离线装配当成商业放行。

## 3. 正式新任务与旧记录的执行边界

### 3.1 准入和受理

1. 正式运行配置标识拟用 `VIDEO_EXECUTION_MODE=formal`；这是后续本地配置合同名，本轮不创建或修改环境文件。正式构建产物固定为formal用途，构建校验与web/worker启动校验均失败关闭：缺失、非法或legacy运行值一律失败，不能由环境覆盖成旧执行模式，也不能因缺配置落到legacy默认值。正式服务健康/ready不能在校验失败时仍宣称可执行。若需要保留历史执行构建，必须单独命名、隔离，不能作为正式部署默认目标。
2. formal下新视频只支持现有 `POST /api/v1/video-calls`。需要显式 `single_call=runninghub-direct`、direct启用/配置有效、私有存储/媒体可用、同配置且60秒内的direct就绪心跳、维护态允许、现行报价与额度允许。缺任一条件：安全503/409，不创建任务、不扣Token、不发供应商请求。
3. 受理事务内在写任务/扣费前复核会变化的受理条件，至少包括运行模式、路由、账户计费状态和额度；输入冻结完成后不能依靠早先预检决定当前准入。新后端标识只在创建时冻结；客户端不能提交backend/账号/供应商字段来选路。
4. 同一账号的同一request_id及完整输入继续复用原调用，返回200/reused；不同输入409/request_id_conflict。先识别已存在调用，再判断是否允许新受理；已有旧调用的相同POST重放只能返回记录，不能唤醒旧worker。新创建返回201。
5. direct禁用、未知后端、配置漂移或上游失败都不回Hypit。旧任务缺backendId仍按旧身份解释，不能把缺字段当成可迁移授权。新正式任务缺backendId是数据错误，停止执行。

### 3.2 旧入口与历史读取

formal下关闭下表全部旧制作/恢复写入口；返回409 `legacy_execution_disabled`，不得开始图片准备、切片生成、重提或自动合成。旧任务的非生成关闭/取消操作仍须满足原有租约、未知提交和名额核查条件，不因此直接退款或释放供应商名额。

| 入口族 | 必须关闭的写入口 | 本轮确认的实际写入点 |
|---|---|---|
| /api/v1 | POST /api/v1/video-jobs；POST /api/v1/video-jobs/{id}/prepare、/render、/review、/assemble、/reconcile | create/prepare进入job-quota；render/review/assemble/reconcile路由内直接videoJob.updateMany |
| 旧网页/api/videos | POST /api/videos/projects；POST /api/videos/projects/{id}/prepare、/generate、/reconcile | create/prepare同样进入job-quota；generate/reconcile直接videoJob.updateMany写queued及render/reconcile阶段 |
| MCP | create_video_job、prepare_video_job、render_video_job、review_video_segments、assemble_video_job、reconcile_video_job | lib/mcp-tools.ts分发到/v1实现，仍需经过相同门禁；不能仅删tools/list描述 |

旧网页GET `/api/videos/projects`、`/api/videos/projects/{id}`和`/media`按现有归属保留历史读取；`projects.ts`当前拒绝single_call，继续用单次专用入口，不为兼容放开此限制。旧`/api/videos/uploads`、`/uploads/{id}`、`/uploads/{id}/complete`是素材上传/封存，不创建VideoJob、不排生成队列，可保留自身鉴权和内容检查；它们的成功不能被当作准许旧制作。`/api/videos/capabilities`及公共能力投影必须明确旧制作不可执行，不能被残存旧worker心跳标成ready，也不能泄露旧上游报价。

**下层同时设门禁，不能换URL或绕过HTTP直接调用服务来漏写：**

- `lib/video/job-quota.ts`的createVideoDraft/prepareVideoDraft在入口和事务内的首次业务写入前，调用同一个服务端execution-policy。formal拒绝旧draft/prepare，且在expireUserDrafts/cancelEligible等连带写入之前拒绝；不能只由调用者传admissionError决定是否关闭。
- `/v1/.../render、review、assemble、reconcile`及`/videos/.../generate、reconcile`目前直接更新数据库，必须在各自写入/CAS边界检查同一策略；必要时将这些变更集中到拟新增`lib/video/legacy-mutations.ts`，由03唯一维护，HTTP层不能保留漏检的直接updateMany。
- `repository.ts`的claimJob/patchJob及`queue-scheduler.ts`的deferJob、执行器processVideoJob均需校验正式可执行身份；formal拒绝旧任务进入执行/再次排队，不能只在页面按钮或首次POST挡住。关闭/取消与历史只读走明确的非生成操作分类，不能用泛化“allowLegacy”参数绕过。
- execution-policy只从可信服务端正式构建/启动配置取值，不接受请求体、查询参数、cookie、beta资格、管理员角色或credits_unlimited来重开旧生成。旧worker必须在启动时被正式构建拒绝，不能靠当前队列没有旧任务来证明安全。

MCP旧 create/prepare/render/review/assemble/reconcile 视频工具同样受服务端门禁约束；隐藏工具描述不是鉴权。正式专家默认仅走本地制作与单次API；已有远端角色/图片/上传能力保留。若已分发旧客户端调用旧制作工具，明确返回停用错误，不无声改走新工厂、不伪造成功。

历史任务列表、GET详情、已存素材/输出下载及已有反馈记录读取继续按原属主保留。单次旧调用的GET和已存输出下载也保留。历史读取的客户投影必须过滤旧pricing/estimate中的上游币数；普通响应不得因为“兼容旧字段”继续泄露成本。拟保留相关旧字段键但值为null，并标记 `pricing_basis:"unavailable"`；旧review_token不再作为正式执行许可返回。此项对旧制作客户端的能力收缩是明确的停用兼容策略，不承诺旧制作流程仍可运行。

旧未完成任务只登记待核查，不自动恢复。需要旧后端执行、人工补绑、收费恢复或释放不明名额时，另由统筹定范围；不为保留历史输出而随正式worker启动旧运行时。

### 3.3 worker、领取队列与构建

- 正式worker只构造direct运行时、检查direct/媒体/数据库/存储，启动、心跳、任务领取及异常路径均不能加载hypit-runner或执行CLI。沿用现有worker入口改为formal分流，旧实现放隔离模块；正式入口静态依赖和动态依赖都须证明不加载旧模块。
- 领取条件必须限制到显式direct单次任务；租约过期扫描同样限定本worker归属。不能先领取旧任务再改attention，也不能从无模式字段推断可付费任务。执行时再次检查路由与绑定，防队列数据异常穿透。
- 恢复使用原账号/应用/映射/请求摘要/attempt；原账号不可用不能自动换账号重新提交。已写提交意图但结果不明时隔离名额；无可靠终态不退款、不释放未知内部预算。
- 正式镜像去掉全局Hypit安装和vendor npm ci；COPY清单/.dockerignore应避免把vendor包、旧runtime和旧执行worker打入最终层。不能只是最终层删目录而早期层仍包含依赖。web读取历史记录也不得通过import链拉入旧运行模块。
- 仓库历史源码/冻结包保留，不删整个vendor目录作为迁移。旧执行产物如保留，只能在独立历史构建范围，不随正式服务启动，也不得自动降级切换过去。
- 未来离线镜像检查需验证包清单、模块图及启动/心跳的进程调用记录，不能仅扫描字符串就声称去依赖。真实部署证据另立阶段。

## 4. 客户单次调用合同

### 4.1 端点、鉴权及副作用

以下端点均已存在，B02扩展其响应而不新造生成入口；普通API继续使用现有requireApiUser。所有call/资产/流水关联须服务端按user_id授权，404不泄露其他账号对象存在与否。

| 方法与路径 | 语义 | 写入与费用边界 |
|---|---|---|
| POST /api/v1/video-assets | multipart file上传动作视频 | 写资产/存储；不生成，不等于内容已完整验证 |
| POST /api/v1/assets | multipart file上传参考图片 | 写资产/内容去重；不生成 |
| POST /api/v1/video-calls/preview | 校验素材、返回平台报价和可受理状态 | 不受理任务/扣Token/发生成；可能临时下载及解码，不能称零I/O；不读取供应商账单 |
| POST /api/v1/video-calls | 按request_id受理一次调用 | 可扣现有Token并授权这一次生成；重复同输入不重扣 |
| GET /api/v1/video-calls?request_id=... | 找回原受理记录 | 不唤醒worker、不改任务状态、不发上游生成 |
| GET /api/v1/video-calls/{id} | 查询持久状态 | 同上；读取鉴权可能计入Key调用次数，不能称完全无计量写入 |
| POST /api/v1/video-calls/{id}/reconcile | 恢复原已确认受理任务的检查/收集 | 修改队列/revision；不新增attempt、不扣Token、不发生成。不是query |
| GET /api/v1/video-calls/{id}/output | 下载已验证输出 | 按属主返回我方私有媒体；不生成新文件来替代丢失结果 |

`GET /api/v1/jobs/{id}`遇single_call继续委托同一个call投影，避免两套费用/恢复信息。`GET /api/v1/account/usage`仍用于受保护用量读取，不新增内部费用。普通`/api/mcp`与网站接入不接受`audience=internal`之类客户端提权参数。

### 4.2 输入及预检

提交JSON保持当前严格白名单，示例均为合成数据：

```json
{
  "request_id": "project-demo-r2-seg01-attempt01",
  "motion_asset_id": "motion_demo",
  "reference_assets": [
    { "asset_id": "image_person", "role": "character", "label": "目标人物" },
    { "asset_id": "image_product", "role": "product", "label": "目标产品" }
  ],
  "prompt": "按已审阅方案执行当前片段。",
  "duration": 6,
  "max_credits": 100
}
```

- preview去掉request_id/max_credits，其他字段相同。max_credits为现有平台积分上限，示例100不是实际报价或新定价。quote.unit继续用机器单位platform_credits，客户显示Token。
- duration只接受4/5/6/8；参考图1–6张且顺序有意义，当前role/label是可选≤80字符标注，不把它们升级为供应商节点选择或由平台执行的创意指令。prompt保留现有≤12000 UTF-16字符及控制字符限制；request_id遵守当前1–128字符规则。
- 动作视频上传支持MP4/WebM/QuickTime，≤150MiB；完整预检要求4–30秒、9:16比例容差0.025、宽≥144/高≤8192、可解码画面及音轨。音轨存在/解码通过不等于保留原声或最终听感合格；不能承诺可输入静音片。
- 参考图使用当前JPEG/PNG/WebP解码与≤5MiB限制，不接受任意远程URL或其他用户资产。源与参考的SHA来自实际读入字节，受理冻结内容。上传ready仅表示已存储，preview后仍须在受理冻结时验证，防内容变化。
- preview扩展motion_asset的媒体元数据、各参考的size_bytes/mime及尺寸（能从实际检测取得时）；缺值为null，不能填0。调用响应回显冻结的asset_id/SHA/顺序即可，不回显内部存储key或供应商上传地址。
- 原片→窗口→已审prompt→本次motion及参考的计划绑定仍由A02完成；B02不引入第二套计划审阅。不改变现有输入摘要算法；客户端本地request_sha256与服务端input_digest是各自身份，未经明确定义不能直接比较为相同哈希。

### 4.3 响应增量与状态动作

对现有/v1单次响应采用**加字段**策略，`contract_version:"video-call@2"`仅在实现本合同后出现；不能现在写入capabilities宣称已支持。旧id/request_id/status/quote/billing/provider_receipt/output_url/output_sha256/output_media保留。新增字段如下：

| 字段 | 类型及含义 |
|---|---|
| contract_version | 固定video-call@2；客户端不认识时保守读取旧合同 |
| revision | 非负安全整数，源自持久任务revision；同一调用比较，不能跨调用比较 |
| execution.code | queued / processing / awaiting_result / recoverable / manual_review / completed / failed / unknown |
| execution.reason_code | null或下表安全枚举；不包含供应商原始错误、任务号或配置内容 |
| execution.next_action | poll / reconcile / download / manual_review / none；不是新提交授权 |
| execution.poll_after_seconds | 正整数或null；只作轮询建议，不承诺完成时间 |
| output | null或§5对象；与旧output_*字段来自同一已校验记录 |
| billing_receipt | §6的平台Token回执，绝不包含供应商成本字段 |

恢复动作必须由结构化持久事实推导，不匹配自由文本error/stage。需要新增安全处理原因的JSON字段时由B接口批次明列并更新类型；不批量改历史数据。历史原因不足：manual_review，不猜能恢复。

| 持久事实 | code / reason_code / next_action |
|---|---|
| 等待首次领取或排队且没有异常 | queued / null / poll |
| 正在准备或已确认受理等待结果 | processing或awaiting_result / null / poll |
| 已确认受理、原身份完整、无活动租约，原查询/收集可继续 | recoverable / interrupted 或 result_collection_pending / reconcile |
| 提交意图存在但受理不明（即使响应携带一个taskId） | manual_review / submission_unconfirmed / manual_review |
| 配置、绑定、结果完整性不符，或旧执行被禁用 | manual_review / execution_unavailable、identity_conflict、output_unavailable或legacy_execution_disabled / manual_review |
| 完成且输出通过统一身份校验 | completed / null / download |
| 确认终态失败且平台结算已落库 | failed / generation_failed / none |
| 未识别状态或只有旧文本证据 | unknown / state_unrecognized / manual_review |

公开status继续保留现有值，不将内部所有status重命名。completed但无可交付输出不得给download；也不得用failed/no output自动推断供应商0成本。相同call响应可按revision防旧状态覆盖；平台回执还需独立结算修订号，见§6。

### 4.4 查询、超时与reconcile

- POST响应丢失：保存原输入与request_id，先GET按request_id查询；短暂404不证明上游没生成。允许在受理服务幂等保证下重放**完全相同**的POST来找回同一次受理，不换ID、不改预算/提示词，不额外生成。新任务门禁关闭时仍可读取原记录。
- GET只读任务事实，不调用reconcile或切换状态。503/超时等运输失败不代表任务失败或可退款；客户端按原身份退避查询。
- reconcile需在事务锁内重新确认属主、single_call、route、状态、无有效租约、持久绑定及允许恢复原因。仅“存在taskId”不够：submission_unknown须先人工核清受理和身份，不能由客户端自行解除隔离。
- 存在有效direct受理绑定时，仅排队原任务的status/results/collect；终态completed/failed返回200原视图不改；在途/重复排队返回409 call_busy且不产生第二条恢复作业；无安全恢复证据返回409 manual_review_required，不把任务先排队再兜回attention。
- 继续保留当前空请求体兼容，reconcile不接受prompt、资产、账号、预算或新的attempt参数。恢复中租约丢失须取消I/O，保存可核查状态；原提交授权不能用于新attempt。
- 新任务/修订是新的用户制作决定，需A重新核验计划与预算，不是HTTP层自动重试策略。

HTTP错误保留现有error字符串和HTTP状态，新增 `next_action` 作为运输错误的安全建议：400输入错误、409冲突/上限→none；409 call_busy→poll；409 manual_review_required/legacy_execution_disabled→manual_review；503不可用→poll或none（受理结果不明先query）；401→none并要求原生重新认证；402 insufficient_credits保留reason说明Key额度或账户余额，不能自动充值。响应不带堆栈、原始上游文本或具体账号。缺新增字段的旧客户端仍按旧error处理。

## 5. 输出、媒体元数据与网站投影

新增单次output对象的完整示例：

```json
{
  "kind": "generated_clip",
  "review_state": "pending_local_review",
  "url": "/api/v1/video-calls/vc_demo/output",
  "download_url": "/api/v1/video-calls/vc_demo/output",
  "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "size_bytes": 1234567,
  "mime": "video/mp4",
  "media": { "duration": 6.02, "width": 432, "height": 768, "fps": null, "frame_count": null, "has_audio": null }
}
```

数值是合成样例，不是模型能力承诺。duration/width/height来自产物检测，size/mime/SHA来自实际存储记录；未保存的fps/frame_count/has_audio为null，不能由输入音轨或请求时长推断。后续若持久化音轨事实，collector与store必须保存实际检测值；缺历史元数据不后台触发重新生成或伪造补齐。

单次结果是生成素材，review_state始终表示平台尚不持有A端完整质量审阅。它不叫完整成片，不设置qualified_delivery。即使用户点击“下载”或任务completed，也不开放旧整片的满意反馈/保存模板门禁。

`GET /api/account/video-jobs/{id}/delivery`与`GET /api/v1/video-jobs/{id}/delivery`复用交付服务，新增顶层`kind:"single_call"|"assembled_video"`及output.kind；单次media从singleCall.output映射，旧整片保持outputMedia。既有VideoDelivery.media的fps/frameCount字段保留兼容；新规范字段frame_count映射同一事实，不允许两值冲突。历史旧输出元数据不足则null。

**所有单次下载出口统一使用singleCallDeliveryKey等价的身份验证**：当前专用/v1/video-calls/{id}/output已执行该检查；账户media路由与delivery-service直接使用顶层outputKey的路径需对齐，不能绕过direct绑定/状态/哈希校验。以真实job_id、user_id、输入摘要、attempt、输出路径、哈希、尺寸和时长绑定为依据，失败不返回文件。

优先返回我方稳定授权下载入口；账户会话用账户media入口，Key客户用/v1单次入口。不得向Key客户端提供只能cookie访问的fallback。可302到我方受控私有存储的短效链接，但不是供应商地址；下游请求不转发Lampstage Authorization，签名URL不入日志/项目清单。链接过期重新请求原平台入口，下载失败不重新生成；客户端完整下载后比对SHA。保持private/no-store与no-referrer，Range能力按实际存储实现验证，不提前承诺。

## 6. 客户Token回执与账户流水关联

### 6.1 调用内平台回执

现有quote/billing字段及扣退算法保留，新增billing_receipt独立给A/C消费：

```json
{
  "id": "pbr_demo",
  "revision": 2,
  "unit": "platform_credits",
  "billing_mode": "standard",
  "state": "refunded",
  "charged": 10,
  "refunded": 10,
  "net": 0,
  "debit_id": "ledger_debit_demo",
  "refund_id": "ledger_refund_demo",
  "observed_at": "2026-10-25T10:00:00.000Z"
}
```

- id是不透明平台回执ID，按账号/调用稳定；外层id/request_id绑定调用。revision为每次**平台扣退事实变化**递增的结算版本，不用GET次数、观测时间或worker心跳生成。observed_at是本次服务器读取时间，不是版本排序依据。
- state固定枚举charged/refunded/no_charge/unknown。受理扣费但尚未退款为charged，不称“最终不会退款”；当前单次全额退费用refunded。部分退款未来另立合同，不改变现行实现。no_charge仅依据服务器内测计费策略或已确认免扣事实。
- charged/refunded/net是非负整数或全部null；known时net=charged-refunded且refunded≤charged。unknown时金额null，不伪填0。standard零净额可由实际退款得出；internal_test/no_charge为0/0/0且流水ID为空，不能制造一笔0额账本。
- 原billing.charged_credits/refunded_credits/debit_id/refund_id与新字段必须同快照一致；发现历史不一致则新回执unknown，保留证据待核查，不从note猜金额，不重新扣/退。
- 现有supplier_cost:null和supplier_cost_status:unknown仅作为/v1兼容占位保留，永不投射内部账单状态/金额/单位。客户新代码忽略这两个字段；不得因内部actual变化而刷新它们。provider_receipt仍仅submitted_at。

### 6.2 账户账本的类型化关联

`GET /api/account/billing`保持现有会话鉴权、Token单位、订单与充值开关。transactions每项增量如下（只展示新增字段）：

```json
{
  "association": {
    "state": "resolved",
    "kind": "video_call",
    "job_id": "vc_demo",
    "call_id": "vc_demo",
    "request_id": "project-demo-r2-seg01-attempt01"
  },
  "refund_of_transaction_id": "ledger_debit_demo"
}
```

association.state为resolved/none/unknown；kind为video_call/video_job/image_job/recharge/null。resolved时只提供该类型存在且同属主的标识：video_call的job_id与call_id当前相同（同一VideoJob），普通video_job无call_id/request_id，image_job引用GenerationJob。grant/manual_adjustment无已知业务关联时为none；孤立、冲突或不能验证的历史记录为unknown，各ID为null。recharge_order_no仍按现有字段提供。

refund_of_transaction_id仅在确有同属主、匹配关联的原扣款时提供；扣款项为null。历史通用退款可能没有唯一原扣款，保留null，不能任选一笔。流水type/amount仍按现有有符号值，不与billing_receipt的非负累计数混用。

关联解析规则：

1. 先按当前用户筛账本，再取同用户任务，绝不先全局解析后过滤。单次以singleCall.billing.debit_id/refund_id指向账本、确定性流水ID、类型与金额一致交叉验证；不能仅解析note或猜ID。退款同时核对原扣款和原api_key_id，保持S1额度返还归属。
2. related_job_id现为GenerationJob关联，不能把VideoJob ID直接填入。已有图像关联与充值关联继续有效；旧未收费视频不制造历史账本，不能为了页面有一行而补0流水。
3. 页面列表限最近20条不代表任务无历史费用。单次查询回执是该调用的明确入口，不能用“没出现在最近20条”推断未扣费。新关联查询要有界，不全表JSON扫描；可靠索引需要§8后续schema规格，未具备则unknown而非错误resolved。
4. 出站只带安全ID和类型，不返回原note、API Key内容/引用、供应商身份或成本。客户指定别人的call/request过滤不得返回关联详情。

第一步可在无迁移条件下输出state=unknown和已有可证实关联；完整可索引的单次关联需独立“账本关联存储”SPEC。该阶段不得宣称C01-4完全修复。本规格不改价格、分段收费、支付或充值开关。

## 7. 内部成本合同、核账与A兼容

### 7.1 内部查询草案（后续B03，当前不存在）

拟新增 `GET /api/admin/provider-costs?call_id=vc_demo` 和 `GET /api/admin/provider-costs/{cost_record_id}`。只接受现有服务端管理员会话校验；普通Bearer Key、无会话、普通会话及credits_unlimited用户均不能进入。管理员跨用户核查属于受审计运营能力，过滤参数不是授权依据。响应private/no-store；不得挂到公开capabilities、普通MCP或客户包。

最小内部记录示例（合成数据，仅内部文档）：

```json
{
  "contract_version": "internal-cost@1",
  "cost_record_id": "pcr_demo",
  "revision": 3,
  "association": { "user_id": "user_demo", "call_id": "vc_demo", "request_id": "project-demo-r2-seg01-attempt01", "attempt_id": "attempt_demo" },
  "outcome": "failed",
  "cost_status": "actual",
  "actual": { "charged": "600", "refunded": "0", "net": "600", "unit": "RH" },
  "estimate": null,
  "evidence": { "reference": "evidence_demo", "source": "manual", "observed_at": "2026-10-25T10:00:00.000Z" }
}
```

内部管理员需要对账的provider/provider_account/provider_task_id可以在**管理专用详情**白名单提供；上述最小示例省略它们，不能反向宣称内部记录无需这些字段。真正原始响应、密钥、签名地址、提示词/素材URL不存入成本表或接口。成本数值用受限十进制字符串传输避免浮点误差，拒绝NaN/Infinity/负数/单位缺失；原来源数值和单位经结构化校验后保存，不存任意文本。

### 7.2 事实、身份、修订与写入

- cost_status为unknown/estimated/actual；unknown的actual=null；estimated只含来源明确的estimate，不能替代actual；actual零必须有账单证据。failed任务可有actual正数，完成不意味着免费。
- 每次潜在付费尝试在发送前创建稳定成本身份：按用户/执行任务/attempt/调用种类/费用项序号确定，taskId后到仅补关联，不更换主键。S4原“taskId或attempt生成ID”的描述需在B03修正，避免后补taskId产生第二笔。
- 同一实际供应商任务在provider+账号作用域内只能绑定一个对应费用项；CSV只按taskId匹配不足，需供应商/账号作用域。任务号冲突、多条匹配、缺归属都进入人工核查，不自动并入另一客户。
- 初始成本占位与提交意图/permit在同一事务成功后才允许付费发送；初始落库失败禁止发送。后续账单或终态更新失败可保留原占位并记录安全告警/重查，不把缺记录写成0。此规则明确S4“降级写入失败”和“初始事务同成功”的区别。
- 同一费用项使用稳定cost_record_id和严格递增revision；新事实以乐观锁校验expected_revision并追加审计，重复导入同源证据幂等。相同版本不同金额冲突拒绝，旧版本不得覆盖新值。观测时间不是排序键。
- actual由扣款、退款及净额组成，net=charged-refunded；更正/迟到账单保留旧事实与修订原因，投影仅最新有效版本，不把每个快照相加。只有净额的账单在核账说明中明确来源语义，不能同时重复计净额与分项。单位不同不汇总、不换算。
- 提交受理/任务终态、平台Token退款、供应商退款、内部预算释放是不同事实；人工改成本不能触发客户余额变更或新生成。没有可靠结果/账单继续unknown。
- 人工录入/CSV导入的POST/PATCH端点、CSRF/Origin、审计、冲突处理及实际CSV列名，全部在B03完整规格中明确；当前不提供可执行写入接口，不凭猜测实现CSV解析器。

### 7.3 A端兼容与历史内部预留

正式客户专家只消费§6平台回执，以call/request、本地授权ID/attempt/请求哈希绑定平台Token预算；同回执同revision只结算一次，新revision更新累计净值，不将查询次数累计。旧响应无billing_receipt时，可沿旧平台扣退白名单核对，但不得制造新receipt revision或供应商actual；无法确定就保留待核对。

平台quote/max_credits不能当RH预算；no_charge只能结算平台Token为0。宿主费用有自己的来源和单位，若未知仍未知，不能由平台回执猜。客户分发的文案、脚本、日志和费用报表也须遵守S6，不能只是把RH字段从API隐藏而仍在客户端显示。

历史私有测试的RH预留保持隔离：不迁移成客户Token预留，不因新包安装、任务完成、费用字段缺失或普通API返回0释放。运营通过内部成本核账取得可追溯证据，向统筹交一份受控人工核销记录，绑定测试授权、预算根、attempt、request/call、请求哈希、cost_record_id、revision、金额单位和证据摘要；核验后由内部预算负责流程处理，不能自动写客户账本。

若未来把人工回执交给内部工具解析，需另批专用入口与可信来源验证，不能允许客户随意提供JSON就解冻预算，也不要求客户提供供应商密钥。机器化内部查询尚未获批时，A02d的RH自动核销保持停用，平台Token消费可独立推进。

## 8. 分步实施与唯一写入者（供后续派单，不是本轮写入清单）

所有路径相对仓库根。同一文件只交一个窗口；B负责后台合同，A/C消费，D只读检查。本轮唯一写入仍为本文件。

| 批次 | 后续精确文件候选 | 唯一写入与出口 |
|---|---|---|
| B02a正式准入/worker | apps/web/lib/video/direct/route.ts、production-config.ts；apps/web/lib/video/processor.ts、repository.ts、queue-scheduler.ts；apps/web/scripts/video-worker.ts；拟新增apps/web/lib/video/execution-policy.ts、apps/web/scripts/video-worker-direct.ts、apps/web/scripts/video-worker-legacy.ts | 03；正式构建/启动不允许legacy模式，正式模块只调用direct处理器，历史模块隔离且不进入正式镜像；正式队列只允许direct，历史只读不改身份 |
| B02a旧入口门禁 | apps/web/app/api/v1/video-jobs/route.ts及[id]下prepare/render/review/assemble/reconcile/route.ts；apps/web/app/api/videos/projects/route.ts及[id]下prepare/generate/reconcile/route.ts；apps/web/lib/video/job-quota.ts；拟新增apps/web/lib/video/legacy-mutations.ts；apps/web/lib/mcp-tools.ts | 03；MCP总入口为共享文件，统筹必须单独排他分配后才改；旧网页与/v1共用底层策略，直接数据库写入也须覆盖 |
| B02a能力/历史视图 | apps/web/lib/video/http.ts、projects.ts；apps/web/app/api/videos/capabilities/route.ts、apps/web/app/api/v1/capabilities/route.ts；apps/web/app/api/videos/projects/[id]/route.ts及media/route.ts仅在历史读取兼容确需调整时列入实施范围 | 03；读取不触发旧执行，旧ready与报价不外泄；uploads系列保留素材职责，不顺手改其业务 |
| B02a正式构建 | infra/tencent/Dockerfile、根.dockerignore、apps/web/package.json与package-lock.json（确有依赖/入口调整时） | 03，须另批本地构建SPEC；不改生产compose/env、不部署；依赖锁不得多窗并改 |
| B02b状态/恢复 | apps/web/lib/video-calls/contract.ts、service.ts、http.ts；apps/web/lib/video/direct/processor.ts、store.ts、contracts.ts；apps/web/app/api/v1/video-calls/[id]/reconcile/route.ts | 03；统一机器动作，未知受理不自动恢复；JSON安全状态字段不冒充已有schema能力 |
| B02b客户投影/输出 | apps/web/lib/video/delivery-service.ts、template-contracts.ts、direct/delivery.ts、types.ts、repository.ts；apps/web/app/api/v1/jobs/[id]/route.ts、video-calls/[id]/output/route.ts；apps/web/app/api/account/video-jobs/[id]/media/route.ts；apps/web/lib/public-vocabulary.ts | 03；单次/整片明确，媒体和下载身份一致，旧成本字段不外泄；共享types先由统筹锁定给03 |
| B02c平台费用/关联 | apps/web/lib/video-calls/service.ts、contract.ts；apps/web/lib/billing/contract.ts、orders.ts；新增apps/web/lib/billing/associations.ts（拟）；apps/web/lib/credits.ts仅在独立账本关联SPEC获批后改 | 03拟负责后台，统筹确认公共账本排他归属；当前不加扣费点、不改退款算法；无可靠索引不能宣称关联完成 |
| B03内部实账/持久关联 | 拟新增apps/web/lib/provider-costs/{contract,store,projection}.ts、apps/web/app/api/admin/provider-costs/route.ts与[id]/route.ts；现有direct/store等写入钩子；apps/web/prisma/schema.prisma与新迁移目录 | 必须另立SPEC明确迁移名、回填/回滚、权限、事务/索引及唯一执行人；本文件不授权schema或迁移，不能按此直接开工 |
| A合同消费 | workbuddy-expert/lampstage-creative-expert及A02指定本地权威源 | 02；只消费客户合同，内部RH核销与客户包分离；不覆盖冻结包 |
| C结果/费用界面 | apps/web/components/account/VideoJobManager.tsx、VideoDeliveryPanel.tsx、AccountBilling.tsx | 04后续C03；等合同和后台实现复核后接入，不加入当前C02页面范围 |
| D复核 | 现有报告及后续指定验收记录 | 05；不修改被审业务文件 |

数据库规格需分别解决：平台流水与VideoJob/call类型化外键或关联表、结算版本；供应商成本稳定身份/归属、证据修订、唯一索引。不能把两个受众的表合成一张公共流水，也不能借S4做客户新增定价。新字段默认unknown/null、历史回填有可验证依据才resolved；不批量篡改旧账本note或任务身份。

## 9. 可执行负例与验收出口

以下是后续模拟/离线验收设计，本轮没有执行。测试必须注入假上游和隔离存储；不得加载真实.env、启动能产生费用的worker或联网生成。

| 编号 | 输入/操作 | 必须观察到的行为 |
|---|---|---|
| B-N01 | 正式构建/启动缺模式、模式非法或设legacy；formal缺默认后端、direct关闭/无心跳/配置ID不匹配 | 前者构建/启动失败关闭，web/worker均不能默认legacy就绪；后者不创建新job/账本、不发请求；无legacy fallback |
| B-N02 | direct提交报错或配置运行中变化 | 不调用旧runner；未知受理保持attention及隔离，不换账号/attempt |
| B-N03 | 正式worker启动/心跳；队列混入旧、无backend、非法后端任务 | 不加载/启动Hypit；只领取合法direct；旧记录未被扫描批量改写 |
| B-N04 | 正式镜像包/层/模块图检查与离线启动 | 无Hypit安装/复制/执行依赖；历史读取仍正常 |
| B-N05 | 分别调用/v1/video-jobs创建/prepare/render/review/assemble/reconcile；/videos/projects创建/prepare/generate/reconcile；对应MCP；直接调用createVideoDraft/prepareVideoDraft、旧写入服务/执行器；伪造模式参数、beta/管理员/内测身份 | 所有入口均拒绝旧执行，零新draft、queued/revision/consent变更、连带草稿过期写入和付费请求；不能换URL绕过。GET历史和同属主已存输出仍可读；旧capabilities不可因旧心跳返回可执行。素材上传可用但不能重开生成 |
| B-N06 | 相同request_id并发同输入、改prompt/预算/参考顺序 | 前者同调用同一扣费，后者409；超时查原ID不新建attempt |
| B-N07 | 已写intent无taskId，或unknown附taskId，连续reconcile | manual_review_required；零提交/重排/退款，不能凭taskId解除隔离 |
| B-N08 | 已确认绑定attention无租约；reconcile双请求/抢租约 | 最多一次有效排队；仅原status/results/collect，无新生成；竞争可409 |
| B-N09 | 原片/图片被替换、跨用户资产、静音片、参考顺序错 | 受理前拒绝；不从role标签猜供方参数；实际SHA绑定保留 |
| B-N10 | completed无输出、顶层key与singleCall.output不一致；账户和Key下载 | 所有出口同样拒绝不匹配；不可从账户media绕过校验 |
| B-N11 | 有输出但无音轨元数据；单次completed | has_audio=null、待本地审阅，不冒充完整成片或开放满意反馈 |
| B-N12 | 越权GET/输出/账本过滤、普通Key/内测用户访问admin成本 | 不返回他人对象或内部成本；credits_unlimited不提权 |
| B-N13 | 账户关联孤立、同名跨用户、note伪造、旧退款无唯一扣款 | unknown/null；不猜关联、不漏其他用户ID、不新建0流水 |
| B-N14 | 平台回执重复/旧revision晚到、内部测试0扣、缺字段 | 不重复核销、不回退已知事实；平台0不触发供应商结算 |
| B-N15 | 内部unknown/estimated/actual0/failed实扣/退款修订 | 状态各自正确；只最新有效事实入汇总；unknown不当0 |
| B-N16 | 初始成本占位事务失败；后续费用更新失败 | 前者零发送；后者保留原占位与核查状态，不丢未结事实 |
| B-N17 | taskId后补、不同账号同taskId、相同证据重复导入/旧版覆盖 | 稳定记录ID、不串账、不重复累计、冲突拒绝 |
| B-N18 | public错误/历史记录/MCP/客户包含供方成本/单位/原始回执 | 全视图白名单阻断；供应商词扫描只是辅助手段，数值泄露也要断言 |
| B-N19 | 客户专家读到内部账单样例或历史RH预算；缺可信核账 | 不走客户核销、不放额度、不复制内部材料到发行包 |

可复用现有测试文件：`apps/web/scripts/tests/video-call-contract.test.ts`、`video-call-engine.test.ts`、`video-call-motion.test.ts`、`video-call-ledger.test.ts`、`video-call-postgres.test.ts`、`video-direct-production.test.ts`、`video-direct-pool-postgres.test.ts`、`video-direct-storage.test.ts`、`video-direct-media.test.ts`、`video-lifecycle-http.test.ts`、`video-lifecycle-mcp.test.ts`、`account-api-key-credits.test.ts`、`vendor-concealment.test.ts`。新增场景测试拟为`video-formal-execution.test.ts`、`video-call-public-v2.test.ts`、`billing-associations.test.ts`、`provider-cost-revisions.test.ts`，由对应实施SPEC确认，不在本轮创建。

实现后按仓库要求执行typecheck、相关回归、视频链路全套；涉及事务/并发/索引的必须有隔离PostgreSQL验证，不用内存mock替代原子性结论。既有测试失败要报告根因，不能削弱断言；读取计数不是精确成功业务数或账单。

验收分四级记录：①候选离线合同与无Hypit构建证据；②获准后现场只读核对版本/认证/schema/路由/历史调用；③隔离环境非付费写入及恢复/关联验收；④另有素材、次数和预算授权后的真实试片/费用/播放听音/下载。前三者不等于第四者通过；当前四类都未由本规格执行。

## 10. 统筹审定项与执行记录

受众隔离已按DECISIONS裁定，不再请求开放上游成本。待统筹审定的是本草案字段命名/兼容策略、B02a/b/c实际文件锁定、B03和账本关联schema的独立实施顺序；这些不阻碍本轮规格交付，也不要求用户重复授权本轮只读/写文档工作。

本轮实际完成：读取适用AGENTS、PRD、S4/S6、DECISIONS、A01/B01/C01/C统筹意见，直接核对第一方路由、worker、构建、call输入/输出/恢复、delivery、账户账本及管理鉴权入口；编写本规格。重点纠正了费用受众、单次下载多出口一致性、恢复不等于重新提交、成本ID后补taskId稳定性和旧账本关联外键边界。

唯一新增文件：`tasks/2026-10-25-b02-contract-spec.md`。验证为文档复读、现有路径/新增路径区分及JSON示例语法检查；没有执行功能测试、类型检查、worker、构建、被审候选或API请求。未修改业务/schema/配置/冻结包/其他报告，未连接生产、安装、部署、付款、生成或发跨聊天消息。为复刻目的触碰Hypit上游/vendor源码：否；未读取或输出凭据。

文档机械检查实际结果：本地Markdown链接缺失0；5个JSON示例解析通过；13个引用的既有测试路径全部存在；替换字符0。上述只证明文档可读与示例语法，不证明任何待实现功能通过。

r2复核补充：按统筹指出的遗漏，枚举并直接读取`/api/videos/projects`、其prepare/generate/reconcile路由，以及job-quota、projects、queue-scheduler和旧capabilities链路；确认旧网页与/v1既有共用服务，也存在路由内直接更新队列的写入点。已补§3.1–3.2、文件归属和B-N01/B-N05，要求正式构建/启动缺模式或legacy模式失败关闭；本轮仍仅改本规格，未实施门禁。

提交状态：[待验收]。由01读取并审定后再派发限定源修改；本窗口不自行执行本规格中的后续批次。
