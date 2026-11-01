[正式实施：A04-v3本地范围经01核定，按下列补充接续]
# A02d-1：客户适配器、归属连接与平台回执

## 01正式接续裁定（2026-10-26）

A04-v3固定91文件manifest为1ac8a0197462ec8e1e709424921766c2f896a86d854b5f61bf53b0c11cb1a8cc；D16实际证据已由01接管汇总接受。仅本卡允许文件可改，旧固定副本不可变。

客户预算以显式本地授权材料初始化，保持14工具不加第15项。允许在customer_cost_report.py提供独立显式CLI初始化入口，必须用户已有授权证据文件及SHA、authorization_id、明确max_credits/max_images；写新authorization.json时新增schema=vrd-customer-budget-authorization@1、audience=customer、unit=platform_credits，并保留已验账本所需字段。不得覆盖已有授权或自动迁移旧预算。工具只消费已存在授权，max cap不能自动授权；测试仅synthetic材料。证据声明不被包装成身份认证。读取费用前核schema/audience/unit，旧研究或混合历史固定拒绝。

允许补齐已经转交且SHA匹配的test_customer_stdio.py到S/tests实际位置（scripts/tests），不覆盖其他版本。无需新增生产环境字段。客户入口支持original_script，可由内部客户策略显式启用本地已实现模式，但仍须每次真实preview的available和审核/预算门禁；不凭空增加capabilities字段，不把本地支持当服务端启用。旧已受理任务恢复不受新生成开关限制。

已有02窗口因账号用量限制停止，01可将本卡交原生子任务接续；同一时点S仅一位实施者。仍不触碰E/平台生产，不执行真实生成、安装或付费。最终证据、冻结闭包和D17独立复验不可省略。

2026-10-26有限预读授权：02完成A04报告与退出汇总后，可只读本卡和现有代码，仅新写`.codex-tmp/customer-integration/preflight.md`，列中性core边界、14工具实际函数映射、可信owner/回执接线、B08步骤及具体额外文件或环境字段需求。D16验收期间不修改S/E/平台/桥接白名单、不运行B08、不覆盖A04固定材料。正式实施仍待01另行派发；该预读不代表A02d已经实现。

实施依据A02规格§8，但以最终A02a/b/A03/A04与B02b-R/B03/B04真实合同为准。02唯一写S下列范围，先交客户源与离线闭环，包与E共同文件另卡。不得把研究版入口导入客户链，也不能只改输出文案掩盖内部费用记录。

允许新增scripts/lampstage_call_core.py、lampstage_customer_calls.py、lampstage_customer_mcp.py、lampstage-customer-stdio.mjs、customer_cost_report.py及相应tests/test_lampstage_customer_calls.py、test_customer_cost_report.py、test_customer_mcp.py、test_customer_owner_context.py；修改lampstage_calls.py、lampstage_transport.py、test_budget.py、analysis_store.py/analysis_reuse.py/expert_status.py中受信连接、参数注入和抽取共用状态机所需部分，内部lampstage_mcp.py仅兼容说明。文档expert-operations/handoff及lampstage-single-call客户适配说明。变动其他文件先报01。

## 中性内核和连接

1. lampstage_call_core不导入研究adapter/providers/cost_report；现NativeTransport从lampstage_calls导入ApiError必须移到中性层。共享状态机保留已验原ID恢复、durable intent、input/plan绑定、来源分派、预算锁及候选门禁；内部Calls继续兼容研究账本。客户adapter在读取预算/费用内容前严格audience/unit，未知或混合历史项目明确customer_budget_unit_mismatch，不回显旧单位。
2. 凭据仅来自既有原生表单向进程注入的LAMPSTAGE_API_KEY；不从聊天参数、个人.env、其他配置或文件系统搜索。只在内存使用，不进入记录/错误/日志。连接核验调用已认证GET /api/v1/account/usage的connection_context={contract_version:lampstage-connection@1,account_subject}；/capabilities只是匿名能力资料。旧服务无此字段则owner_context_unavailable，保留同项目能力但关闭跨会话私有库，不拼造主体。
3. 私有OwnerContext只能由成功认证的实际NativeTransport与当前连接代次内部登记。public工具不得接受trusted/owner_namespace/原始account_subject等自证字段。主体+origin一致可跨进程命中，Key轮换同主体不换库；401、断连、Key变化或账户切换使旧句柄失效，清内存引用。服务端资产与任务归属仍独立核验。测试FakeTransport/FakeOwner明确synthetic，不能用mock成功称真实账号已连接。
4. owner接线不得把analysis synthetic hit升级为真实观察；本地记录完整性、媒体元数据、方法/版本、权利及人工内容审核均沿各模块约束。metrics只记实际边界，宿主未提供调用回执时真实模型调用数unknown。

## 安全响应与费用

customer_receipt.py及test_customer_receipt.py已由01复核并转交02，详见COORD-customer-receipt-review.md；本卡可最小扩展/接入，不另造平行解析器。最终SHA分别495b25307895a1d19cc482c10a527b17f1ec0e8335715e91b68f927352ce3422、16ac8f3b8adb04cdd5413641606fcaa7b019aaae5ba062f325c7f37b8a1caba8，6原测试及18独立负例通过。内部单位platform_credits、客户展示Token。merge的unavailable保留snapshot仅是历史缓存，当前界面/报告仍须明确本次回执不可用，不能用缓存完成新结算；duplicate/stale不重写预算。完整响应身份/认证与持久写入仍由本卡承担。

严格消费最终video-call@2、execution白名单、真实output generated_clip/pending_local_review及nullable媒体；原调用身份不符不写本地状态。旧合同仅安全读取/下载，无新提交、不造receipt revision。所有响应仅保存客户字段投影，未知原始stage/error、账号、URL和兼容供应商占位不落盘。

receipt的身份、版本、unit和金额按B03验证；状态版本与费用版本独立单调。重复包括仅observed_at变化不重复结算；同revision不同事实为冲突，旧版不能覆盖。较新unknown保存待核对状态和历史已知事实，不将unknown当0或释放未明预留。已确认终态及完整平台账单才结算本次预留，后续退款更新同attempt的净额。超预算的真实平台费用照实记录并停止继续生成，不能改授权额度让它看似合规。0/no_charge只证明该平台账单，不授予管理员权限或自动生成授权；内部研究预留原地不动。

已有intent只按request_id GET查原调用，404/unknown/manual_review不重投、不换ID。reconcile必须调用者显式true且最新安全next_action允许，仅原call空body。401要求原生表单重新连接，402不自动充值。下载走原授权端点，跨域跳转不转发Authorization、不保存签名URL，实际字节SHA/解码通过后仍待内容审核。

## MCP与验收

lampstage-customer-stdio.mjs及test_customer_stdio.py已由01提前独立实现/复核，详见COORD-customer-stdio-review；即日起两文件交02后续接管，不以初版覆盖。最终SHA分别a4e9a891f276fe22d10d240bff227bf7d74914e8b2a02c36a32048ee4e65884c、1e2ba034754bc70d5eb6a4ee41dcb3771def4931efca84573d2294e7a99102ac。固定相邻lampstage_customer_mcp.py入口，LAMPSTAGE_PYTHON可选明确解释器（默认Windows python/其他python3）、-E -s -B、仅OS必要字段+API Key/base URL、无重启、EOF/断开有界退出；实际6方法+2独立见证通过。不得改成继承全环境/读个人配置，也不将桥接验收当真实十工具完成。若新增必需环境字段，先列目的和安全性质供01核定，再同时更新测试/文档，不悄悄扩白名单。

新客户MCP基础10项：vrd_check_connection、vrd_upload_media、vrd_prepare_platform_video、vrd_submit_platform_video、vrd_recover_video、vrd_download_video、vrd_call_record、vrd_budget_status、vrd_project_status、vrd_reserve_image_attempt。维护schema/required/additionalProperties，reconcile写操作不能标readOnly。本批不凭空新增宿主图像/模型工具，不退回旧整片执行器。

### 已核定的同片库实际入口（2026-10-26补充）

原“仅10项”是初始实现拆分，不能使已批准的跨会话复用只能由测试调用私有函数。本卡另增4项，共14项客户工具；02须以最终A02b/A03函数和参数实际冻结schema，不自行另建库。允许新增scripts/customer_analysis.py及tests/test_customer_analysis.py，现有analysis_store/reuse中的必要公共适配可按本节最小修改。

| 工具 | 实际行为与写入属性 |
| --- | --- |
| vrd_find_analysis | 已认证owner下按显式library_root与源片实际字节查找，readOnly=true；返回可用记录与失效原因，不能由调用参数指定owner主体。 |
| vrd_store_analysis | 接收宿主已经完成的观察/审阅文件及证据映射，逐项验证当前项目/源片/版本/媒体与证据后保存私有库，readOnly=false；不能把JSON结构合法当内容已观察。 |
| vrd_assess_analysis_reuse | 已认证查找后用档案自身previous_parameters与显式当前参数/提议计划计算影响、补查范围和保留候选资格，readOnly=true；不能直接授予生成/QA或写新项目。 |
| vrd_create_reuse_revision | 消费已审变更清单、当前参数、明确选定analysis_id及补查材料，实际调用A02b/A03初始化器生成新子项目，readOnly=false；父快照、unknown重复风险、独立预算与新审核规则全部保留。 |

所有文件路径显式传入并按既有安全路径规则读取，不搜索个人配置；schema严格列必需项/可选项并拒绝额外字段，不能接受trusted、owner_namespace、account_subject、自制OwnerContext或Python callback。纯状态读取不能暗藏建库/修订操作。每次私有库访问必须受当前认证连接/代次约束，重启进程后重新认证；library_root本身不构成归属证明。

宿主先实际观察视频、产出带当前媒体SHA及方法/版本/审核证据的文件；客户桥负责核验与存储，不具备观察模型就不得声称已做语义理解。读取既有观察文件仅记本次review/material_prepare等真实处理时间，不能把文件读取伪装为full_analysis/partial_analysis或虚构模型调用。若有宿主真实回执，可沿已有host_reported合同单列，缺回执则模型调用数unknown；首次/复用实测与合成回调计量严格区分。使用recheck_materials路径时也不伪造observer.partial调用计数。

真实stdio离线FakeServer验收须从工具层完成：进程1认证→保存实际合成媒体及已审合成观察；进程2同主体新Key→查找命中→影响分析→缺补查失败→带完整补查建立子修订→未审计划拒绝生成。另覆盖账户切换、401撤销、未知连接合同、篡改证据、源片变化及旧Owner失效；无额外create、无自动预算授权。synthetic观察始终标synthetic，工具可达性通过不冒称WorkBuddy宿主或真实账号已连接。

真实离线stdio进程tools/list和合成调用测试；新客户参考@2与原创@2均走实际本地项目、绑定、预览、持久意图、假平台受理/恢复、真实合成MP4下载/解码、QA/完整交付，FakeServer仅返回最终平台合同，不返回研究响应。测试账户切换/同主体不同Key/连接撤销/无认证字段，以及receipt正数/全退/免扣/unknown/缺字段/重复/乱序/同revision冲突/跨call/超预算/NaN/bool/负数/净额错误。所有失败无额外create或自动预算授权。

03另实施B08隔离平台夹具，待01接受后供最终跨语言联调：使用固定真实平台合同/路由服务/PG/回执、本地合成媒体与假上游，不能只有手写FakeServer的双方自证。当前NativeTransport锁定HTTPS正式origin并拒绝非公网输出，测试不得因此放宽生产base URL或TLS。后续测试可在不入包的bootstrap内用既有connection_factory/受控DNS seam定向到本次loopback，保留transport请求/响应处理；必须明确TLS/公网网络该次为测试替换，禁止真正连接生产。标准stdio桥和实际工具测试分别保留，不能把测试bootstrap打进客户包。

B08现已按COORD09限定接受：`.codex-tmp/customer-platform-harness` 内73固定源码/资源、18客户端、23支撑文件；final-file-hashes.json SHA `19b0391d1c84874a166091bb0093da83d563332816497ca3c67c0ae06e970d5e`。先核该manifest及逐项SHA再使用 `api.mjs::startFixture`，不再运行prepare/final-audit覆盖冻结材料。其真实multipart assets/video-assets路由可接收客户实际生成的图片/guide；用实际返回新ID/SHA贯通preview，不借预置ID冒充上传。测试bootstrap仅写本批customer-integration证据及API所建唯一runs目录，finally await stop并核listener/PG关闭。固定夹具未包含完整生产worker调度及TLS；其他异常响应仍可用明确FakeServer作防御性单测，不修改真实平台投影来制造预期结果。

客户包可达imports和tools/list/错误/日志/项目记录/费用输出检查内部供应商词与单位，不扫受限上游源码；必要许可通知由后续来源审查处理，不删除合法通知换取零命中。保留内部现有回归，运行客户新测试和必要相关全量，报告A02d-1-customer-integration.md，证据.codex-tmp/customer-integration。仅本地Fake接线，不宣称WorkBuddy原生或真实Key成功，不安装/付费/改生产。01冻结复验后才派候选包。
