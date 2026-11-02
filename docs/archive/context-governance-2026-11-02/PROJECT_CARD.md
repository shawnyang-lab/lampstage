# PROJECT CARD: Lampstage · 创境

阅读入口：[易读主PRD](docs/product/2026-10-21-lampstage-platform-prd.md)讲产品目标与验收；[SPEC导航](tasks/README.md)讲任务对应关系与执行范围；[TASKS](TASKS.md)记录进度。主PRD沿用原路径，整理前原文已单独归档。

## 当前产品定义（2026-10-25：参考复刻、快速复用与自主带货创作）

**Lampstage的核心商业能力是：复刻参考视频并按要求调整人物、场景和产品；同一参考片下一次换素材时复用已有分析与方案、快速制作；也能只根据某款产品自主策划并制作带货视频，以爆款传播与成交为目标。** 现有WorkBuddy专家负责理解、规划、制作与修改；网站、API、图片准备、账号/Key、号池、计费及运维围绕该能力服务。现有专家本身的制作优化是核心工作，不是新专家定制/生成器产品。

用户已澄清CR10优先指同片重复使用，减少再次分析；新参考片适应能力仍保留。CR11新增产品自主带货创作，须完成创意到成片的全流程，传播与转化用实际数据评价。[补充规格](tasks/2026-10-25-reuse-and-product-creation-spec.md)目前为设计草案，不代表两项能力已实现或可以保证产生爆款。

用户已确认名称为 **Hypit 能力再造工程**；此前“APIFY”为口述误差，名称疑问已关闭。

用户进一步明确商用前提：**做自己的skill，正式运行不能使用Hypit**；专家端和平台执行端都必须满足，不能只是把调用隐藏到服务器。来源未核清的实现不进入商用交付。我继续负责全项目统筹，Codex负责开发，WorkBuddy主要负责专家安装上线与实际功能测试。

商用是已确认目标，**尚未达到可对外稳定交付的验收状态**：10-25再造候选0.11.5-vrd-dev有本地验证，但WorkBuddy更新受阻；一次真实API试片缺动作被拒收；人物/场景/产品受控修改及新片泛化尚未整体验收。Lampstage侧单次直连工厂离线完成并默认关闭，两条证据不能互相替代。

正式要求及验收草案见[平台PRD §0](docs/product/2026-10-21-lampstage-platform-prd.md)，最新状态见[核心能力盘点](tasks/2026-10-25-commercial-replication-status.md)。下方较早定位和历史暂停不覆盖本段最新产品目标；本次未授权部署、付费或自动恢复旧任务。

## 2026-10-25：全项目统筹接管

新的全项目入口为「Lampstage｜全项目统筹」。[项目文档索引](项目文档索引.md)顶部维护全局证据矩阵，[TASKS](TASKS.md)顶部维护优先级与PRD/SPEC缺口，[DECISIONS](DECISIONS.md)记录决定与待讨论问题。[接管记录](tasks/2026-10-25-global-takeover.md)注明证据来源和本轮边界。旧日期的暂停、部署及任务结论仅用于其对应范围，不覆盖后续授权或当前全项目状态。本轮只整理文档，未进行生产、付费或代码操作。

> **部署状态更正（2026-10-21）**：网站已迁至**腾讯云香港**（用户告知）。当日实测 `https://lampstage.com/api/v1/health` 返回 200，database／api_keys = ready。下文及 `docs/deployment/2026-10-13-expert-readiness-review.md` 中「广州地域、未备案被拦截、公网不可用」为迁移前状态，已过时；公网 API 可用不等于 Expert 会话与真实素材链路已验收。API Key 管理已本地实现并待验收，见 [tasks/2026-10-21-api-key-management.md](tasks/2026-10-21-api-key-management.md)。

## 当前进度补充（2026-10-20，按已保存文档核对）

统一入口：[项目文档索引](项目文档索引.md)。本次只整理文档，功能开发、视频制作及自动跟进继续暂停；没有重新验收生产或外部能力。

- **桌面开发交接**：2026-10-20 交接包和私有资料仓库已保存，任务待验收；完整真实桌面/模型联调、正式商家登录、图片业务和产品安装包仍未完成。见[接手说明](output/handoff/发给接手开发人员的说明-2026-10-20.md)。
- **视频专项交接**：另有第一方代码、协议、模拟测试和缺口矩阵；缺真实供应商配置，不能称真实生成链已复原。见[专项入口](output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/README.md)。
- **WorkBuddy 本地试用路线**：本地制作/后期，Lampstage 提供 API、鉴权与计费；0.1.7 试用专家已在本机实核版本和认证（2026-10-19）。官方 Hypit 运行时和许可分别安装，不在共享专家包内；这条路线与下面的平台 Worker/Creative 路线区分，见[版本及安装导航](workbuddy-expert/releases/README.md)。
- **本次粉花童装复刻**：v003 已完成 9 图、3 短片，目标视频仍因动作缺段和商品偏差拒收，无合格整片；R18 结束后已暂停。见[视频终审索引](docs/workbuddy-video-replication/README.md)。

以下 2026-10-13 产品定义继续解释平台定位；其中部署可用性和 Worker 描述是当日核对范围，不覆盖上方较新的分支状态。下方更早快照也不作为实时状态。

## 当前产品定义（2026-10-13 核对）

**Lampstage 当前是以 WorkBuddy Creative Expert 为主要使用入口的 AI 内容创作与电商工作流 API 平台。** 服务范围包括素材理解、图片创作、参考视频复刻、电商标题／卖点／关键词／本地化文案，以及素材和任务管理。不要再用早期灯具场景图工具的定位定义当前产品。

- **网站**：注册登录、个人 API Key、开发者文档和连接器接入说明。当前导航以开发者、API 密钥、接入流程、帮助为主。
- **WorkBuddy Expert**：理解用户意图和素材、确认事实与输出要求、组织创作流程。产品理解和电商文案属于 Expert 技能，不是独立的网站文案编辑页面或服务器文案端点。
- **Lampstage 后端**：通过 `/api/mcp` 和 `/api/v1` 提供鉴权、素材上传、图片任务、视频项目及准备／渲染、任务查询和结果下载；视频由持久化 Worker 执行。
- **当前使用路径**：网站创建个人密钥 → 绑定 WorkBuddy 连接器 → 在 Creative Expert 中提交素材和需求 → 跟踪任务并取得结果。
- **旧入口**：`/workspace`、`/video-workspace`、`/cases` 跳转 `/developers`；`/my`、`/credits` 跳转 `/account`。不要再指导用户从网页生成工作台上传灯具图。
- **兼容边界**：数据库及图像管道仍有灯具字段和历史提示词适配器；它们不代表产品限定品类。通用方向与各类素材的实际效果验收要分开记录。
- **部署与验收**：腾讯云部署由 WorkBuddy 执行，当前部署记录见 `docs/deployment/2026-10-13-cvm-deploy-verification.md`。基础接口验收、Expert 实际连接、真实图片／视频任务效果是不同层次，不能互相替代。
- **同日后续可用性复核**：用户确认域名没有 ICP 备案号；绕过本机代理仍取得腾讯云 HTTP 拦截页，HTTPS 连接重置，公网 Expert 当前不可用。另确认 MCP 本地文件上传缺口、参考视频 15 秒上限及单产品图参考契约。以 `docs/deployment/2026-10-13-expert-readiness-review.md` 的新证据覆盖此前「部署完成即可试用」的判断。

依据：`README.md` 的 2026-10-11 入口调整；当前 `apps/web/app/page.tsx`、`apps/web/app/help/page.tsx`、旧入口重定向代码；`workbuddy-expert/lampstage-creative-expert/agents/lampstage-creative-expert.md`、五项 Skills、`apps/web/lib/mcp-tools.ts`。本轮也成功读取了公网首页，与上述产品定位一致。

## 以下为 2026-10-07 历史快照

以下旧定位、技术环境和进度保留用于追溯；理解当前产品时，以上方当前定义和最新代码为准。

Last updated: 2026-10-07

## 项目定位

面向跨境电商卖家的商品场景图生成工具，优先灯具／家居。客户上传自己的产品，网站生成适合该商品的场景图；新增参考视频＋商品图的商品视频内测实现，采用 RunningHub H3 账号 01，图片沿用原工具。网站主体在 lamp-saas-mvp/，应用在 apps/web/。

## 当前阶段

**已上线产品，正在收敛稳定性与出图质量，准备小范围卖家内测。** 用户已确认本轮方向为“稳定出图与用户内测”。

- 官网 https://lampstage.com，本次公开首页请求 HTTP 200；业务功能未做生产实测。
- GitHub boss007jie-ui/lampstage，主分支 master。
- 本地和 GitHub HEAD 为 bf1c3a0，2026-06-24 的 C17；最近主分支 CI success。
- 盘点时本地已有代码改动和场景库/质检/cron 等未跟踪文件；本轮全站改版已叠加在本地，原有改动保留，尚未进入远端主分支。
- 全站改版后新增本地视频 schema／迁移草案并生成 Prisma client，未执行真实 migrate／收费生成；类型、Lint、Next 构建与 31 项视频测试通过。匿名 UI 已检查，登录后和真实商品出片待验。
- 生产部署 SHA、当前生成成功率、用户、营收、单图成本尚未核实。

## 技术与功能

Next.js 14.2.35、React 18、TypeScript、Tailwind、Prisma/PostgreSQL（Supabase）、Cloudflare R2、Resend、yunwu.ai/DeepSeek、虎皮椒支付、Vercel。

已有邮箱认证、上传/档案识别、场景规划、按张生成与额度、充值、作品/下载、管理后台。C26/C27 本地增加双图种子库、空房间质检、库存后台与每周补图；本次未确认生产部署与完整效果验收。

## 关键问题

1. C28-v2 的 16 张图在 6 月 30 日全部 AggregateError，C29 无完成记录；先重新复现。
2. 历史单图主路径与后来本地双图存在方向变化，默认方法由新的公平 A/B 决定。
3. 静态风险：事务内外部生图、部分失败额度结算、旧规划复用、planner 文案覆盖。内测前验证/修复。
4. 任务标签混用本地实现/发布/验收，不能据标签计算完成率。
5. 47 个脚本有旧 hermes 路径；密钥依赖与工作区整理另开任务。

## 推进依据

- 详细计划：docs/superpowers/plans/2026-10-06-lampstage-project-roadmap.md
- 任务与交接：TASKS.md、HANDOFF.md
- 决策和历史：DECISIONS.md、tasks/。历史报告是当时快照。

## 跨境商家全站改版（2026-10-07）

用户要求研究商业必要性并优化全站，最新明确核心为跨境卖家上传自己的产品生成场景图。首页以灯光、空间氛围和场景直观展示为主；示例不代表固定服务商品。撤回原图对照统领首页的推荐，将对照放在案例详情与生成结果。未来视频不作为现有功能展示。商业需求仍需针对跨境卖家验证。

- 需求调研：docs/research/2026-10-07-domestic-lamp-merchant-demand.md。
- 最新定位修正：docs/research/2026-10-07-crossborder-positioning-correction.md；原国内交付方案属于旧假设。
- 当前页面审查及截图：docs/design-audit/2026-10-07/README.md。
- 初版视觉归档：docs/design-concepts/2026-10-07/README.md；修订候选：docs/design-concepts/2026-10-07-scene-first/README.md，用户已选新版 2，全站本地实现与 UI 验收完成。
- 全站规格：docs/superpowers/specs/2026-10-07-lampstage-merchant-redesign-design.md。
- 实现与验收：docs/implementation/2026-10-07-scene-gallery-redesign.md、design-qa.md；预览 http://127.0.0.1:3000。首页场景图为本轮新生成展示素材，不是客户上传生成的验收证据。
- 当前本地数据库连接不可用，真实上传、生图、扣费与付款仍待验证；未改价格、付费生成或部署。

