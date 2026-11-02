## 2026-10-27 UI 刷新已上线：连接页与账户页发布完成

UI 刷新已按白名单冻结、构建、候选探针、切换并完成发布后只读验收。线上 project 为 `lampstage-ui-refresh-20261027`，新 web/worker 使用镜像 `sha256:3df094830d0281b8feb58a8ef5189b7fd1cf08a12bda94a249a8cf9d9b8a8444`，健康、页面、匿名 401/no-store、favicon 与 worker 稳定性通过；旧 project 保留用于回退。真实登录后的写操作、WorkBuddy 宿主认证、真实生成与费用对账仍待用户测试账号/宿主验收。详见 [UI 刷新发布记录](docs/deployment/2026-10-27-ui-refresh.md)。

## 2026-10-26 最终：本地长任务交付完成，待用户安排实际宿主验收

自有专家核心、客户平台离线联调与唯一私审包已接受；最终04在既有Ubuntu服务器完成Linux npm/Prisma/Next/lint/types构建、13层独立检查、installed/npm/apt闭包及同镜像无付费B10。8模式负例、无DB503、6GET、参考/原创双心跳和停止清零均通过；13测试容器/网络全部清理，现场复核为空。原worker同ID/image恢复，原web/db/edge持续运行，公开health再次200/ready。无需继续修Windows Docker或转交WorkBuddy做服务器核对。

唯一专家`0.12.1-vrd-dev.1`，ZIP SHA `79feeafaf1106207a8c05e17e5a479ecdacef8adbacde13c921b4e78f7981f98`；最终网站image `sha256:452befff29e0bab160d1aa6c99f0a2408841f26d13d4c7e3072fad9a9c3abbd2`，context manifest `e40e130321d4da6ff835f6d0b628af9ed3d7903a52f65dd369187ef5be6db3e4`。候选未部署；53来源仍pending，仅private_review/non_distributable。依赖构建审计仍有16项安全告警，未升级依赖，不作为安全/商用发布通过。WorkBuddy原生安装、真实认证/付费成片与商业清权保持独立待验。

最终依据：[目标逐项接受](tasks/reports/coordination-20261025/GOAL-COMPLETION-AUDIT.md)、[B07](tasks/reports/coordination-20261025/B07-final-linux-acceptance-20261026.md)、[B10](tasks/reports/coordination-20261025/B10-final-runtime-acceptance-20261026.md)、[交付入口](deliverables/lampstage-private-review-0.12.1-vrd-dev.1/README.md)。主线程承担最终接受；任务卡按仓库规则置为待验收。

## 以下为历史过程记录（不代表当前阻塞）

# TASKS

## 2026-10-26 最新：正式Linux构建已实际推进，Next类型检查受内存限额终止

已直接在服务器独立目录完成官方基础镜像导入/配置及5层身份核验、354正式payload复核、apt/npm ci、正式图与输入检查、Prisma生成、Next编译；419.94秒退出1于lint/types，内核证实768MiB构建cgroup OOM，未生成候选镜像。现有服务未切换。旧worker占1.563GiB，当前只读聚合无排队/生成任务、许可全部released；已询问用户是否短停空闲worker后构建并恢复原容器，等待答复，不擅自停服务。见[B07实际构建记录](tasks/reports/coordination-20261025/B07-server-build-attempt-01.md)。镜像层审查器准备完成但实际层/installed/新启动未验，整体未完成。

## 2026-10-26 最新：已直接连接服务器，撤销“无访问通道”判断

用户纠正后，01找到本机既有部署密钥，DNS与known_hosts核验通过，严格SSH成功连接Ubuntu服务器；未读/输出密钥正文。已取得web/worker不同旧镜像身份，均缺新版direct worker入口与formal manifest；无需用户转交WorkBuddy。现场2CPU/3655MiB内存，available约1067MiB、无swap，Docker/buildx可用，下一步需有资源限制的独立候选构建准备，不能无界构建。见[直接服务器核实](tasks/reports/coordination-20261025/SERVER-DIRECT-ACCESS-20261026.md)。无通道阻塞结论失效；没有部署/重启/迁移/付费。

## 2026-10-26 当前：服务器核验通道/回执缺失，目标blocked

网站直接测试已获授权并实际完成基础检查；阻塞现在是服务器实际版本/镜像证据缺失，不是禁止测试网站。连续三个目标回合仍无回执，本会话无服务器执行连接，也无正在运行的现场核验句柄。已备手动WorkBuddy只读核验材料，暂停自动重复检查，目标标blocked、非完成。详见[服务器通道阻塞审计](tasks/reports/coordination-20261025/GOAL-SERVER-ACCESS-BLOCKED-20261026.md)。

## 2026-10-26 现场版本核对入口已准备

现有部署任务明确服务器通道由WorkBuddy管理；本会话无服务器exec连接工具，其他五窗口也未显示远程执行host。未搜索或提取凭据。已在私审交付目录新增WORKBUDDY-SERVER-CHECK.md、server-version-readonly.sh及6文件expected-hashes：精确web/worker容器ID与Compose标签校验，只打印镜像身份/状态及固定文件SHA。WSL sh -n通过，未在服务器执行、未发送外部消息。下一步需用户按原约定手动转交已有WorkBuddy，回收实际版本记录后再核候选构建；不把准备脚本视为现场通过。

## 2026-10-26 最新授权：未正式上线的网站可直接测试

用户明确允许现有网站直接测试；已实际完成8项匿名GET检查：页面/health/capabilities为200，账户/单次视频入口匿名401，数据库健康ready。现有capabilities图片模型合同与B07固定候选不同，不能用当前服务可用性替代新版验收；单次接口已在公开目录中，不能称完全不存在。详见[SITE-DIRECT-TEST](tasks/reports/coordination-20261025/SITE-DIRECT-TEST-20261026.md)。未安装Ubuntu软件、未部署、未付费、未读凭据。下一步是实际服务器版本/候选构建核验，不再把本机Docker修复作为必经步骤。

## 2026-10-26 接续：专家本地交付整理完成，网站独立测试环境待明确

按用户最新纠偏，将专家验收与网站Ubuntu部署核验分开，不再反复修本机Docker。只读检查确认现有WSL Ubuntu 26.04/x86_64可启动，但无原生node、容器构建器、ffmpeg或psql；PATH中的npm/docker来自Windows，没有可直接接替的Linux构建环境。现有发布手册是Ubuntu上的Docker Compose，CI为普通应用构建，不能直接代替已审定正式白名单/逐层核验；未触发CI或生产。

已整理`deliverables/lampstage-private-review-0.12.1-vrd-dev.1/`，79份已核文件逐字节复制并形成索引，ZIP未重建、摘要仍79feeafa…981f98；README明确两条验收线、来源pending及实际宿主步骤。完整交接清单仍在原位。用户手动操作WorkBuddy边界保持，未安装新工具。已询问是否有非生产Ubuntu测试环境，仅要环境说明，不收凭据；网站正式构建/启动仍未验，不标长任务完成。

## 2026-10-26 14:08 接续：Docker已退出，精确socket改名仍失败

用户确认退出，实际Desktop/backend进程消失。原AF_UNIX条目仍报1920；限定一次同目录隔离改名亦失败，原条目未改，未删除/重置/启动Docker。AF_UNIX驱动运行，底层原因未定。已请求用户保存工作并重启Windows后复查；不自动中断系统或WSL。详见`.codex-tmp/formal-image-prep/docker-socket-recovery-20261026-01/result.md`。正式Linux验收仍未执行，既有私审包已验收结论保持。

## 2026-10-26 当前：目标blocked，等待Docker退出/引擎恢复

同一引擎阻塞已连续三个目标回合复现；最新仍是原六PID，精确Linux管道探测8秒超时。私审包/D18/交接及官方归档准备已完成限定范围，剩余正式Linux构建/逐层/启动验证无法开展。见[阻塞审计](tasks/reports/coordination-20261025/GOAL-BLOCKED-AUDIT-20261026.md)。不是目标完成，也未强杀/重置/改名socket。用户手动退出Docker后可恢复。

## 2026-10-26 本轮收口：私审包限定接受，正式镜像仍待引擎恢复

01全文读D18最终报告（SHA `913d409560c54c511b9a917ca54583fb98339fabd0da306fd9c0665af31f2680`），复核66项独立证据摘要，接受唯一ZIP `79feeafa…981f98`限定private_review范围。精确54条目、53 payload/70来源证据、27包内隔离imports、14工具真实Node stdio、预算拒绝及现有媒体/保留能力证据均通过；无可操作产品缺陷。已填写WORKBUDDY-STAGED-CHECKLIST的实际工件及结论。53来源仍pending/non_distributable，未安装WorkBuddy/真实生成/生产。正式Linux构建、层检查与Web/worker启动仍未执行，等待用户手动退出异常Docker后恢复；整体目标未完成。

## 2026-10-26 最新：唯一私审包已生成，D18独立复验执行中

01已全文读D19及阶段1报告，接受C07-R2限定修补与53项精确合流清单；独立核53文件/70来源证据/28固定v2脚本/7保留字节通过。实际用builder `1bd391…c02e`生成版本0.12.1-vrd-dev.1唯一ZIP，SHA `79feeafaf1106207a8c05e17e5a479ecdacef8adbacde13c921b4e78f7981f98`，输入manifest `538601…03a1`。53项仍pending/private_review/non_distributable，不批准客户分发。已派原生d18_package_review（实际fork_turns=none、gpt-6-astra/high）审固定包/隔离导入/标准stdio/证据，最终包尚待独立接受。Docker六进程仍在，未收到手动退出回复；官方归档已备但正式Linux构建仍未执行。整体长任务继续。

## 2026-10-26 接续：官方离线镜像已验，专家合流扫描器小修

同一官方基础镜像config/5层及无tag归档已取得，01独立复算通过；归档SHA `844c0e39c3dce2b39ac1fd6f107d5d283f6d03698f649f8ac582da7490f48ec9`，未load/tag/build。Docker异常仍待退出/恢复，已请用户手动退出，未收到答复。专家53项staging及多项实际检查已过，扫描器将合法费用单位Token误认凭据；已派独立原生customer_builder_token_fix（gpt-6-astra/high、fork_turns=none）最小修补并留原红，专家作者继续其他验证，不改固定客户源/不提前打ZIP。最新见COORD12。

## 2026-10-26 最新：D17-v2接受，专家合流已开工

01已接受客户固定v2（102文件，manifest `ff86054576b7a9747e46f80419fbcb65bdf495bed71b68a41dcc53f0d526fe15`）及D17-P2-01关闭：旧回执不当前化/结算，fresh duplicate补中断结算及旧持久记录保护独立通过。已派原生customer_integration（实际gpt-6-astra/high、fork_turns=none）进入专家合流阶段1，独占E/staging/来源manifest，不改S；版本0.12.1-vrd-dev.1、private_review，不提前构建ZIP。最新裁定见[COORD12](tasks/reports/coordination-20261025/COORD12-customer-acceptance-and-package.md)。

正式Linux构建仍未执行：Docker启动异常socket的正常退出尝试亦失败，未清理、改名、强杀或重置。最终候选/包独立复验/手动交接与镜像实证仍待完成，整体保持执行。

## 2026-10-26 当前：D17发现旧回执误结算，已派限定修补

D17在固定v1实际Python stdio/NativeTransport/FakeServer确认P2：unavailable之后的旧回执将缓存退款升级为current并错误释放预留。原红见round13-D17/stdio-stale-v1；01已派[A02d-R修补卡](tasks/2026-10-26-d17-stale-receipt-fix.md)给原生customer_integration，限定客户calls及测试、保留fresh duplicate中断补结算、固定新v2。D17继续审v1其他边界，v1及原报告不改。A02d尚未接受，专家合流等待修补复验。

作者A02d报告已全文读，固定v1退款补证7检查通过，三条完整离线生成链/库链及原红修正均分列；测试均明确synthetic。01已给28项拟入客户运行脚本补固定来源记录/SHA，保持private_review/pending，不授予分发资格。Docker精确路径只读诊断确认dockerInference为旧AF_UNIX重解析条目，打开报1920；占用查询失败，不能称无占用，尚未执行任何清理/改名/退出/重启修复。

## 2026-10-26 最新：客户源码固定，D17已开始独立复验

A02d-v1已固定102文件，manifest SHA `9c8d278fceca4d1ee37c2585b20bd1c86c56be8dd801e324f8d65d2059734efa`；01逐项复算固定源与当前S均一致。作者125必要回归为124通过/1权限skip，最后清理后的固定副本36项通过，FakeServer29检查/3create通过，版本口径不合计。已派原生d17_customer_review（实际fork_turns=none、gpt-6-astra/high）开始固定源独立复验，作者最终报告/退款补证仍待收齐，尚未接受A02d。详细固定值和阶段授权见D17任务卡。

01补算客户完整CLI静态闭包为27份Python+Node桥，比25项MCP清单多assemble/inspect_media/qa_media；未改E/构建包，来源仍待逐项核定。B09-R元数据已核，01只读Docker界面进一步确认Inference manager的dockerInference路径访问/移除错误导致启动失败；未恢复出厂、上传诊断、清理或重启，B07阶段B仍未执行。整体长任务保持执行。

## 2026-10-26 接续核对：客户补验收口，镜像引擎阻塞

01再次核对原生任务：customer_integration仍独占S收口；新增预算CLI/超额6项测试和FakeServer29项检查已有通过日志，仍待作者完整冻结与D17独立复验。B08跨进程复用已通过，原始生成统计从原fixture持久状态恢复为独立generation-stats，3个任务各提交一次；不将库测试的空统计覆盖生成证据。原finalize失败和修正后的交付证据分列，不能称原轮全绿。

official_base_resume已核官方ECR同摘要manifest；既有Docker Desktop启动后进程存在，但有界API就绪检查超时，仅终止自己的诊断进程。尚无pull/load/tag，基础镜像config/layers未取得，B07阶段B仍未派发，不反复重启引擎。专家合流仍待A02d固定与D17接受；预检材料和手动交接草稿不当作最终候选。长任务继续，未标完成。

## 2026-10-26 最新接续：原创本地链接受，客户14工具正式实施

用户要求检查完成情况并继续。02/05旧窗口因账号用量限制中断，非业务测试失败；A04最终报告、客户预检及D16所有实际结果已落盘。01已读取并补写[D16收口报告](tasks/reports/coordination-20261025/D16-original-pipeline-review.md)，接受A04-v3限定本地范围。5项媒体、6项负例、4项独立门禁及9项必要回归均有实际通过记录；历史523宽轮仍保留1旧断言失败和2权限跳过，不冒称整套全绿。

已派原生customer_integration，实际spawn为fork_turns=none、gpt-6-astra/high，独占S实施[A02d-1](tasks/2026-10-25-customer-adapter-integration.md)。01已补定显式客户预算授权schema/CLI、已验stdio测试补齐及本地原创支持策略；不新增生产环境字段。当前仅该实施者修改S，旧窗口不重复派发。完成后固定源交D17独立复验，再合流专家与唯一待测候选。

B07阶段A输入、C13客户文稿已完成并限定接受；正式Linux镜像仍缺官方基础镜像，未构建。客户14工具、真实平台离线联调、专家合流/来源与唯一候选、最终WorkBuddy手动交接仍待完成；不宣称生产、宿主或真实生成通过。

午间继续：A02d中性core/预算/owner首批定向已过、研究Calls43项回归通过，B08实际接线执行中，尚未最终冻结。01接管专家合流只读预检，20项静态文件存在并记录现SHA。官方ECR同摘要入口新探测TLS成功/401，已据状态变化派official_base_resume（fork_turns=none、gpt-6-astra/high）一次有界续验；不是镜像已取得。原gpt-6-sol/medium预检子任务403未执行，其工作由01完成，不计为成功委派。

## 2026-10-26 当前接续：原创完整链已冻结，D16独立复验执行

以本段及[COORD11](tasks/reports/coordination-20261025/COORD11-original-pipeline-and-customer-integration.md)为当前状态。A02b/A03修订恢复及A04阶段A已接受，阶段B五项本地媒体完整验收和六项失败边界已有证据，01逐项核91文件v3并派D16独立复验。作者原宽回归仍在收尾，旧“不支持原创”测试已最小迁移、23项模块补验通过，整批暂未接受。C13五份客户工作流稿限定接受，最终调用形式待合流。B07阶段A的新354文件正式输入已接受；B09官方ECR入口TLS失败保持，Linux镜像构建仍未执行。A02d14工具、专家合流/唯一候选和WorkBuddy交接最终值仍待后批；长任务保持执行。

## 长任务当前进展：五项主修复接受，核心连接实施（2026-10-25）

当前状态以本段为准，以下保留各时点记录。D14固定31文件的28项必要回归通过；01已接受输入P1关闭和祖先unknown下传子项，仍有“后来unknown转终态无风险审核自动clear”P2，已派原生gpt-6-astra/high仅在隔离副本修恢复模块及新增测试，A02b/A03整体暂缓。02并行执行A04独立阶段A，仅新增商品事实/创意/脚本校验两文件；生成/修订集成仍待接受后派发，纯跨语言合同已先行接受。B04、D09-R2、C07-R、B05、C09/C10/C11及C12交接草稿已限定接受；B08真实上传/平台夹具已由01独立启动、关闭并接受。B06原Docker CDN阻塞保留，03已按新官方证据执行B09 ECR Public同摘要入口核验；B07 Linux构建卡仅备好未派发。A02d14项客户工具、专家合流与唯一候选仍待后批；WorkBuddy仍由用户手动对接。见[COORD09](tasks/reports/coordination-20261025/COORD09-revision-and-integration-review.md)，长任务持续执行。

### 历次进展记录（保留当时状态，不代表当前仍待处理）

D10独立9项通过，01读完整报告后接受正式URL资源修补；仍非Linux镜像验收。C07工具37计数36通过1权限skip已交付，01读全源码确认扫描误拒合法运行时Bearer表达式和一般说明P2，已派04 [C07-R](tasks/2026-10-25-c07-credential-literal-fix.md)。旧5文件已固定给05 [D11](tasks/2026-10-25-d11-customer-builder-review.md)先复核其他门禁。官方基础镜像准备已尝试，Docker Hub EOF及宿主TLS握手失败；未安装容器依赖/构建/运行容器，详见[隔离材料准备](tasks/2026-10-25-formal-image-dependency-preparation.md)。

A02a-R已独立接受并实际派发A02b/A03，02已inProgress。正式资源修补13文件已固定给05，D10已inProgress。客户回执纯模块由原生gpt-6-sol/medium交付、01核6原测试+18边界并转交02供后续A02d使用。01已启动既有Docker引擎（Linux x86_64/29.1.3），但node:22-bookworm-slim本地缺失，未pull/build；镜像验收仍缺条件。当前最新接受与哈希见COORD07及[回执复核](tasks/reports/coordination-20261025/COORD-customer-receipt-review.md)。

B03独立复验已收口：05固定源/客户端下17项隔离PG事务+11项读取/关联通过，01全文读报告与关键源码后限定接受账本/回执/direct事务。B02b-R指定新出口分项接受，旧项目/关闭D09-R01仍排03在B04后修。当前原创平台、状态资格修补、C07构建工具仍执行；整体不标完成。[COORD07接受记录](tasks/reports/coordination-20261025/COORD07-A03-C06-acceptance.md)。

最新限定接受：[COORD07](tasks/reports/coordination-20261025/COORD07-A03-C06-acceptance.md)关闭A03-R两项P2，01固定50依赖并重放原D06两见证，14回归通过、两进程同ID命中、真实4秒有音轨反例拒绝、提交后取消保留可读新版及旧字节。C06独立11边界/双语窄屏复核未发现问题，前端增量接受。02正做A02a-R；A02b待它复验即派。04的C07已确认inProgress。

本轮接续：独立A02a复验18原定向通过，10新见证中2个同源P2反例，已交02在A03-R之后修[编辑资格状态](tasks/2026-10-25-a02a-status-review-fix.md)。D08确认本地new URL资源漏图P2，原生formal_build_scope正在修。D09客户出口分项通过，新增旧项目/关闭窄分类P2，01已读完整报告并给03排[B04后修补](tasks/2026-10-25-d09-legacy-classification-fix.md)；B03事务独立复验继续。B04准确revision_id字符串合同已同步02，原创执行仍施工默认关闭。

C06交付37行为/16会话/7读取及类型0诊断，四文件已冻结；独立原生c06_independent_review实际spawn gpt-6-sol/medium正在限定复验。唯一S6旧阶段文案断言已明确交03更新，原隐藏断言保留。04已派[C07严格候选构建工具](tasks/2026-10-25-customer-package-builder.md)，只用合成文件，不构建当前客户包，不修改专家源或旧发布包。A02b/A04/客户适配仍待顺序依赖，不把备卡算完成。

22:49接续：A02a最终354计数/352通过/2skip，01读报告并冻结57文件，独立原生a02a_independent_review实际gpt-6-astra/high只读复验；02已进入A03-R。B03/B02b-R已交付，核心SQL/事务51通过，最终类型检查0；01冻结259源文件及18生成客户端依赖，05按D08→D09卡顺序复验。03已实际开始[B04原创平台](tasks/2026-10-25-round07-original-platform.md)，仍默认关闭。原创纯profile由original_profile实际gpt-6-sol/medium交付，01复核并修正稀疏数组/步进边界后7/7通过、两文件根类型0诊断，已明确转交03独占集成。详见[统筹profile复核](tasks/reports/coordination-20261025/COORD-original-profile-review.md)。

正式构建工具原生子任务已交付，01固定12文件给D08；50stage/6ignore定向/11旧回归及299文件类型证据有重叠，不相加。当前旧业务overlay仅验证工具，默认Docker仍未替换、真实Linux镜像未构建。C06继续账户流水接线。A02b/A03复用、A04本地原创及[客户适配备卡](tasks/2026-10-25-customer-adapter-integration.md)尚未派发。

最新独立验收：01已完整阅读[D06-A03](tasks/reports/coordination-20261025/D06-A03-review.md)，接受两项P2结论，A03档案整批暂缓。实际4秒有声源可声明2秒/无声仍hit，以及索引提交后取消可能删去新版本；已给02发[A03修补卡](tasks/2026-10-25-a03-review-fixes.md)，当前A02a收口后顺序实施。05继续C05固定版本复验。01已备[A04原创本地闭环卡](tasks/2026-10-25-round08-original-skill.md)，仍未派发。

01已全文读取[D07-C05](tasks/reports/coordination-20261025/D07-C05-review.md)，接受C05前端限定增量：独立22子场景+父项共23通过，旧断言保留；后台修补与全局类型检查仍独立待收口。03已固定BillingAssociation合同，01复算SHA后实际派发[C06账户流水](tasks/2026-10-25-round07-account-associations.md)，04已inProgress。03的acceptance规范身份fixture、v1/jobs损坏标记及共享交付对象校验三个依赖范围已明确增补到实施卡。

最新接续：P3由D06固定4方法及双路径见证复验，01接受关闭。D06-B02b新增确认两P2，已派[客户合同修补卡](tasks/2026-10-25-b02b-review-fixes.md)给03：固定安全stage/error及损坏单次身份失败关闭，并覆盖账户列表和真实反馈写入口。B02b整批暂不接受。

C05交付45新合同/18旧兼容/9隐藏检查通过，5文件已冻结供05接D07复验；全仓typecheck仍待03两测试helper修补。04当前idle，等实际账本合同再接账户流水。01接管并修正独立analysis_metrics首版，最终19计数18通过1权限skip，见[指标复核](tasks/reports/coordination-20261025/COORD-analysis-metrics-review.md)，尚未宿主接线。A02a、B03及B02b-R仍执行中；后续[A02b/A03备卡](tasks/2026-10-25-round07-revision-reuse.md)、[B04原创备卡](tasks/2026-10-25-round07-original-platform.md)均未派发。

01已读D05完整报告：原五项主修复与C04按本地范围接受，A另有P3嵌套状态残留正在修正。A03-1同片档案、B02b客户合同已实际交付并冻结50/237份，05接续D06独立复验。最新[统筹验收](tasks/reports/coordination-20261025/COORD05-round04-acceptance.md)。

已派发并确认inProgress：02 [A02a输入绑定及P3](tasks/2026-10-25-round06-input-binding.md)、03 [B03-1账本](tasks/2026-10-25-round06-ledger.md)、04 [C05交付合同](tasks/2026-10-25-round06-web-contract.md)。本地账本schema/SQL和新测试库是本批明确范围，现有数据库/生产保持禁止。formal_build_scope独立构建工具开发中，未实际镜像构建；真实生成/安装/商业资格均未宣布通过。

### 上一批交付记录

A02c-R已交付265项通过，C04已交付18项行为/9项隐藏检查及类型检查通过；B02a-R已交付42项模拟通过/1跳过、40项隔离数据库通过（有重叠，不相加）。01已读增量与证据并冻结，05开始C/A/B独立复验，尚非最终接受。02、03已接收[round05](tasks/2026-10-25-round05-dispatch.md)的A03-1同片档案三文件及B02b-1客户接口实施卡并开工。04暂待合同，不空做新界面。

来源分类D05已收到：41项仍pending。用户补充WorkBuddy工作目录C:/Users/boss0/WorkBuddy/2026-10-12-10-35-36，01已读取指定项目记忆/包核对并完成[来源链补充](tasks/reports/coordination-20261025/COORD-source-record-supplement.md)；仅只读，不操作WorkBuddy。Docker CLI存在但Linux引擎当前未运行，镜像实际构建待后续条件，不能把源码图检查写成镜像验收。

## 持续长任务已授权（2026-10-25）

用户要求派发并逐步自检、优化、持续推进至完成。[长任务](tasks/2026-10-25-long-task.md)已登记持续目标；[首批round04](tasks/2026-10-25-round04-dispatch.md)已成功发到四个原窗口，分别核对为inProgress。02修三项审核问题，03共同修两项恢复问题，04修单次结果标识，05先来源审查再独立复验。当前不宣称本地核心或候选完成；后续L2–L4由统筹连续安排。

## 最新核对：第三轮已交付，核心整体验收暂缓（2026-10-25）

四个执行窗口均completed、当前idle。详见[完成情况核对](tasks/reports/coordination-20261025/COORD04-completion-check.md)：A最终250项通过、B新增真实数据库8项通过、C说明页检查通过；D04发现3项P1/2项P2，须先修片段衔接及恢复链等缺口。CR10同片快速复用、CR11产品自主创作仍仅完成设计。未发第四轮实现卡，未部署、安装或付费生成。

## 第三轮派发记录（历史开工状态，最新结论以上方为准）

[完成情况与统筹判断](tasks/reports/coordination-20261025/COORD03-status-and-plan.md)已收齐四窗口上轮交付；[第三轮实施卡](tasks/2026-10-25-round03-dispatch.md)已发到原窗口，均确认inProgress。

| 窗口 | 本轮任务 | 状态 |
| --- | --- | --- |
| 02 自有Skill与专家开发 | 收尾A02c三项旧fixture失败；制定A03同片复用/A04自主创作精确实施设计 | 执行中；不扩业务源码或构建包 |
| 03 视频接口与后台开发 | B02a真实本机隔离数据库验证；正式构建验证SPEC | 执行中；只新增/补指定测试和文档，生产未动 |
| 04 网站账户与计费 | C03-doc接入说明更新、C02证据引用修正、两种新能力使用流程规格 | 执行中；仅两个说明页及文档 |
| 05 功能检查与验收 | D04对A02c/B02a独立复查，CR10/CR11验收矩阵 | 执行中；审阅固定快照，不改业务 |

C02限定本地修补已由统筹接受；A02c全量247/250，B02a第一方337通过/31跳过/0失败，均仍有独立复核或补证事项。新需求A03/A04正在细化设计，不能写成已实现。

## 新增需求：同片快速复用与产品自主带货创作（2026-10-25）

[主PRD1.3](docs/product/2026-10-21-lampstage-platform-prd.md)已按用户澄清修正CR10、增加CR11；[补充规格](tasks/2026-10-25-reuse-and-product-creation-spec.md)列出流程与验收。两项属于核心能力，当前是规格草案，尚未派发源码实施。

| 接续任务 | 要解决什么 | 下一步 |
| --- | --- | --- |
| A03 / CR10 同片快速复用 | 同一原片跨会话换产品、人物或环境时找回已审分析与方案，减少整片再分析 | 结合A02a/b/d确定分析档案、复用/失效、版本与实际输入绑定的实现范围，验证分析次数与准备耗时 |
| A04 / CR11 产品自主带货创作 | 不依赖用户提供参考片，围绕商品从创意、脚本做到视频交付 | 定义产品事实/创意/原创脚本模式与已有生成审阅链的衔接，明确内容验收和后续效果指标 |

新片仍按CR01独立分析与验收。A02c/B02a正在执行的范围保持，不用新目标直接放宽审核或启动生成；当前报告与源码工作继续按下方实施卡推进。

## 第二轮交付汇总（2026-10-25，后续范围见第三轮）

[限定派单](tasks/2026-10-25-round02-dispatch.md)已执行至规格交付。统筹已审A02/B02/D02，续发[本地代码实施卡](tasks/2026-10-25-round02-implementation.md)，02/03/05均已接收并开工。本轮范围：

| 任务 | 负责窗口 | 当前范围/状态 |
| --- | --- | --- |
| A02-plan → A02c | 02 自有Skill与专家开发 | 规格与实现报告已交；82相关测试通过，全量3项旧fixture未过，转第三轮收尾/独立复核；a/b/d尚未实施 |
| B02-contract → B02a | 03 视频接口与后台开发 | 合同与正式执行隔离代码已交；离线检查通过，数据库与镜像证据未闭合，转第三轮补证；账本/schema未改 |
| C02 | 04 网站账户与计费 | [修补报告](tasks/reports/coordination-20261025/C02-web-fix.md)及D03独立检查已交；限定本地修补接受，生产与真实使用另验 |
| D02 → D03 | 05 功能检查与验收 | 技能缺口交叉检查及网站独立复查均已交付接受；转D04核心代码复核 |
| SOURCE02/COORD02 | 01 全项目统筹 | 已建[来源补证索引](tasks/reports/coordination-20261025/source-evidence-status.md)、完成[首轮综合静态审查](tasks/reports/coordination-20261025/COORD02-review.md)并核定费用受众；继续复核规格及交付 |

客户Token与内部供应商实账按权限分开，S6隐藏要求继续有效。用户手动对接WorkBuddy；不连接生产、不安装、不付费生成。A02c/B02a交付不等于全项通过；来源补证及真实成片效果仍单独待验。

## 对话分工与首轮任务（2026-10-25）

具体分工、现有聊天ID、首批任务与独占文件见[窗口分工](tasks/2026-10-25-chat-responsibilities.md)。5个主要窗口已按用户要求更名并依序置顶：Lampstage｜01 全项目统筹、Lampstage｜02 自有Skill与专家开发、Lampstage｜03 视频接口与后台开发、Lampstage｜04 网站账户与计费、Lampstage｜05 功能检查与验收。原有其他置顶已取消，聊天历史保留。

WorkBuddy由用户手动对接，本统筹统一准备转交材料；其他窗口不直接联系或操控WorkBuddy。

| 首轮任务 | 状态 | 交付 |
| --- | --- | --- |
| A01 自有skill逐项检查及最小修补方案 | 报告已交；待统筹/D交叉复核 | 三项核心约束缺口、候选合流和来源补证方案 |
| B01 后台去Hypit及接口/费用缺口 | 报告已交；待统筹全项验收 | 正式路径/worker/构建依赖及双端费用合同缺口 |
| C01 网站与账户试用必需项 | 报告已交；统筹静态审查通过，功能仍待验收 | [四项最小修补与审查意见](tasks/reports/coordination-20261025/C01-coordinator-review.md)；未启动业务修改 |
| D01 独立核查与WorkBuddy测试清单 | 报告已交；B/C已抽核，A待补交叉复核 | 分段审核证据缺口、包完整性和15项测试步骤 |

最新状态核对：A01–D01报告均已提交，4个执行窗口最新轮次均completed、当前idle，等待下一批。首批仅检查和报告，未实施业务修补。下一轮见[工作汇总与分批安排](docs/superpowers/plans/2026-10-25-coordination-next-round.md)：先A/D对证、接口合同、文件归属及来源补证，再核心离线修补、最后统一候选与WorkBuddy实测。本安排尚未派发新任务。

## 2026-10-25 全局优先级（当前维护；建议顺序，非新增实施授权）

本聊天负责全项目产品与验收。模块状态、证据与负责方集中在[全局总览](项目文档索引.md)。以下为推进建议；当前已授权启动范围是上方A01–D01，其他旧任务不自动恢复。

**10-25最新优先级更正**：用户已确定商业核心为参考视频复刻及人物/场景/产品按要求调整。以下G00/G06是核心主线，G01–G04支撑其真实交付；G05非关键视觉和G07桌面不先于核心效果。要求见[平台PRD §0](docs/product/2026-10-21-lampstage-platform-prd.md)，证据见[核心能力盘点](tasks/2026-10-25-commercial-replication-status.md)。

| 优先级/任务 | 目标与下一步 | 已有PRD/SPEC | 依赖/验收出口 |
| --- | --- | --- | --- |
| P0 / G00 商用视频能力验收 | 按PRD CR01–CR11补齐参考复刻、人物/场景/产品单项与组合调整、反馈修订、同片快速复用、新片适应、产品自主创作及最终交付证据；固定样本和保留项 | 主PRD；A02及[同片复用/自主创作规格](tasks/2026-10-25-reuse-and-product-creation-spec.md)；后续当前版本端到端验收SPEC | G06原生可用、G03实际执行、G04成本及来源审查；内容质量、复用提速、传播/转化分开评价，不能以接口成功替代 |
| P0 / G01 版本及现场基线 | 复用现成清单，核对腾讯云当前镜像/迁移/开关、私有存储、账号认证、回退；准备准确发布差异 | S0 [版本基线](tasks/2026-10-21-release-baseline-spec.md)；[10-25清单](docs/deployment/2026-10-25-direct-readonly-and-acceptance.md) | 只读边界明确；鉴权计数/启动worker是写入，不混入严格只读；现场尚未执行 |
| P0 / G02 主用户闭环与专家版本 | 串起注册登录→Key→原生连接→素材→图片/视频→下载→账本；补“服务端/S6—Creative0.12.0—宿主”兼容表 | [平台PRD](docs/product/2026-10-21-lampstage-platform-prd.md)、S1/S6、[发行导航](workbuddy-expert/releases/README.md) | G01；先非付费流程与错误/权限验收，真实生成另定素材/次数/预算；新端到端验收SPEC待讨论形成 |
| P0 / G03 视频直连与质量 | 保留已装配的单次链路，补现场证据；确认专家可达入口；逐路径迁移六参考/三参考 | S2 [号池](tasks/2026-10-21-runninghub-account-pool-spec.md)、S3 [直连](tasks/2026-10-21-video-direct-backend-spec.md) | G01/G02/G04；当前默认关闭，不以399项通过代替成片；旧任务与已完成输出均需回退兼容 |
| P0 / G04 实际成本 | 复核S4与当前直连任务/Key/账号字段，补账单样本格式与unknown规则 | [S4成本SPEC](tasks/2026-10-21-video-billing-spec.md) | 在下一次真实生成前准备记录与对账；实际金额不以估算替代，不新增定价/扣费；实现和迁移另按授权 |
| P1 / G05 网站与资产体验 | 验收Open Design成果、账户/Key/后台、角色保存/去重/固定版本和模板复用；核实支付认证分类疑点 | [S5](tasks/2026-10-21-visual-refresh-coordination-spec.md)、现有角色/模板/账户计划 | G01及业务契约；390/768/1440截图和浏览器流程，真实付款另授权；不重做已有UI |
| P0 / G06 现有专家制作与优化 | 先核对自有skill需求覆盖、来源与工具，明确修补范围；核对私有0.11.5-vrd-dev与平台0.12.0分支兼容，再准备安装测试 | 现有专家SPEC、A01/D01、平台PRD §0 | 检查与修补后由用户手动交接WorkBuddy安装及实际测试；不擅自覆盖同ID另一候选或绕过权限；与G02/G00对齐 |
| P2 / G07 Agent/桌面路线 | 梳理W批次待验收与集成缺口，确认与WorkBuddy主线关系；保留交接包 | [Agent任务](tasks/LAMP-AGENT-CONTROL.md)、[交接说明](output/handoff/发给接手开发人员的说明-2026-10-20.md) | 路线决策在先；桌面旧暂停不自行解除；分项fake通过不等于真实端到端 |
| 保留 / G08 监测与具体复刻 | 监测维持最近已知暂停；粉花R18拒收保持，不隐式启动新一轮 | [复刻专题](docs/workbuddy-video-replication/README.md) | 用户明确恢复及相应费用/操作授权；本轮不创建自动化 |

### PRD/SPEC 修订清单

**新增硬性条件**：G00/G03/G06按用户最新要求，以“自有skill、正式专家及平台运行均不使用Hypit”为商用前提；查清来源并替换残余依赖。Codex开发与修复，WorkBuddy主要负责专家安装上线与实际功能测试，统筹负责范围和最终验收。不能把当前状态写成“工程整体完成，只剩常规试用”。

**顺序更正**：先按[自有skill安装前检查](tasks/2026-10-25-own-skill-requirements-review.md)完成G06需求/流程/来源核对，明确缺口，再推进WorkBuddy安装与实际使用。G03只负责支撑skill的执行服务及去Hypit，不重复开发创作逻辑；是否独立建聊天尚未决定。

1. **10-21平台PRD的状态表已落后**：S2/S3不再“未开始”；并发回退3已由10-25决定更正；本地新MCP为27项，但生产数量待核验。已在PRD顶部加指向最新证据的提示，保留原始决策文本。
2. **S3阶段完成标准需拆开**：单次工厂离线完成、单次真实验收、六参考迁移、三参考取舍、旧任务/输出兼容和最终移除依赖分别验收，不能用一个“完成”勾选覆盖。复用原S3，不另造冲突规格。
3. **S1/S6/S5缺共同的端到端验收规格**：包校验、API契约、界面交互、宿主安装与成品质量应使用同一候选版本登记，但分别给结论。G02讨论后补草案。
4. **S4有规格但没有当前实现完成证据**：需把供应商账单、用户Token、宿主费用分开；支付开放规格独立于视频成本规格，不能因S4完成而启用充值。
5. **现有专家优化的规格归集**：用户10-25已澄清G06指现有专家本身的制作与优化。整理各版本修改、遗留问题和验收标准，复用既有SPEC；必要时补优化PRD/SPEC，不新建专家定制或生成器产品需求。
6. **Agent、桌面、平台API存在重叠**：按G07说明复用层与独立验收层；10-20交接中旧映射缺口仅描述当时版本，不能覆盖10-25新单次工厂，也不能反向宣布所有后端已恢复。

新PRD先标草案，写清用户目标、非目标、路径、取舍与成功标准；SPEC关联PRD条目、负责文件、依赖、验收证据及部署/迁移/费用授权边界。实现交付保持“待验收”，用户接受后才标完成。

## 2026-10-20：当前任务导航

本文件下方保留历史工作汇总。最新文档入口为[项目文档索引](项目文档索引.md)，任务规则见[tasks/README](tasks/README.md)。不要按旧勾选框计算当前产品完成率。

- [本次 Markdown 整理](tasks/2026-10-20-markdown-organization.md)：只整理导航、状态及引用。
- [桌面开发交接包](tasks/LAMP-AGENT-HANDOFF-PACKAGE-2026-10-20.md)、[GitHub 资料交接](tasks/LAMP-AGENT-GITHUB-HANDOFF-2026-10-20.md)、[视频工作流专项交接](tasks/LAMP-AGENT-VIDEO-HANDOFF-2026-10-20.md)：交接资料待验收，不能据此判断产品已完成。
- [WorkBuddy 复测任务](tasks/2026-10-19-workbuddy-success-regression-repair.md)：原记录保留；R18 目标视频拒收，制作与自动跟进已暂停，最新事实见[视频专题](docs/workbuddy-video-replication/README.md)。

## 2026-10-08：H3 01 已完成与等待体验

- [x] 用户确认一次5秒H3约650RH币估算；已固定测试范围，不扩大为多任务。
- [x] 新Nano准备首尾两张画面并实际检查；网页仅提交一次H3 01任务2108216376530530306，未使用02或重试。
- [x] 等待页真实阶段、可继续做图片、项目深链、回访/刷新恢复和终态提示实现；修复完整关键帧预览，窄屏验收。
- [x] typecheck、页面lint、真实离开/返回/刷新及独立只读审查通过。
- [x] H3成片已完成：用户费用确认15:21:45.762Z；RunningHub接受15:22:07.452Z；网站于15:38:17.120Z标记completed（总计16分31秒）。成片5秒、H.264、720×1280、30fps、无音轨，完整解码；浏览器完整播放并成功下载，下载与私有文件SHA-256一致。
- [ ] 核实RunningHub实际账单金额；约650 RH币仅为估算，实际金额未知。
- [ ] 澄清「市场/时长」「提示词/发布标题」，再落实客户自选与多个建议版本的流程；产品方案已写入docs/implementation/2026-10-08-video-waiting-and-direction.md，尚未实现这些选项。

## 2026-10-08：新图片真实测试与视频测试前置

- [x] 两个新型号经正常网站各真实生成1张，同商品/场景、HTTP200、预览/实际下载与文件校验通过；余额17。
- [x] 显式引用源工具01凭据并保持账号隔离；重启后01配置就绪，未启用02回退。
- [x] 准备标明人工合成的5秒参考输入，通过网站上传、保存草稿、私有预览；不将它作为H3成片。
- [x] 本轮14项配置/图片合同、31项视频流程（含真实本地媒体）及typecheck通过，配置独立复核通过。
- [x] 用户接受一次5秒H3约650RH币的历史费用估算。
- [x] 准备并检查两张Nano参考画面，提交唯一H3 01任务。
- [x] 实际成片播放/下载与完成状态验收；账单费用金额仍未知。

证据：docs/design-qa/2026-10-08-image-video-live-test/验收记录.md。项目cmuznouf60005jglwd20a31qc；H3输出保存在apps/web/.local-runtime/private-media/videos/cmuznouf60005jglwd20a31qc/output.mp4。生成、播放、下载链路成功；商品精确保真和镜头匹配仍需内测判断，实际账单未知。

## 2026-10-08：两个新图片模型替换与自选完成

- [x] 用户指定展示名 nano banana 2.1 / image 2.5；准确调用 gemini-nano-banana-2.1 / gpt-image-2-c，移除原模型运行路由及混合出图策略。
- [x] 工作台选择、数量确认、结果与作品记录贯通；同任务固定型号，改选重新确认；旧任务不伪标新型号。
- [x] 最小原生请求、商品单／双参考分流、方图能力约束和实际图片完整解码；源密钥仅服务端引用。
- [x] 修复R2配置下public静态参考回归并新增测试；更新生成接口时间预算。
- [x] 12项离线测试、typecheck、限定Lint、浏览器切换确认和5项真实本地API边界验证通过；模型列表真实200确认两型号可用。
- [x] 两个新型号的网站单商品真实出图、保存、下载验收完成；商品精确保真和批量稳定性仍需另行验证。

证据：`docs/design-qa/2026-10-08-image-model-selection/`。原任务2条及余额19保留，服务按新配置运行。

## 2026-10-08：AI-media-tools 图片配置接入验收完成

- [x] 引用用户提供的媒体工具 `.env`，只加载 OpenLux 图片账号，保留原环境文件、文字/视觉推荐、Deepseek 和 RunningHub 配置。
- [x] Nano Banana 原图片流程兼容 OpenLux Gemini URL/inline 输出及真实格式校验；4 项配置/协议测试和类型检查通过。
- [x] 同一台灯通过浏览器真实生成 1 张，约 43 秒完成，消费 1 网站额度；保存、实际下载文件一致，重启后作品仍在。
- [x] 停止入口等待实际停机，立即重启不再与本机数据库端口争用。
- [ ] 恢复智能推荐的独立文字/视觉模型配置；当前通过自由描述或快捷模板生图。
- [ ] 商品外观一致性、生成文字、批量稳定性仍需继续优化；本次H3 01单条视频链路已验收，商品精确保真与镜头匹配仍需内测判断。

实际图与证据见 `docs/design-qa/2026-10-08-product-test/测试记录.md` 和 `openlux-success.png`。

## 2026-10-08：真实商品生成测试发现账号迁移

- [x] 自行选取有清晰原图和官方尺寸的 IKEA TÄRNABY 台灯，完成网站上传、单张确认和真实原图片工具请求。
- [x] 补齐本地代理连接；服务商返回账号迁移 HTTP 403，已确认失败记录持久化、0 张输出、1 额度完整退回（余额 20）。
- [x] 支持所有图片流程选择 1–4 张；修复任务接口误报 completed 和返回退款前余额；迁移提示改为通俗双语；类型检查通过。
- [x] 用户已提供 AI-media-tools 配置位置，新接口已接通，同一商品出图与成品下载测试完成；画面质量局限见最新记录。

历史快照：详见 `docs/design-qa/2026-10-08-product-test/测试记录.md`。当时H3 01配置与报价尚未补齐；之后已完成一次H3 01视频测试，实际账单仍未知。

## 2026-10-08：本地真实登录、上传与草稿恢复已验收

- [x] 建立隔离的 Windows PostgreSQL 18.4 本地环境与本地启动／停止／恢复脚本；原 `.env.local` 图像配置保留，运行时隔离 DB 和清空 R2。
- [x] 以真实本地账号完成浏览器登录、UI 上传、保存视频与商品草稿，并在停止／重启／恢复后确认同一项目和媒体仍在。
- [x] 27 项本地检查、31 项视频测试（含实际 FFmpeg 合成）、35 页 Next 构建、类型检查和 Lint 通过；独立复核无剩余实质阻碍。
- [x] 历史快照：当时验证本地 DB/schema/web/worker/图像配置就绪，H3 01 与价格配置未就绪，零付费调用。
- [x] 后续已完成一次受控H3 01真实视频验收；650 RH币仅为估算，实际账单未知。

详细边界和截图见 [HANDOFF.md](HANDOFF.md)、[design-qa.md](design-qa.md) 与[本地使用说明](本地使用说明.md)。隔离数据库不修复也不替代仍不可用的原云端数据库。

Last updated: 2026-10-10
方向：**稳定出图与用户内测**。
详细计划：docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md

## 新增：参考视频＋商品图的商品视频功能

用户希望将外层 hypit 项目接入网站，后明确「实施吧」：RunningHub Minimax H3 账号 01，图片仍用网站原工具。评估：docs/research/2026-10-07-hypit-video-integration-assessment.md；本地实现：docs/implementation/2026-10-07-video-beta.md。

- [x] 核对 Hypit Runtime／Provider、历史验收、商品候选、成本和部署边界。
- [x] 整理视频工作台流程、任务／恢复／费用合同及阶段 A–D 验收。
- [ ] 核对既有商品校准结果，确定目标品类的关键 4–5 秒片段与费用范围。
- [x] 视频工作台、API、私有上传／封存、内测门禁与真实未就绪状态。
- [x] 独立 Worker、持久化队列与租约、01 专用配方、回执恢复与分段合成实现。
- [x] 工程检查、31 项隔离／本地媒体测试；本地已完成一次受控 H3 01 真实生成验收。
- [ ] 恢复生产数据库、应用新增迁移、私有桶与 Worker 配置；生产视频继续保持内测。
- [ ] 核实该次 H3 任务的实际账单金额，并继续验证商品效果与任务恢复。
- [ ] 真实商品检查与小范围视频内测，通过后再开放自动交付。

已有本地 H3 01 成片已完成播放、下载和文件校验，但商品精确保真仍需内测判断。生产视频尚未开放：数据库、私有 R2 和常驻 Worker 未就绪。原图片稳定性与付款验收继续执行。

## 当前：跨境卖家商品场景图全站改版

用户已授权研究和全站优化，最新明确跨境卖家上传自己的产品生成场景图，首页场景效果优先；灯具／家居优先。实现规格：docs/superpowers/specs/2026-10-07-lampstage-merchant-redesign-design.md。

- [x] 公开竞品研究及商业必要性判断；付费需求明确标为未验证。
- [x] 当前首页、工作台、额度、案例、作品、帮助入口截图与静态代码盘点。
- [x] 三版 ImageGen 设计示意及全站结构／内容／交互规格。
- [x] 按用户反馈修正跨境定位、场景展示主线；撤回初版原图对照优先推荐。
- [x] 完成场景优先修订三图并显示（最新 1 光影沉浸、2 场景画廊、3 场景工作室；初版已归档）。
- [x] 独立分析首页展示逻辑，用户回复“好的”认可；无需再确认该逻辑或重新生成方案。
- [x] 只读核对上传、生成、作品、额度和支付合同，保存 frontend-contracts.md；修正设计规格中旧人工充值假设。
- [x] 用户已选择新版 2：浅色、多场景展示，直接延续全站实现。
- [x] 实现首页／案例／帮助和共享导航、语言、视觉规范。
- [x] 实现工作台／登录的布局和交互优化，保留生成 API 合同。
- [x] 优化作品／额度／后台，补齐加载、错误和空态。
- [x] 本地工程检查和 390／778／1440px 视觉／核心匿名交互验收，提供本地预览。
- [ ] 内测前稳定性与真实付费 SKU 验证（与下列 P0 共同执行）。

全站改版已在本地完成并发布公开页面，现行价格保持。验收见 design-qa.md，实现记录见 docs/implementation/2026-10-07-scene-gallery-redesign.md。类型检查、Lint、直接 Next 构建及下载隔离回归通过；线上数据库连接仍不可用，登录后生成、结算和付款验收尚未完成。视觉 QA 不替代这些业务验收。

## 2026-10-06 盘点已核实

- [x] 网站主体、任务/代码现状与主分支。
- [x] 官网首页 HTTP 200；本地/GitHub HEAD 均 bf1c3a0，最新主分支 CI success。
- [x] 当前应用 typecheck、lint 通过。
- [x] C28-v2 为 16/16 失败，A/B 未完成；C29 无执行记录。
- [x] 项目卡片、任务板、交接说明与推进计划更新。

## P0：内测前

| 顺序 | 任务 | 状态 | 验收 |
|---|---|---|---|
| 1 | 生产/本地/远端版本基线与改动归属 | 待执行 | 明确版本、C24发布状态、依赖与回退依据 |
| 2 | C29：复现并定位 Nano Banana 请求失败 | 待执行 | 脱敏根因、一张成功图；数据库单独验证 |
| 3 | 外部生成移出额度事务，只处理选中镜头 | 静态风险，待验证/修复 | 额度不足不付费生成，无额外候选调用 |
| 4 | 部分失败退款与幂等结算 | 静态风险，待验证/修复 | 全败/部分败/重复处理正确，只扣成功张数 |
| 5 | 规划失败/档案变更失效，前端处理失败 | 前端已有局部修复，服务端与真实流程待验证 | 不复用旧规划；最终 prompt 可追查 |
| 6 | 核对素材，重做 C28 公平 A/B | 待执行，依赖2–5 | 首轮最多16张，实际图片、评分/成本与方法决策 |
| 7 | 用户闭环、构建/CI、发布/回退清单 | 待执行 | 正常/失败分支通过，候选版本可追溯 |
| 8 | 3–5 位卖家内测 | 待执行，依赖7 | 至少20张累计结果，无结构严重错误/额度错扣，反馈台账 |

## P1：稳定运营

- [ ] 核实 C26/C27 部署及唯一底图量；历史72/87 seed是当时记录。
- [ ] 验证场景质检最低分、调度超时/预算/重复执行、后台视觉效果。
- [ ] 区分空房间质检与最终产品保真，先人工验收再定自动检查需求。
- [ ] 每个 job 可追到最终 prompt、参考图、模型、耗时、调用结果。
- [ ] 内测结束复盘成功率、可用率、每可用图片成本与下一轮优先级。

## P2：另开整理任务

- [ ] 修正在用旧路径脚本；清点依赖后治理密钥位置。
- [ ] 更新外层 README；工具/Hermes残留/测试产物归档另定。
- [ ] 检查 c13/c14 worktree 有无需保留的工作，本轮不删除/迁移。
- [ ] 稳定后再安排多网站、新功能与获客扩量。

## 历史状态对齐

C13–C17 已在 Git 主分支；C20–C23/C26/C27 有本地实现记录，不等于发布并验收。C25 仅有权限/渠道失败证据，本期暂不换通道。C28 多版规格与失败报告并存，报告存在不等于 A/B 完成。

后续状态：待执行 / 本地已实现 / 待效果验收 / 待发布 / 已发布并验收；保留原始任务记录。

## 操作边界

本次完成已授权的全站改版及视频本地实现。视频实现新增本地 Prisma schema、迁移草案并生成 client；没有执行真实数据库迁移。不读取／打印密钥，不修改 .git/、.vercel/ 或 `.env.local`；原 Hypit 保留，生产部署、数据迁移和真实试跑仍待具体环境／素材／预算就绪。

