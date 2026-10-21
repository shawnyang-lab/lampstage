[待验收] 视频生成工作流专项交接至 macOS Harness

## 用户范围与唯一负责人

2026-10-20用户要求补交原仓库实际视频源码、依赖、真实工作流配置与接口契约、样例/无密钥测试、缺口说明，并上传GitHub。接收方已有账号/凭据/队列/费用预留/产物/FFmpeg，交付不需要Lampstage桌面。此次只整理原实现及独立交接演示/适配说明，不补写缺失生产能力，不运行生产服务或真实付费生成，不恢复整个项目与自动跟进。

主线程负责关键判断、文件允许清单、所有测试、打包和GitHub最终核对。独立只读审计实际spawn参数：workflow为`gpt-6-astra/high/fork_turns=none`，dependency与test各为`gpt-6-sol/medium/fork_turns=none`。只写各自新审计文件，不执行数据库或全局检查。

## 精确新增范围

- 本任务文件；`.codex-tmp/video-handoff-2026-10-20/`中的审计、构建/核对脚本与日志。
- `output/video-handoff-2026-10-20/`中的独立源码资料目录、README、流程/契约/缺口/来源说明、仅用于本地验证的明确模拟样例、精简package与锁文件、测试结果、清单和ZIP。
- 交接只复制原`apps/web/lib/video/`及实际第一方依赖、相关worker/配置脚本、schema/迁移参考、W1/W2测试及被其引用的必要规格。所有原文件保持原字节，并在清单记录原路径及SHA。可移植入口与Lampstage参考实现分开标注。桌面/Windows凭据、node_modules、缓存、生产库、会话、用户私有素材和受限第三方实现不入包。
- 用户明确授权上传GitHub：只在本批独立快照目录commit/push，目标独立私有仓库`boss007jie-ui/lampstage-video-handoff-2026-10-20`；不提交/推送原业务仓库、不改原公开仓库、不发布网站。发布附件明确为开发交接资料，不能称商家产品发行。

## 验收与安全边界

1. 核对实际代码，逐阶段区分实现、历史验证、模拟和缺失。App ID与workflow ID不能混淆；真实节点、模型/自定义节点版本、权限、账单、导出JSON无法证明时明确缺失。禁止用测试映射代替真实可运行配置。
2. 提供实际接口的脱敏结构与成功/失败/超时/未知/过期样例，标清是否原始捕获或协议合成。所有提交未知只查询原任务；无taskId时不编造恢复或幂等能力。取消和费用按实际支持说明。
3. 在独立资料目录运行明确无密钥、无provider网络、无桌面、无生产DB的模拟测试。媒体样例只使用本批自造可交付素材；输出明确为模拟，不替代真实生成结果。必要FFmpeg探测/合成允许，但不安装或下载第三方二进制。不把Windows测试当macOS实跑。
4. 保留W1/W2和相关测试完整原件；隔离PG/Windows/旧Hypit依赖测试如不运行，准确列出。只对可移植范围给出可实际执行命令，保存真实输出与退出码。
5. 校验文件清单/来源commit/原工作树快照、许可、敏感内容排除、ZIP与GitHub提交及附件SHA。Git主提交不是未提交源码的完整出处，必须说明当前工作树快照并逐文件记录SHA。

不读取`.env`、真实密钥或凭据profile，不要求用户在聊天提供秘密，不调用真实worker，不启动生产服务，不改原业务源码/Prisma，不执行迁移。是否为复刻而读取Hypit受限源码：否。仅交付我方调用边界并解释缺少受限实现；不复制`vendor/hypit/packages/**`或`node_modules/@hypit/**`。缺失项逐条交付，无新增付费生成。

## 执行记录

已读仓库AGENTS、第三方告知、当前产品定义及视频W1/W2入口说明。初步发现新RunningHub后端`enabledModes=[]`、真实节点映射未验证，W2未接生产dispatcher；旧业务链仍有Hypit依赖。后续据实际代码和新测试完善，不预先宣称完整工作流可恢复。

### 实际交付与内容

- 独立目录`output/video-handoff-2026-10-20/Lampstage-video-workflow-handoff-2026-10-20/`，ZIP同目录父级，848,365字节、210个文件。148份原源码/规格文件逐文件SHA与当前原仓库一致，完整相对依赖328条、未解决0。原HEAD `d1200f16d35816ef2e5a5eef42f221d1586898c4`，明确它不覆盖未提交源码，以逐文件工作树SHA为准。
- 原`lib/video`45份TS及README、`lib/video-calls`六文件、实际第一方依赖、worker/config脚本、6个agent-video测试及其他相关测试、18份迁移结构参考、W1/W2/CORE-W2/总方案与视频规格均保留。没有业务DB数据、Electron、Windows凭据模块、安装依赖、缓存、真实媒体或Hypit受限实现。
- 新增README、5份详细说明、原代码依赖/工作流/测试审计、2份最终独立复审、真实配置缺口JSON、自有业务阶段JSON、脱敏协议结构与10个合成案例、自造4秒视频样例及实际记录、精简package/锁、许可证文本、来源与全载荷清单。真实App/节点/模型/custom node版本/工作流JSON/账号权限/账单缺失明确保留，未用fake配置补齐。
- 单次调用实际已接业务API/Worker，但仍调用sixRefRunner/Hypit；旧参考帧当前兼容入口为OpenLux Nano Banana2.1 HTTP alias，单独说明源码端点与两图inlineData顺序，无真实验证。新W1 mode空、W2未注册生产，不能据此声称去Hypit化完成或真实生成可还原。
- 通过agent-reach/Jina只读核对9个RunningHub官方页面，只确认通用协议：当前binary upload、fileName与download_url用途、上传链接一天TTL与未知生成结果TTL分开；没有读取私有App/账号配置或获取真实workflow图。

### 实际测试与限制

- 独立副本`node scripts/run-tests.mjs all`退出0：7文件80/80，失败/跳过0，5431.2494ms（顶层77含3子项，总数80，不叠加其他组）。无DB/桌面/真实网络；collector真实FFmpeg/ffprobe读取本批自造媒体。
- W1四文件严格`tsc -p tsconfig.protocol.json`退出0；不宣称完整应用typecheck通过。10个合成响应案例及图片request、取消unsupported、提交超时unknown三场景核对通过，单列不与80项累加。
- 本地样例最终实跑：新记录submit/query/download=1/1/1；同记录恢复=0/1/0。输出实际4秒、720×1280、H264/AAC。样例明确是假provider/节点与自造媒体，不是真实出片证据或生产并发gate实现。
- 仅Windows Node22.20.0/npm11.19.1现有直接版本依赖实跑。离线锁生成ENOTCACHED后，仅联网生成精简锁元数据成功；未做干净npm ci、未按精简锁安装完整传递图、未做macOS或本批Prisma generate。临时node_modules junction已验证后只解除该链接，未递归删除或改动原依赖；不入ZIP/Git。PG/原vendor回归未运行，Windows helper明确仅参考。
- W2历史manifest全部13个引用校验0差异；缺少其引用的部分历史日志如实列出。新旧记录不混加；原业务代码、断言、schema和原工作树Git状态前后一致。
- 最终敏感格式扫描未解决0；识别1处既有negative URL fixture（保留example.test域名的userinfo拒绝测试），窄范围说明后保留断言，未输出值。ZIP CRC及全部文件SHA、必要资料/链接/许可、148个原文件字节、node_modules/受保护路径排除检查通过。ZIP SHA256：`de739ddea09041640c6a2dda51f9961f7da6e4828b2c79e4be61ed022185ac65`。
- 独立复审指出direct/sixref流程、轮询与错误重试、模拟文件命名3处说明偏差，已修正；载荷清单待收尾项已生成核对。没有新增未经证实的P1/P2实施能力结论。

### GitHub与边界

- 已新建并确认私有仓库：https://github.com/boss007jie-ui/lampstage-video-handoff-2026-10-20 。独立提交`c17628a6166a62d1e2eccc1423dc91ce0a5bc270`，tree `2af635f4387886ca68d9992432bf89cdf1c1358e`；远程main、tree与210个文件核对一致。
- 开发交接预发布：https://github.com/boss007jie-ui/lampstage-video-handoff-2026-10-20/releases/tag/video-handoff-2026-10-20 。ZIP、SHA和verification三项附件大小与服务端SHA均与本地一致。原公开仓库和原桌面交接仓库均未改动；未在原业务仓库commit/push。
- 所有上传/测试结果分别保留于`.codex-tmp/video-handoff-2026-10-20/`和包内evidence，包外另有`GitHub上传记录-2026-10-20.json`。
- 本次未启动生产服务、PG、桌面或真实Worker，付费供应商调用0，无生产迁移/部署；未读取真实凭据，不在聊天索取密钥。是否为复刻而触碰Hypit受限源码：否。`lampstage-agent`仍PAUSED，整体功能开发未恢复。
- 交接资料与模拟验证可审阅；“完整真实工作流可还原生成”仍不能验收，真实配置、权限和模型版本需合法提供，逐项见包内docs/05。需要本次用户拍板的问题：无；不以未知配置为由启动新付费生成补证。

### 用户要求公开仓库（2026-10-20）

用户明确要求将刚交付的视频专项GitHub项目公开，并表示可能已手动公开。实时检查该专项仓库仍为PRIVATE，遂按此次明确授权仅将`boss007jie-ui/lampstage-video-handoff-2026-10-20`改为PUBLIC；操作退出0，随后读取visibility=PUBLIC。此前“私有”记录是当时状态，原样保留；未改变其他仓库、源码、附件或生产服务。没有扩大为付费调用、部署或恢复开发授权。
