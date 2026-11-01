[待验收]

最终04已按本卡执行并由01接受，精确结果见[最终实证](reports/coordination-20261025/B07-final-linux-acceptance-20261026.md)。下方保留逐阶段授权及历史规格，不把早期pending当当前状态。


## 01阶段B限定执行补充（2026-10-26，用户授权未上线网站直接测试）

已通过既有严格SSH主机信任通道确认服务器Ubuntu22.04/Linux amd64、Docker29.9/buildx0.38/BuildKit0.34。当前web/worker仍运行旧版本；本阶段不替换它们，不使用其环境、数据库或卷。无需再修本机Docker。

01执行唯一远程目录`/var/tmp/lampstage-b07-20261026-01`，固定context仍为round11-B07/context-01，manifest `a7548ba2ea3348cd0c663656af8b839ab76f7ff4ad4f1b12321fab2b7501a731`，357传输文件=354 payload+manifest/owner/status。官方无tag基础归档SHA `844c0e39c3dce2b39ac1fd6f107d5d283f6d03698f649f8ac582da7490f48ec9`，先复核再载入，核config ID `58a96d9752cfedf3c4fcfcbe2dabbad725c147f7003caa9f7899a3f414ada3fc`，平台/RootFS也须核对。原node tag不存在时才附加，不覆盖未知tag。

唯一构建tag `lampstage-formal-review:b07-20261026-01`，禁止push或改Compose。现有构建器明确支持`--resource`；本次RUN内存上限768MiB、禁止额外swap，CPU quota50000/period100000。若资源限制不受后端支持则停下，不无约束重试；若OOM或低内存失败准确保留，不停站/开swap/改宿主依赖以强行通过。仅镜像层允许原卡的官方apt/npm/Prisma依赖安装，原Dockerfile与lock不变。构建完成仍须原卡逐层及installed检查，不得提前称镜像验收完成。
# B07：固定正式stage的Linux构建与镜像静态验收

用户长任务要求正式构建实证。B05只证明输入和Windows局部类型检查；本卡在01确认B09基础image后，才明确允许现有Dockerfile的Debian/锁定npm/Prisma依赖安装和完整Next构建。安装只发生于本批隔离镜像层，不修改宿主node_modules、软件、用户配置或生产。未派发前不执行本卡。

## 已核输入与必要有限增量

基线为 `.codex-tmp/round08-B05/context-02`，manifest SHA `fde69e9fa46ee97fe3471371fcf7fa0be0f8ef8f232471939b566b16fcde8742`。01本轮复算353项source：351项与当前相同，仅已接受C09两说明页更新。developers最终SHA `00cad6e0b2dfe7b3237f2182321bc7583dcbcae1c4c8ce5ffa289d89820853fe`，help最终SHA `0b9ce1599b049d3d0d9adf326d7c765120a1e379b9e519fec73e08d4ea54da4b`；新stage需包含这两页，不回退。

01另检查固定lock的580个resolved URL：452个registry.npmjs.org、128个registry.npmmirror.com，全部HTTPS且无userinfo。既有依赖版本和integrity不变，但原准备范围只授权官方npm来源。[npm官方配置](https://docs.npmjs.com/cli/v11/using-npm/config/#replace-registry-host)支持将指定旧host替换为当前registry。

因此派发后只允许修改 `infra/tencent/Dockerfile.formal`，为镜像内npm增加明确 `NPM_CONFIG_REGISTRY=https://registry.npmjs.org/` 与 `NPM_CONFIG_REPLACE_REGISTRY_HOST=registry.npmmirror.com`（或等价限定本次npm ci的配置），不得改package/lock、版本/integrity或宿主npm配置。先以基础image实际npm版本核其支持；不支持就报告。禁止凭此重解析或更新依赖，不能关闭integrity/TLS。

用已接受stage工具生成新 `.codex-tmp/round11-B07/context-<唯一号>`，保持B05和所有旧候选原样。新stage相对基线只能是这两已接受说明页、上述Dockerfile配置及由此正常派生的控制材料；其他实际差异须列出给01核定。policy/工具/业务不扩大，不复制仓库根。记录完整source/payload/派生SHA，再运行已有stage与self校验，正式图/类型基线不能退回移动源或宿主.next。

## 构建与检查

- 唯一tag由本卡派发时01明确，禁止覆盖旧image。使用新stage根的Dockerfile和context，`--pull=false`；不能运行旧compose、旧Dockerfile或从仓库根build。保存原始构建日志、退出码、实际base ID/digest、Docker/Node/npm版本和耗时。
- 允许Dockerfile既有apt步骤从官方Debian签名仓库取得ffmpeg/ca-certificates及其必要系统依赖，允许npm ci只按锁定内容从官方npm取得包，Prisma官方引擎下载。所有下载正常TLS/签名/integrity校验，不加token/build secrets、镜像站、代理或证书变更；不安装宿主工具。
- 构建上下文无真实.env、数据库URL、供应商/邮件/存储凭据。构建不连接任何已有数据库或真实服务；若缺环境/网络/第一方代码报错，保留准确诊断交01定下一步，不自动关闭类型/图检查或塞入假生产凭据。
- 完整执行Linux npm安装、Prisma generate及Next build；Windows类型检查不能替代。核lock/package/source前后原字节。编译生成.next/Prisma/client属于本批镜像内输出，单列真实清单与身份。
- 成功后有限inspect Image ID/RepoTags/RootFS，导出本批唯一image至新证据目录。逐层检查路径与允许输入/生成产物/依赖范围；不得只看最终层。若出现受限Hypit包路径，只记录命中并停止，不打开其源码。禁止原研究执行器、个人配置、主机环境/运行输出或未选源进入任一层。
- 可启动一次该image的 `--network none`、无宿主挂载、无Docker socket的纯Node静态自检容器，执行已验check-formal-stage的installed模式。记录实际退出并停止。此项不能称Web/worker启动通过。

Web/worker+隔离合成数据库的实际启动另卡，不在本卡偷偷启动生产worker或沿用DATABASE_URL。不得迁移现有库、部署、push、付费生成或操作WorkBuddy。构建通过也仍是candidate-not-release，资源来源/分发资格另验。

报告 `tasks/reports/coordination-20261025/B07-linux-formal-build.md`，包含真实完整构建/每层及installed自检结果或精确阻塞、源差异与最终哈希、容器清理与未验启动项。若发现必须修改业务/构建工具，先列最小缺陷证据给01，不为绿灯放宽门禁。

## 01阶段A：基础镜像阻塞期间可独立完成的输入更新

2026-10-26，B09网络阻塞保留，现单独授权03只执行“已核输入与必要有限增量”的本地源码/新stage部分：修改infra/tencent/Dockerfile.formal中两个明确npm官方registry配置，纳入已接受C09两说明页生成新的正式上下文，运行现有纯Node阶段完整性/图检查并记录源、payload和控制材料差异。不要求此时通过尚不可运行的镜像内npm版本验证；该项明确pending，与Linux build/install一起保留。

本阶段不执行网络下载、Docker命令、容器、apt/npm安装、Prisma生成、Next build、worker或任何数据库；不重试B06/B09，不更换基础镜像，不改锁文件、业务或stage工具，不读取凭据/个人配置。03已交付B05的工具和固定context保持原样。先核新stage全部差异恰好符合本卡，出现额外差异先报01。

交同名B07报告，标题/结论明确“阶段A输入完成，Linux构建未执行”；不能以新stage完整性成功写成正式镜像通过。阶段B镜像内实际构建仍需01确认基础镜像后另发，不因这次派单提前触发。


## 01阶段B第二次构建窗口（2026-10-26，用户明确批准）

用户明确答复“允许，构建后恢复原 worker”。本窗口仅允许临时优雅停止固定空闲 worker `436bf51ddcfd6c5b80fdec3eefdcacd24772278758c5fb494648d4c2d31c959e`，恢复同一容器及原 image；web、db、edge 不停止、不替换。停前和停后复核队列、有效租约和许可计数，非空不构建。沿用354项已核固定context和原基础镜像，唯一新tag `lampstage-formal-review:b07-20261026-02`，新证据目录 `/var/tmp/lampstage-b07-20261026-02`。内存2GiB、禁止swap、CPU1，独立cgroup parent `/lampstage-b07-20261026-02`。不安装宿主依赖、不改数据库、不部署候选。

停止命令须终结且容器已退出才构建。45秒只取消构建意图，继续追踪优雅停止及恢复，不强杀worker。构建CLI终结、独立cgroup空且低残留、可用内存足够后恢复；原容器连续30秒同一次启动运行才确认恢复。恢复控制不依赖日志写盘成功。控制器独立于SSH会话；主机故障/SIGKILL不承诺finally执行，主线程持续观察并承担恢复检查。

先前cgroup探针真实证明独立父组下资源限制生效，SIGINT取消后父组populated0；本地故障模拟不代替本次实际恢复验收。具体脚本需通过独立复核再解除入口禁用。其余逐层、installed与后续隔离runtime门槛不变。


## 03构建输入最小修正（第二次真实构建后）

02在完成编译后明确报唯一ESLint error：production-transport.ts timer never reassigned/prefer-const；原worker已真实恢复同ID/image且连续30秒稳定。01批准仅将该函数timer声明拆为const，不改超时/取消逻辑，不跳过lint/types。单文件next lint已退出0。新context-02由原stage工具新建，354payload，manifest `2ba6796e3075217afceaa28fd5f8e322cd056324e8ab6a9054897352349db95c`；353源与context-01相比仅此一文件变化，锁/政策/Dockerfile不变。

继续既有用户已批准临时窗口，tag `lampstage-formal-review:b07-20261026-03`，输入目录 `/var/tmp/lampstage-b07-input-20261026-03`，执行证据 `/var/tmp/lampstage-b07-20261026-03`。同样资源/停止/恢复边界。实际02发现空cgroup可留可回收file/slab缓存，不能用memory.current<64MiB当执行器释放条件。新控制器用父populated0/anon0/shmem0证明执行器及匿名内存结束，仍单独以MemAvailable门禁恢复，避免缓存造成无限等待；该修正留证并独立复核。旧context/02日志/私审专家ZIP保持原字节。


## 04固定候选：正式worker信号修正

03完整构建/逐层/installed已过，但B10在真实暂停worker停止后发现两条自身心跳未删除。03结果保留为runtime未过，不能成为最终接受镜像。01批准仅改apps/web/scripts/check-formal-stage.mjs的FORMAL_SCRIPTS video:worker，在前置模式检查&&后增加exec，保留formal门禁且只影响生成的Linux正式package，不改源package/锁/worker业务。该最小改动通过63项stage回归，并由独立reviewer核固定字节；同03镜像的临时容器overlay诊断证实，npm→tsx→worker不再夹sh，SIGTERM停止exit0且heartbeat_count_after_stop=0。诊断不是最终候选。

新context-03 manifest `e40e130321d4da6ff835f6d0b628af9ed3d7903a52f65dd369187ef5be6db3e4`，353源仅check-formal-stage.mjs相对context-02不同，354payload已远程逐项SHA/size核验。唯一tag `lampstage-formal-review:b07-20261026-04`，输入/执行目录相应04，控制器仅批次路径/manifest身份替换03已审字节。既有用户临时worker窗口授权持续适用于这一必要修复复验；同样空闲队列/2GiB/1CPU/swap0/原容器恢复门禁。04仍需完整构建、每层、installed及正式同镜像B10复验；不把旧03通过项拼成04未运行结果。

## 最终执行记录（2026-10-26）

实际最终证据及身份、恢复/回收、失败保留、已知限制见上述最终报告。候选未部署，53来源仍pending，真实宿主及付费效果未验，依赖安全告警保留。未触碰Hypit受限源码，未安装宿主依赖或修改真实数据库。无需用户追加批准本轮已授权测试。
