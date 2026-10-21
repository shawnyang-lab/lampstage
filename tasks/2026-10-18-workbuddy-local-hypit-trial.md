[待验收]
# WorkBuddy 本地 Hypit 视频复刻试用交付

## 用户已确认的范围

2026-10-18 用户明确要求开始开发并交付可分享的 WorkBuddy 试用专家包与首次安装助手；我们负责开发/统筹，最终复刻制作在 WorkBuddy 内执行。Hypit/媒体处理在本机，Lampstage 负责单次模型任务、账户与计费。先在本机 WorkBuddy 验证，再交付其他 Windows 电脑安装步骤和完整过程记录。

这是执行授权，不再停在讨论或要求重复确认设计。允许本机依赖准备、工作目录和新试用专家安装、已有授权素材验证，以及必要最小模型调用的开发验收。没有授权无限收费重试、改其他账户、改变既有内测免扣状态、数据库 schema/migrate、生产部署、发布市场或向外分享私人内容；需要生产发布时先形成可审阅补丁和发布包，再单独处理具体部署。

## 交付结构

- 新目录 `workbuddy-expert/lampstage-local-video-trial/`，插件唯一名同目录，版本 0.1.0，展示名“创境视频复刻·本地试用”。不覆盖老专家源码或安装包。
- 包内仅自有技能、Node MCP 连接器、运行脚本、安装说明、测试需要的公开模板和归属声明。官方 Hypit 使用固定 0.2.17，在本机既有安装或用户独立运行时目录使用；不复制受限 Hypit 实现或 node_modules 到分享包。
- WorkBuddy stdio 连接声明 Node 22（Hypit 要求 >=22.15），本机安装助手检查 Node/Hypit/FFmpeg，按原生支持配置个人 Lampstage key，不把值写入包、命令或日志。
- 本地项目及 `.lampstage-trial` 状态位于用户选定项目，离开安装目录；首次默认不自动创建收费任务。输入哈希、动作参考、版本、候选、EDL、结果与验收在项目内留存。
- 新平台单次视频 API 使用 `/api/v1/video-calls` 家族，和整片 `/video-jobs` 分离；传已有动作引导视频资产、1–6 有序参考、完整提示词、4/5/6/8 秒请求及明确的平台额度上限/幂等请求 ID。不套用整片连续窗、1.15 或完整起态首槽语义。服务端仍验证身份、资产所有权、实际媒体、供应商能力和提交授权。

## 工作包与文件边界

1. **安装助手**：`scripts/trial-runtime.mjs`、`scripts/install-trial.mjs`、`首次安装.cmd` 和独立 Node 测试。解析可移植配置，优先检测合适既有安装；需要时明确准备官方固定版本。不得在启动握手时偷偷下载或付费。缺 Node/FFmpeg 给明确安装说明，不伪装成功。全局 PATH 与 WorkBuddy 托管 runtime 分别识别。
2. **本地制作与 MCP**：`scripts/local-tools.mjs`、`scripts/local-mcp.mjs` 和独立测试。固定工具/参数白名单，调用现成 Hypit CLI 的媒体/计划/状态接口；支持原片入项目、probe/抽帧、图像回显、局部剪辑、确定性整数帧 EDL、原音与输出属性验证。保留选择区间与帧血缘；预览已打开不算内容已通过。不能提供任意终端执行工具或泄露凭据。
3. **模型调用与计费**：新服务端 `lib/video-calls/**` 与 `/api/v1/video-calls/**`；只在必要点更新旧 worker 的显式 dispatch/隔离。复用现有单次 server adapter，不重跑整片编排。请求受理持久化幂等意图后返回 ID；同键同输入恢复、异输入冲突，unknown 不重复付费。使用现有 VideoJob JSON/revision/VideoPermit，避免 schema 迁移。平台积分账本必须有可核对的独立引用与扣费/退款去重，不能将预算占槽记为扣款；内测免扣照实保留。图片先复用既有正式 API，不能默换模型或承诺未接入 Gemini Pro 路线。
4. **主代理集成**：Agent/Skill/README、原生声明、API 客户端与必要公开 SDK 适配、验收指南、独立打包/校验器。所有目标接口以实际支持为准，缺少时报告 unavailable，不能回退到直连供应商或伪造成功。

## 验证顺序

- 先记录工作区基线，只操作指定新目录和必要集成点，不清理其他未提交文件。
- 每个执行模块先写有效的失败/边界测试，观察 RED，再实现和 GREEN；离线用本地 HTTP/假进程模拟故障，不使用真实密钥。
- 现有源/候选媒体只读入新验收目录，验证抽帧/选段/EDL/原音，无新生成先验证确定性制作。
- 完成 typecheck、相关测试及 video:test，失败与既有基线分开。独立审查协议/账本/路径，真实 ZIP 内容逐字节、校验与脱敏检查。
- 原生 WorkBuddy 导入后验证新专家身份、工具、依赖、项目和实际调用。若出现原生权限/捕获/鉴权前置问题，按原生处理；不换工具绕过。用户亲自填写秘密与不能自动化的凭据界面。
- API 先认证只读与真实报价检查；必要最小图片/短视频任务持久记录 ID 与费用，输入检查不通过不花费、失败不自动重试。收费上限或服务端发布缺失时仍继续无费用工作，不宣称通过。
- 交付 ZIP/SHA256/manifest、安装助手、其他电脑操作单与包含实际测试/未验范围的验收报告，SPEC 最多标待验收。

## 执行记录

2026-10-18 最新用户授权：用户明确“部署吧”，允许本次必要的香港腾讯云 web + worker 配对发布和开关配置；试用短片不设平台积分限制，复用当前账户服务端免扣资格，不改变其他账户。用户同时授权使用指定原片、儿童图、婴儿服装图，在 WorkBuddy 中开始真实复刻；中国妈妈由专家经 Lampstage 自主生成。先审状态图，再单段端点/完整动作，再两段独立并行。所有平台扣退款与供应商成本分别记录；未知成本不得写零。此授权替代上文对本次生产发布和单次积分报价的待授权说明，不包含 schema/migrate、commit/push、无关部署或无限付费重试。新素材清单与哈希在 `.codex-tmp/workbuddy-real-replication-20261018/requested-inputs.json`；新项目由 WorkBuddy 在用户已选择的“网站制作”工作区创建。没有读取或复制任何凭据值，没有访问受限 Hypit 实现。

2026-10-18：已确认上述用户范围并开始实施；历史分享机制/安装调查在 `.codex-tmp/workbuddy-hypit-installation-20261018/`。用于复刻目的触碰受限 Hypit 实现：否。此时尚未代码实现、生产发布或新生成。

2026-10-18 实施更新：新增独立试用专家0.1.1（14文件ZIP、首次安装.cmd、独立运行时准备、20个MCP工具、制作技能与记录模板），平台单次video-calls/事务扣退款、旧流程隔离、账户额度安全投射及恢复。没有改旧0.11.4专家，不含Hypit实现或node_modules。源码/ZIP/清单逐字节一致，冻结ZIP SHA256 `057d0717d3b532c74dc7e73674fa61d5815bd49ddd9b8cf9fb07717d73a5c29a`。

验证：客户端/安装/媒体29/29；打包边界9/9；TypeScript exit0；完整video:test主套件297项275通过/22跳过/0失败，adapter13/13。独立审查发现和修复了worker停领readiness、孤儿租约、退款重入、Windows路径、DNS固定下载与失败渲染残留。执行日志 `.codex-tmp/workbuddy-local-trial-20261018/`，详细记录 `工作过程与验收记录.md`。

原生：官方expert-manager init/validate/register安装，用户在真实原生密码表单配置；WorkBuddy实际运行Hypit抽帧、4秒动作引导、334帧带音往返合成。0.1.0额外shell访问被安全策略拒绝后仍换MCP核验，不认可其流程全通过；0.1.1收紧遇拒绝立即停的规则。用户随后亲自选择已有“网站制作”工作区；0.1.1新会话实际runtime返回expert_version=0.1.1、Node22.22.2/Hypit0.2.17、认证只读成功。未重试被拒素材，完整播放/音轨内容、真实复刻、单段/双段并行尚未验。

平台与限制：线上单次路由只读探测404，未部署；新模型生成0次、上传0次，不把WorkBuddy自身对话积分或历史6个active任务算成本轮Lampstage费用。供应商成本unknown，平台真实扣退款未验。发布清单、34文件后端审阅快照、其他电脑安装步骤已准备；需用户明确发布授权和单次短片平台积分报价。既有免扣模式未改，未commit/push/部署/migrate/读取凭据。用于复刻目的触碰受限Hypit实现：否。

补充验证进行中：使用已安装的Windows PostgreSQL18.4 native做本机隔离事务测试，不读现有DB URL、不用生产库、不新增依赖、不改应用Prisma schema、不跑migrate。因native不支持中文运行路径，允许本次必要数据库临时数据位于`C:/Users/boss0/AppData/Local/Temp/lampstage-video-call-pg-20261018-<UUID>`新建ASCII目录，报告/日志回存.codex-tmp，不做SUBST/系统设置变更。首次极简环境触发initdb原生0xC0000409，随后--show诊断确认缺Windows公开命令环境，构造固定COMSPEC/System32等值后再测；结果另追加，不先宣称通过。

隔离PostgreSQL最终结果：7/7事务场景通过（TAP含父测试8pass/0fail），覆盖8客户端同键只扣一次、异输入冲突、不足余额无job/ledger、job创建失败扣款回滚、双退款一次、退款事务回滚后恢复、internal_test实际0。测试服务127.0.0.1:58474/PID25924正常stop，端口关闭，密码临时文件已移除；未验证真实HTTP/供应商端到端。两个停用测试目录合计约256.66MiB，自动审批对删除仅返回`blocked by policy`，未改通道或再次删除，残留路径/元数据见`video-call-postgres-residue.json`。状态“待验收”指本地开发交付，不代表平台已发布或真实复刻计费已通过。

2026-10-18 本轮交付：按最新用户授权完成服务端 `20261018-workbuddy-trial-01` 发布（web/worker同固定镜像098ec938…、382应用路径核验无差异、db/edge不动、无迁移/配置文件更改/业务变更）；当前账户internal_test/quote0只读验证通过。完整回执在 `.codex-tmp/workbuddy-real-replication-20261018/release/production-result.json`。免扣cap0、标准用户隔离、已有回执安全resume恢复均测试/复审通过；视频306项283pass/23skip/0fail，adapter13pass，客户端31pass，打包9pass，typecheck0。

可分享专家0.1.2 ZIP/manifest/SHA256及新版其他电脑安装说明已交付，ZIP45924字节、14文件，SHA256 `a555e2a08e97b80b8663a80b0079ac6f59e1db1c0a8bc39166d60d6af226b14e`。官方validate/register升级完成；原生卡片与runtime返回0.1.2/Node22.22.2/Hypit0.2.17。两次经验落实为通用目标差异、完整动作、参考用途和分层审阅规则，不固定案例参数。

真实复刻：WorkBuddy0.1.1在新项目成功免费导入和动作分析；0.1.2新会话随后目录列举遭宿主 `Sandbox未返回具体资源/Do NOT retry…` 拒绝，立即停该项目，未换MCP/其他shell/搬目录访问，用户原生解除拒绝前不续做。真实上传/图片/视频生成均0，不能宣称端点/完整动作/两段并行/费用验收完成；已用异步问题请求用户检查正常宿主入口。详细过程和未验项见 `.codex-tmp/workbuddy-real-replication-20261018/部署与真实任务工作记录.md`。本状态指开发与部署待验收，素材生成仍阻断待续；用于复刻目的触碰受限Hypit实现：否。
