# HANDOFF

## 2026-10-25：用户明确商用核心为视频复刻及可控修改

优先读[平台PRD §0](docs/product/2026-10-21-lampstage-platform-prd.md)及[最新能力状态](tasks/2026-10-25-commercial-replication-status.md)：现有专家负责复刻参考片并按要求调整人物、场景、产品，网站和执行基础设施支撑商业交付。相邻再造工程已有真实API调用但内容拒收，新私有专家候选原生安装受阻；不与平台直连离线完成混为一谈。本轮仅更新需求/进度，未部署、付费、安装或派单。

## 2026-10-25：全项目统筹接管

新的全项目入口为「Lampstage｜全项目统筹」。[项目文档索引](项目文档索引.md)顶部维护全局证据矩阵，[TASKS](TASKS.md)顶部维护优先级与PRD/SPEC缺口，[DECISIONS](DECISIONS.md)记录决定与待讨论问题。[接管记录](tasks/2026-10-25-global-takeover.md)注明证据来源和本轮边界。旧日期的暂停、部署及任务结论仅用于其对应范围，不覆盖后续授权或当前全项目状态。本轮只整理文档，未进行生产、付费或代码操作。

## 2026-10-25：真实环境核验与部署验收材料已准备，未现场执行

最新入口：[只读核验及部署验收清单](docs/deployment/2026-10-25-direct-readonly-and-acceptance.md)，附只读 SQL 和脱敏回执模板；[准备记录](tasks/2026-10-25-direct-environment-readonly-plan.md)记录证据边界。真实配置、账号认证、运行镜像、存储交付及候选构建等仍待现场核验，未知不等于缺失。有效个人 API Key 请求会写调用计数；启动 worker 也有写入，均不属于严格只读。旧镜像还需验证已完成直连输出的读取兼容性。此轮未部署、未修改代码/真实配置、未连接生产或付费，也未向其他执行者派发任务。

## 2026-10-25：真实映射、单次直连工厂与独立 readiness 已装配

最新记录：[真实应用映射、生产工厂与 readiness](tasks/2026-10-25-direct-production-factory.md)。已取得当前公开应用的 14 项输入定义，完成素材上传、逐账号只读认证核验、私有不可覆盖存储、媒体筛选及下载交付；独立心跳和配置摘要门禁已接入。多产物只在唯一视频符合冻结尺寸/时长并完整解码时交付，不把历史文件名当主节点协议。默认仍关闭，未部署、未修改真实配置或调用付费生成。S3 其他路径迁移及真实环境/效果验收仍未完成，下方“工厂未装配”保留为前轮快照。

## 2026-10-25：WO-003 已合入工作目录，直连/号池离线接线待验收

最新记录：[单次调用直连与号池离线接线](tasks/2026-10-25-direct-pool-offline-wiring.md)。WO-003 实际页面导航验证通过；路由冻结、号池原子绑定、一次性提交、unknown 隔离、回执恢复、安全收取和账本退款已离线连接。真实工厂与应用映射仍未装配，公开直连入口保持关闭。保留 Claude、Open Design 和 WO-002 成果；未提交或部署。下方“尚未合入”是前一轮检查时的历史状态。

## 2026-10-25：WO-002 失败对话框已修复，WO-003 检查可合入

最新记录：[工单 UI 修复与合入检查](tasks/2026-10-25-wo-ui-recovery.md)。WO-002 核清请求失败保留对话框和原列表，提示可见且可重试；提交期间禁用重复操作。浏览器回归 10/10、相关回归 22/22、typecheck 通过。WO-003 只有入口链接差异，最小补丁检查、草稿虚拟合入类型检查和浏览器点击均通过；用户本轮要求先检查，因此未实际合入。后台原有 4 行供应商标签单独记录，没有新引入。没有提交、部署或改写历史草稿。

## 2026-10-25：默认并发确认 5，本轮契约复验通过

用户明确确认默认账号并发 **5 是正确值**，旧路径与新 runtime 的无配置兜底也统一为 5，显式较低账号配置继续生效。P0 将迁移默认 5 记为业务回归的判断已更正；原报告保留为当时测试快照。最新执行入口：[默认并发与契约对齐](tasks/2026-10-25-contract-alignment.md)。本轮同时对齐 MCP 27 工具、品牌图片模型名及六参考起态夹具；不部署，不覆盖原业务/视觉成果。

实测：并发 53 项通过、其余契约 37 项通过、typecheck 退出码 0；仓库视频命令两阶段 347+13 项通过、0 失败、2 项因 Windows 差异跳过。修改清单外 234 个文件哈希一致。详见执行记录；本机通过不代表已上线或真实付费链路验收。

## 2026-10-25：Codex 接回统筹，进度已重新核对

用户已授权启动 P0，最新结果见 [版本与测试环境恢复记录](tasks/2026-10-25-p0-recovery.md)：旧暂存状态已安全清除、依赖已恢复锁定版本、typecheck 通过；已有功能扩大复验发现旧路径并发回归及契约漂移，详见记录，不能直接标为全绿或上线。

用户要求接回 Claude Desktop 最近几天的工作并整理计划。最新入口：[接管盘点与工作计划](tasks/2026-10-25-codex-takeover-plan.md)。该文档区分已提交、仅在工作目录、历史验证和今日实测；S2 已有实现、S3 已有 v2 协议草稿，不能继续按下方旧状态从零重做。当前先处理版本现场与本机验证问题，再推进直连和号池接线。生产发布与付费验收仍按专项授权执行。

## 2026-10-22：交还原执行 agent

最新交接见 [tasks/2026-10-22-HANDOFF-TO-EXECUTOR.md](tasks/2026-10-22-HANDOFF-TO-EXECUTOR.md)，内容包括：S0–S6 状态、S6 未提交改动清单、Open Design 视觉改动的归属、需要先问用户的 4 件事，以及验证基线。生产在腾讯云香港，不是 Vercel（见 AGENTS.md 第 0 节）。

## 2026-10-20：文档入口与暂停状态

先读[项目文档索引](项目文档索引.md)，按用途进入下列交接。产品定义仍以 `PROJECT_CARD.md` 顶部为最高优先级；本节只归并已有文档事实，不改变功能或恢复自动跟进。

- **桌面开发**：[给接手人员的说明](output/handoff/发给接手开发人员的说明-2026-10-20.md) → [交接内容](output/handoff/交接包内容说明-2026-10-20.md) → [GitHub 上传记录](tasks/LAMP-AGENT-GITHUB-HANDOFF-2026-10-20.md)。交接任务待验收，资料上传不代表面向商家的成品完成。
- **视频工作流适配**：[专项交接 README](output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/README.md) → [缺口矩阵](output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/docs/05-缺口与验收矩阵.md)。真实供应商链仍有配置缺口；不要从模拟测试通过推出真实生成通过。
- **WorkBuddy 专家安装**：[发布导航](workbuddy-expert/releases/README.md)区分 Creative 0.11.4 候选与本地试用 0.1.7；已冻结包和交接快照不因文档整理而重打包。
- **视频制作复盘**：[专题索引](docs/workbuddy-video-replication/README.md) → [R18 最终拒收与暂停回执](.codex-tmp/workbuddy-reference-fix-20261019/R18最终审阅与暂停回执.md)。第二侧穿袖过程缺失和宽粉襟边漂移尚未解决，无合格整片，旧授权不作为继续生成许可。

功能开发和自动跟进保持暂停。后续若恢复，应先确认对应任务范围，再读取当次 SPEC 与最新终审；下方各日期是历史交接，不能自动当作今天的执行清单。

## 2026-10-13：当前产品定位与入口（优先于下方历史记录）

用户明确指出：不能再把 Lampstage 当成灯具网站。已重新核对公网首页、当前页面源码、API 和 Expert 包。当前品牌为 **创境 Lampstage**，产品是 **WorkBuddy Creative Expert + AI 内容／媒体 API 平台**。

- 网站主要负责账号、个人 API Key 和接入文档；创作任务由 WorkBuddy Expert 发起。
- Expert 组合产品理解、电商关键词／文案、图片生成、参考视频准备／渲染及素材／任务查询。产品理解与文案在 Expert 中推理；素材和生成任务通过 MCP/API 执行。
- 旧网页图片／视频工作台与案例页已跳转 `/developers`，旧作品／额度页跳转 `/account`。后续使用指导与验收按「密钥 → 连接 Expert → 素材与需求 → 任务 → 结果」进行。
- 灯具样例、旧数据库字段和旧组件是历史实现，不能据此限制当前产品定位。各类素材的实际适配和效果仍以任务验收为准。
- WorkBuddy 负责腾讯云部署；本聊天负责产品、核心内容、代码／报告核对及验收指导。最新部署状态以 2026-10-13 部署报告及后续实测为准，不沿用下方旧 Supabase/Vercel 故障快照。

完整当前定义见 `PROJECT_CARD.md` 顶部；接入说明见 `README.md`、`apps/web/app/help/page.tsx`；Expert 定义见 `workbuddy-expert/lampstage-creative-expert/agents/lampstage-creative-expert.md`。

## 2026-10-08 唯一 H3 01 真实任务已完成（最新）

用户明确回复「确认」，接受一次5秒H3约650RH币估算，网页费用确认记录时间为2026-10-08T15:21:45.762Z（实际由平台结算，不是强制上限或已知账单）。记录见 docs/design-qa/2026-10-08-image-video-live-test/视频测试范围.md。私有providers中的单段估算设为650；同一草稿cmuznouf60005jglwd20a31qc经网页准备并目视检查两张新Nano首尾参考图，只提交一次H3 01，未使用02或重试。

RunningHub于2026-10-08T15:22:07.452Z接受，taskId=2108216376530530306；唯一build=bld_20261008T152158771Z_F1C5C16850，endpoint/pool=runninghub.account01，workflow=2102537586127491074。hypit于15:38:02.582Z完成，网站于15:38:17.120Z标记completed；从费用确认至网站完成16分31秒。最终成片5.000秒、H.264、720×1280、30fps、无音轨，1,561,023字节，全文件解码通过。浏览器完整播放至ended=true/currentTime=5/error=null，且通过正常“下载视频”链接下载；下载文件与私有保存文件SHA-256均为5DAE7FE5A7470E0D8B07B7F9EB988F62BE366E77396BF787360E5AD0C71B4FD2。成片位于apps/web/.local-runtime/private-media/videos/cmuznouf60005jglwd20a31qc/output.mp4；下载副本在C:\Users\boss0\Downloads\lampstage-cmuznouf60005jglwd20a31qc.mp4。650仍仅为历史估算，实际RunningHub账单未知，本地账本无费用字段。独立审计：同目录h3-receipt-audit.json。当前网站图片额度17，视频前置图为内测服务账户费用、不扣图片额度。

用户新增等待体验要求已本地实现并实测：显示真实阶段、最近更新时间和已保存片段数量，不显示伪百分比或时间承诺；可离开去图片工作台，再返回/刷新恢复同一项目，完成后可预览和下载。修复Next history内部字段导致query丢失、竖屏缩略图grid高度裁切；默认/390px截图已保存。typecheck及页面lint、独立只读审查通过。只改视频页与CSS，不动支付/worker/数据。

用户另说让顾客选「市场」和「视频标题词」；两个异步澄清问题待答，分别确认目标市场vs视频时长，以及生成提示词vs发布标题。已整理方案 docs/implementation/2026-10-08-video-waiting-and-direction.md；这些新选项尚未实现。视频验收结论：生成、播放、下载链路成功；镜头由较宽景推进到近景，较参考起止图推近幅度更大且部分背景重构，商品精确保真与镜头匹配仍需内测判断。账单金额未知。

## 历史快照：2026-10-08 新图片真实出图通过、视频费用确认待回复

用户要求先测试生图再测试生视频。普通网页各生成一次：nano banana 2.1 任务 cmuzn8vn5000bjg141z9uv5d5，27.928 秒、1024×1024 JPEG；image 2.5 任务 cmuzn6m470005jg14yvzrq12o，44.093 秒、1254×1254 PNG。均完成、HTTP200、正常预览和实际下载，下载 SHA-256 与保存文件相同；消费共2额度，余额17。两图实际已目视核验，主要台灯识别特征完整，但细节变化和批量稳定仍需验收。不是旧模型或源工具历史成品。

源 AI-media-tools `.env` 的 RUNNINGHUB_API_KEY 已由 README 明确为01。新增 AI_MEDIA_TOOLS_VIDEO_ENV_FILE 显式开关和只载入01的配置函数，私有 providers.json 只存源路径，运行时映射 RUNNINGHUB_API_KEY_01；不读取02、不打印/复制key、不改变图片配置。正常重启后 database/website/worker/image/video=true、pricing=false。31/31视频检查（含真实FFmpeg）、14/14配置/型号测试、typecheck通过；独立只读审查通过。

人工合成5秒参考片段由本次Nano场景图制成，标有SYNTHETIC_REFERENCE，仅为输入，不是H3产物。正常网页已上传并保存草稿 cmuznouf60005jglwd20a31qc「5秒台灯视频 · 本地真实测试」，私有参考视频与商品图片正常预览，imageCalls=0、segments=0。证据：docs/design-qa/2026-10-08-image-video-live-test/验收记录.md、test-state.json和截图。

以下记录保留当时进度：彼时费用待确认，H3尚未提交。之后同一测试已按最新段落完成。该历史段中关于650仅为估算、不得将合成参考片当作H3产物等事实仍适用。

## 2026-10-08 两个新图片模型替换与顾客选择（最新）

用户要求采用 AI-media-tools 两个最新工具，顾客名称固定 `nano banana 2.1` / `image 2.5`。准确映射为 `openlux_nano_banana_21` / `gemini-nano-banana-2.1` 和 `openlux_gpt_image_2c` / `gpt-image-2-c`；image 2.5 仅是用户自定展示名。服务端仍引用源 `.env` 的 OPENLUX_API_KEY，未改原密钥文件或文字/推荐/视频账号。

`lib/image-models.ts` 集中维护允许选择、默认Nano、历史metadata解析和方图校验。前台工作台、数量确认、处理中/结果、作品显示模型；POST校验非法选择在扣费前返回400。同一job所有输出固定顾客选择，不再按第几张或 IMAGE_PROVIDER 环境混选。GenerationJob已有metadata保存 `image_model` 与 `provider_model`，无schema迁移；旧job不标新型号。

`providers/openlux-images.ts` 固定新型号和OpenLux端点，复用 `image-requests.ts` 原生最小body：Nano JSON最多2张有序参考、GPT multipart单参考；不传未验证的n/quality/size/aspect字段。旧两个provider文件仅转导出新实现，旧模型已移除运行路由。保留产品原图细节，回包完整解码识别真实PNG/JPEG/WebP；错误不暴露供应商正文/签名URL。`image-io.ts` 保留public静态参考分支，R2配置不影响本地房间图。GPT档案流程使用商品单图prompt并跳过房间参考/额外房间生图；动态房间生成也固定所选型号。视频首尾默认改用新Nano，仍通过既有裁切生成720×1280；H3 01不变。

生成POST预算600秒，为180秒图片请求、60秒下载及可选前置房间生成留余量。当前仅本地Next dev验收；未来部署需确认托管环境支持该预算，不能据此声称上线可靠性。

验收：12项离线测试通过，typecheck、限定文件Lint通过。正常登录浏览器实测模型切换、image2.5确认名称、换Nano后旧确认失效。OpenLux /v1/models真实只读200，两精确ID均可见；5个真实网站边界接口检查通过、余额19保持不变、原2任务不增加，历史标签null。此次0付费出图，不把前次旧型号台灯图或媒体工具已有4次验收算作这次网站生成。截图和报告：`docs/design-qa/2026-10-08-image-model-selection/`。本地服务已按新配置重启，浏览器工作台停在image2.5；用户可自行开始生成。

仍待：独立智能推荐配置、商品一致性/批量稳定性及H3 01密钥报价和真实视频验收。不要索取图片密钥，也不自动跑额外付费生成。

## 2026-10-08 接入 AI-media-tools 图片配置并真实出图（较早记录）

用户指定 `C:\Users\boss0\Desktop\05-项目文件夹\AI-media-tools`。已在忽略的 `apps/web/.local-runtime/providers.json` 中用 `AI_MEDIA_TOOLS_ENV_FILE` 引用其 `.env`，通过 `scripts/media-image-profile.ts` 只载入 OpenLux 图片账号与配对的图片端点。未复制源仓库其他密钥，未修改任何原 .env 文件，未把图片账号覆盖到文字/视觉推荐或 Deepseek配置。网站 Nano Banana 继续使用，模型为 `gemini-3.1-flash-image-preview`。Provider 兼容原 inline 与 OpenLux fileData URL，保存前检测真实格式，有超时且无自动付费重试。

同一 IKEA 台灯完成浏览器上传、自由描述、确认 1 张、真实生成、保存和下载。任务 `cmuzi6onv0003jgrsp4sl1e7h` completed，上游 HTTP 200，约 43.1 秒生成 1 张 JPEG（928×1152，589697 字节）；消费 -1，余额 19。下载文件与保存文件 SHA-256 一致，下载标记真实写入；停止/重启后同一作品和媒体仍可读取。补修停止入口等待实际停机后才退出，防止立即重启误报数据库端口占用。4 项图片配置/协议测试和 typecheck 通过。

真实结果：`apps/web/public/generated/cmuzi6onv0003jgrsp4sl1e7h/1.jpg`；下载文件在用户 Downloads；成功截图 `docs/design-qa/2026-10-08-product-test/openlux-success.png`。场景自然，但灯罩/底座细节变化、电线裁切、书本文字仍需商品验收，不代表批量稳定或可精确自动交付。报告见同目录 `测试记录.md`。

这把 OpenLux key 的模型列表只有图片模型，原 gpt-5.5 智能推荐不支持；当前用自由描述/快捷模板出图，推荐服务需独立配置。H3 01 的凭据和报价仍缺，视频未生成。不要继续索取图片密钥；用户提供的路径已解决图片接入问题。本地服务运行，浏览器停在“我的作品”。

## 2026-10-08 旧图片接口失败测试（较早记录）

用户授权自行找商品测试，已选 IKEA TÄRNABY 台灯并按普通浏览器流程上传、设置尺寸与床头场景、确认 1 张和提交原 Nano Banana 工具。任务 `cmuzgoti30001jgxwi39gz17u` 最终 failed，原服务返回 HTTP 403 明确提示账号迁移到 api.openlux.ai；输出 0 张，消费 -1 后退款 +1，余额仍 20。没有替换图片服务、发送旧密钥到新域名、调用 H3 02 或假造成功图片。出图质量与下载尚未验收。

补齐了本地代理预加载（`scripts/local-network.cjs`、undici 7.30.0），支持 `.local-runtime/providers.json` 中的 `LOCAL_HTTPS_PROXY` 并绕过 localhost；当前私有配置保存本机现有代理地址。模板/自由描述可选 1–4 张；API 返回真实任务状态和退款后余额；迁移失败在推荐、工作台、作品历史中显示通俗双语提示。修改后 typecheck 通过。测试证据见 `docs/design-qa/2026-10-08-product-test/测试记录.md`。

继续需要迁移后的图片配置文件路径；不要索取聊天中的明文密钥。异步问题已发送，等待用户说明已有配置还是需要迁移。01 视频凭据及报价仍未提供。原云端配置及此前改动保留；本地服务继续运行，浏览器停在“我的作品”。

## 2026-10-08 本地真实账号与草稿恢复验收（较早记录）

本地隔离运行链路已接通：PostgreSQL 18.4 位于 `%LOCALAPPDATA%/LampstageLocal/<workspace-hash>`，通过根目录 `启动本地网站.cmd`、`停止本地网站.cmd` 与 `scripts/start-local.ps1`、`scripts/stop-local.ps1` 管理；配置逻辑见 `apps/web/scripts/local-profile.ts`、`local-app.ts`、`local-seed.ts`、`local-control.ts`、`local-recovery.ts`。本地环境保留 `.env.local` 中的图像服务配置，但运行时覆盖数据库连接、清空 R2 配置。种子登录为 `owner@lampstage.local`，随机密码写入忽略文件 `apps/web/.local-runtime/本地登录与配置.txt`；不要将凭据打印到日志或聊天，也没有使用假认证。

浏览器已用正常账号登录，完成 UI 上传并保存视频与商品图草稿；停止、重启、恢复后同一项目和媒体仍在。页面截图及移动端证据见 `docs/design-qa/2026-10-08-local/`。本地 DB、schema、web、worker、图像配置检查为真；H3 account 01 和价格配置检查为假，视频提交保持禁用。画面准备已可调用原图片工具，但本轮未执行。素材可独立保存，不代表提交付费任务。27 项真实本地接口检查与 31 项视频测试通过；Next 构建生成 35 页，类型检查和 Lint 通过。

验证包含登录、上传封存、私有 Range、媒体归属、持久化草稿、零付费调用和中断图像任务幂等退款；另有真实 FFmpeg 测试素材的合成测试。曾修复 Next dev origin 中 `localhost` 与 `127.0.0.1` 的 CSRF 来源判断，以浏览器请求 Host 为准并实测跨源仍为 403；另修复 6 个模板预览 URL。没有进行真实生图或视频生成。独立复核确认本地启动和恢复无剩余实质阻碍。

链接：[本地使用说明](本地使用说明.md)。原云端数据库仍不可用，且本地隔离库不替代云端；完成 01 凭据绑定、核实报价和真实测试素材／预算前，不进行收费生成。旧历史状态保留在下方。

## 2026-10-07 最新实施：商品视频内测（优先于下方历史）

用户已明确「实施吧」，视频使用 RunningHub Minimax H3 的 **01** 账号，图片使用网站原有工具。已实现 `/video-workspace`、私有直传／封存、项目与队列 API、持久化 CAS／租约 Worker、现有 Nano Banana 首尾参考图、01 专用通用 H3 Runtime、回执／安全恢复、分段合成及预览下载。见 docs/implementation/2026-10-07-video-beta.md；不要再询问是否实施、工具选择或视觉方案。

31 项测试（含实际本地 FFmpeg 音轨／静音合成）通过；类型、Lint 和 `npm run build` 通过。独立审查发现的上传覆盖与 Hypit 进程恢复问题已修复。新增本地 Prisma schema／迁移草案，生成 client；**未向真实数据库执行 migrate**，未修改 `.env.local`，未复制凭据、客户素材或旧任务。原 Hypit 保留，网站 vendor 只含通用商品适配器代码。

当前 DB 仍报 tenant 不存在／连接不可达，01 凭据位置尚未确认，未启动真实 Worker、上传真实素材或生成收费视频。待用户给出 01 的配置位置／凭据引用名（不要索取原始密钥）后按既有支持的凭据柜或专用环境引用绑定。已有只含引用的 `.video-runtime/account01.env.json`，使用 `RUNNINGHUB_API_KEY_01`，**没有默认 02 回退**。报价 `VIDEO_H3_SEGMENT_QUOTE_COINS` 未配置时禁止视频提交。下一步恢复 DB、应用已审查的新增迁移、配置私有桶与 Worker，确认实际试跑素材和预算；效果与完整成本尚待验证。

最新文档与 QA 不代表已上线或已有商品视频成功案例。新入口明确内测，当前图片价格／额度流程保留。没有全量提交、推送或生产部署；所有此前 dirty 改动保留。

补验：独立 01 环境引用与常见 Windows 凭据柜引用 `runninghub.api_key_01` 的受支持 `auth status` 均返回未配置；这不证明其他名称的 01 凭据不存在。后者只作为隔离诊断配置保存在 `.video-runtime/account01.platform.json`，不要当成已确认的生产凭据绑定，也未查询／调用 02。

## 2026-10-07 新请求：Hypit 商品视频接入

用户希望将 C:\Users\boss0\Desktop\05-项目文件夹\hypit 的能力放到网站，并选择先评估“上传参考视频＋商品图，生成同款商品视频”。评估已完成，见 docs/research/2026-10-07-hypit-video-integration-assessment.md；TASKS.md 记录阶段 A–D。接入拟用视频工作台＋独立 Hypit Worker，商品路线先校准，不能以已成功的 FaceSwap 代替商品保真验证。

本轮没有迁移原项目、复制私人视频到 public、修改应用／Prisma／密钥、查实时上游或提交付费生成。product-v6 本地回执只说明保存时 remote=RUNNING，当前结果未知；较早“未提交”文案已过时。历史 2,000 币预算不自动用于网站新任务。后续先核对既有结果及目标商品，再确定一次受控校准的素材与预算；无付费结构和 UI 可独立推进。

## 2026-10-07 最新状态（优先于下方历史记录）

用户已明确选定新版 2「浅色、多场景展示」。首页、场景示例、帮助、工作台、作品、额度、登录/支付/咨询弹窗及后台的全站本地改版完成，采用暖白与橄榄色。根目录 design-qa.md 记录本地 UI 验收通过，docs/implementation/2026-10-07-scene-gallery-redesign.md 记录实现与审查。类型检查、Lint、直接 Next 构建、下载隔离回归通过。预览由 apps/web 的 next start 服务提供：http://127.0.0.1:3000。不要再次询问视觉选择。

当前数据库连接不可用，模板返回 HTTP 500 并提供重试；未完成登录后生成、扣费、退款和付款闭环。未部署、真实生图或付款。已有 dirty 后端/Prisma 改动完整保留；没有 generate/migrate、全量提交或清理。下一步回到稳定出图与真实 SKU 内测。

Last updated: 2026-10-07

## 从这里开始

用户先要求了解项目并整理计划，已确认优先“稳定出图与用户内测”；随后要求研究商业必要性并优化全站。最新反馈明确核心是跨境卖家上传自己的产品，网站生成场景图；未来可能做宣传视频。首页重灯光、空间氛围与场景展示，原图核对留在结果。灯具／家居优先范围延续。研究、规格、全站应用实现和本地匿名 UI 验收均已完成。

初版三图已归档，撤回方案 1 推荐；不要再要求用户从旧方案选择。最新候选保存于 docs/design-concepts/2026-10-07-scene-first/，用户已选择 02-scene-gallery.png。这一选择已实施，不再重复确认核心定位、本地改版权限或视觉选择。

最新三图曾按 1 光影沉浸、2 场景画廊、3 场景工作室展示；用户随后明确选择新版 2。首页三张照片是本轮参考设计与历史素材重新生成的示例，不是客户真实上传生成结果。来源见 docs/design-qa/2026-10-07/scene-asset-manifest.md。

主代理已独立分析并认可场景优先的理由：原图对照仍可作为辅助证据，示例不能代替真实生成能力。用户回复“好的”后又明确选定新版 2，两个决定均已落实。

合同依据见 docs/design-audit/2026-10-07/frontend-contracts.md。充值实际接在线支付；提交返回固定 completed 不能代替 GET 终态；客户端超时不能保证失败或退款。UI 已据真实状态修订，旧异步请求、账户失败、模板失败、焦点及下载问题已修复。既有生成／结算后端未改，部分成功退款等风险继续留在稳定性计划。

必读 docs/research/2026-10-07-crossborder-positioning-correction.md。原研究的固定套图／人工审稿交付是旧假设，不是当前产品。首页展示多产品、多空间示例，明确 AI 上传生成入口；原图核对移至案例详情和结果。视频不放入当前功能、价格或 CTA。

先读 docs/superpowers/specs/2026-10-07-lampstage-merchant-redesign-design.md、docs/research/2026-10-07-domestic-lamp-merchant-demand.md、docs/design-audit/2026-10-07/README.md。范围包括首页、案例、工作台、作品、额度、帮助、登录及后台；保留 API 和价格。公开页面已发现中等宽度预览窄条、帮助 404、案例占位及额度文案不一致。不要把三张 ImageGen 设计示意当真实生成案例。

先读 PROJECT_CARD.md、TASKS.md、docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md。历史 tasks/ 顶部状态不等于发布/验收证据。

网站仓库：C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp
应用根：apps/web/。Git从网站仓库运行。外层目录已叫“网站制作”；外层虽有 .git 目录，Git 当前不识别为有效仓库。

## 当前版本与验证

- GitHub boss007jie-ui/lampstage，主分支 master。
- 本地/GitHub HEAD bf1c3a0，2026-06-24 的 C17，最新主分支 CI success。
- 盘点时本地6个已有代码文件修改，并有场景库/质检/cron/脚本等未跟踪文件；本轮另有文档更新。不要 reset、清理或全部提交。
- 2026-10-07 改版后 npx tsc --noEmit、npm run lint、npx next build、下载隔离回归和 git diff --check 通过。匿名浏览器检查三种宽度；完整范围与限制见 design-qa.md。
- 官网首页 HTTP 200；生产 SHA、登录、生成、支付未核实。
- 直接运行 Next 构建，绕过 npm build 中的 Prisma generate；未做迁移、数据库写操作、付费生成、推送或部署。

## 下一步

视觉实现和本地 UI 验收已完成，可直接查看 http://127.0.0.1:3000。接下来核对数据库连接与版本基线，再验证登录后上传、生成、额度和付款闭环；当前既有 dirty 代码完整保留，后续代理按文件独占修改，不 reset 或全量提交。新 UI 不代表真实生成和结算已经修复，用户内测前继续下面的稳定性工作。

先做版本基线和 C29 最小复现。C28-v2 在 6 月 30 日 16/16 AggregateError，尚无网络根因完成记录。故障如已消失，保留证据后进入生成/额度/规划回归。

静态风险：底图生成在额度事务内、在选镜头前；部分成功未见部分退款；规划失败可能留下旧结果；双图覆盖 planner 文案。验证/修复后再 A/B 和内测。

C11 有单图主路径决策，C26 后本地转为双图。默认方法用新 A/B 决定。C26/C27 有本地实现与小批历史结果，完整视觉/部署验收未确认；seed行数不等于唯一图片数。

## 服务与敏感资产

（已过时：生产现为腾讯云香港，Vercel 已于 2026-10-16 暂停，见 AGENTS.md 第 0 节。）历史 Vercel 项目 lampstage；Supabase/Prisma、Cloudflare R2、Resend、yunwu.ai/DeepSeek、虎皮椒。

密钥笔记在外层，运行环境文件 apps/web/.env.local。只记位置/类别，不读取、打印、复制凭据。旧脚本依赖外层路径，移动密钥前清点依赖；本轮未移动。

沿用既有交接边界，不直接改 .git/、.vercel/、apps/web/prisma/、apps/web/.env.local、生产部署设置或生产数据。发布前形成具体候选版本、检查结果、数据库/配置步骤和回退方式，再进入既有授权流程。

## 工作区残留

_tools/、根 Hermes README/config/脚本、散落图片、lamptest-out/ 不属于网站运行主体。lamp-saas-mvp-c13/、lamp-saas-mvp-c14/ 为历史 worktree，未核实是否仍需保留，本轮不整理/删除。

47个 scripts/ 下 Python/TS 文件含旧 hermes 绝对路径。先修当前在用工具，目录/凭据/历史产物另开任务。

