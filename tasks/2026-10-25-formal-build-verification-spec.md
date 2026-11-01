[待执行｜本轮仅规格]
# 正式镜像的隔离构建与启动验证

日期：2026-10-25。归属03，依据[第三轮执行卡](2026-10-25-round03-dispatch.md)、[主PRD1.3](../docs/product/2026-10-21-lampstage-platform-prd.md) CR08、CR09及正式运行规则。

本轮没有执行Docker build、拉取镜像、安装依赖、启动容器或worker。本文给下一批可审查的步骤；开始实际操作仍需01明确派发镜像、容器、临时库和资源范围。不得用生产部署代替验证。

## 1. 当前已有证据与缺口

| 层级 | 已有 | 尚缺的验收证据 |
| --- | --- | --- |
| 源码运行图 | B02a正式worker和API入口的第一方图检查；第三轮真实PostgreSQL JSON/CAS与假transport回归 | 实际Linux构建后的模块解析、Next服务端产物及外部依赖包审查 |
| 构建输入 | `.dockerignore`排除vendor、历史worker、环境文件、node_modules和本地运行目录 | Docker实际采用的上下文清单与哈希、隐私数据/开发产物排除证明 |
| 依赖安装 | Dockerfile已删除Hypit全局安装和vendor npm ci | npm生命周期/原生依赖安装结果、依赖树、镜像每一层的文件清单 |
| 构建 | 本机TypeScript检查通过 | `npm ci`、Prisma generate、Next build在目标Linux镜像内的真实退出码 |
| 启动 | 模式检查与注入worker循环的离线行为证据 | 镜像内真实Web启动、错误模式拒绝、暂停worker心跳与退出行为 |
| 业务安全 | 独立临时PostgreSQL与假transport验证，不调用供应商 | 镜像内同一边界的复验；不据此证明真实凭据、媒体质量或生产就绪 |

源库中存在第一方历史适配代码。禁止进入镜像的是受限vendor包、旧worker入口及其可达运行依赖；不能把出现历史字符串本身当作违规，也不能把“没有字符串”当作依赖隔离证明。第三方运行包、Next构建产物和所有镜像层均需检查。

## 2. 环境、依赖和停止条件

- 使用专用本机Linux容器引擎及独立构建器；建议预留4 vCPU、8 GiB内存、20 GiB磁盘，属于准备建议，不是实测最低要求。记录实际版本、架构、可用空间与资源限制。
- 当前Dockerfile是`node:22-bookworm-slim`，会执行apt-get update/install、npm ci、Prisma generate及Next build。默认会需要网络/已有构建缓存；**本规格不把现有Dockerfile宣称为天然可完全离线构建**。
- 离线执行前，已获准的准备环境必须具备本地基础镜像、准确匹配的apt/npm安装层缓存、Prisma引擎与目标平台原生依赖；记录镜像ID/digest与缓存来源。不能临时下载以掩盖缺失。缺缓存导致`--network=none`失败就如实停止。
- 没有完整缓存时，01须另行授权仅访问批准的软件源的依赖准备批次，或另派离线构建材料设计。不能在本轮临时修改Dockerfile、lock或registry来通过。
- 当前FROM是可变tag；记录本地解析digest、`--pull=false`和最终image ID。要把FROM改为固定digest须另派准确文件范围，不在文档中伪称已经固定。
- 不挂载Docker socket进容器，不使用host network、生产volume、开发者主目录、真实`.env`或云凭据；构建不用secret mount或真实build arg。
- 日志只记录状态、版本、文件哈希、测试计数。不得保存未筛选的环境变量、连接串、完整docker inspect中的环境字段或凭据。

## 3. 冻结输入和离线构建

先确认D04及数据库报告中没有阻止验收的问题。镜像验证使用届时01接受的精确版本；第三轮冻结基线只供审查，不是发布批准。

1. 在`.codex-tmp/formal-image-<唯一批次>/context`建立新目录并写所有权标记。仅复制获准的`apps/web`第一方文件、`infra/tencent/Dockerfile`和根`.dockerignore`，生成路径、大小、SHA256清单。禁止整库打包后再删敏感文件。
2. 排除环境文件、vendor、node_modules、.git、.next、.codex-tmp、各私有媒体/运行目录、用户上传和日志。复制前检查符号链接/Windows reparse point；拒绝指向上下文外的链接。先列出允许文件清单，再复制；不读取被排除环境文件的内容。
3. 保留原Dockerfile与锁文件字节。检查图仍能覆盖所有API入口与正式worker；读不到依赖就失败，不通过删除测试或省略模块解决。
4. 保存上下文manifest、基础镜像ID和选定构建器信息。只读检查命令示例：

```powershell
docker version --format '{{.Client.Version}} {{.Server.Version}}'
docker image inspect node:22-bookworm-slim --format '{{.Id}} {{json .RepoDigests}}'
```

5. 后续获准执行时，从验证后的上下文运行下列命令。变量只能指向该批次已记录路径和独立tag；不用真实环境文件。命令输出落到该批次日志，立即保存退出码。

```powershell
docker build --network=none --pull=false --progress=plain --file $taskDockerfile --tag $taskImageTag $taskContext
docker image inspect $taskImageTag --format '{{.Id}}'
```

`--network=none`约束RUN阶段；基础镜像是否本地存在还要通过上一条检查及构建器设置确认。不能先删除缓存再期待离线npm ci成功。若安装层来自缓存，报告明确写“复用已记录安装层”；只有实际发生并成功的步骤才记为本次执行。

构建须看到模式/图检查、Prisma generate及Next build正常结束。不能以退出0代替构建步骤核对。记录失败阶段并保留完整原始输出；不得为了过构建把模式改成legacy-test。

## 4. 镜像文件、依赖与每层检查

在新建的临时容器中执行，只运行只读命令，使用`--network=none`、`--cap-drop=ALL`与`--security-opt=no-new-privileges`。给容器添加本批唯一owner标签，记录返回的完整容器ID。

```powershell
docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --entrypoint node $taskImageTag scripts/check-video-execution-mode.mjs --graph
docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --entrypoint npm $taskImageTag ls --all --json
docker run --rm --network=none --cap-drop=ALL --security-opt=no-new-privileges --entrypoint npm $taskImageTag ls --global --all --json
docker image save --output $taskImageArchive $taskImageTag
```

应检查并保存以下独立结果：

- `/app/apps/web/vendor`和`/app/apps/web/scripts/video-worker-legacy.ts`均不存在；所有层tar清单中也不存在，不接受后一层删除来掩盖曾复制。
- 全局/本地依赖树没有`@hypit/*`或Hypit安装包；npm ls若因peer依赖返回非0，单独诊断，不能直接写通过。
- 图检查输出与冻结源码图相符；Next `.next/server`产物、运行追踪文件和所有公开API的bundle依赖中不存在可执行旧runner链。追踪到外部包时核对其已安装版本和包清单。
- `package.json`正式start/worker入口仍先检查formal；不能由环境覆盖或另一个正式入口绕过。
- 无真实环境/上传/私有媒体、无npm认证文件。只判断文件是否出现，不展开秘密内容；若发现异常，停止分发并记录不含内容的路径。
- `docker image save`归档只列manifest与层文件，检查tar路径绝对路径和`..`后再决定是否提取；不直接解压不受信任归档到工作树。
- 保存最终image ID、层digest、各检查器版本与退出码。单独运行图检查不等于每层检查完成。

镜像中仍有第一方历史模块时，准确区分“保留历史源码”和“能被正式入口执行”。若产品要求连第一方历史源码也全部移除，应另派COPY白名单/构建分层工作，不在此批静默扩大定义。

## 5. 无数据库、无外网的启动负例与Web最小烟测

模式负例可直接运行镜像；Dockerfile已设置formal，验证缺失时必须显式清空变量，不能仅省略`-e`。

```powershell
docker run --rm --network=none -e VIDEO_EXECUTION_MODE= --entrypoint npm $taskImageTag run start
docker run --rm --network=none -e VIDEO_EXECUTION_MODE=legacy-test --entrypoint npm $taskImageTag run video:worker
docker run --rm --network=none -e VIDEO_EXECUTION_MODE=invalid --entrypoint npm $taskImageTag run start
```

均应非0并在配置/数据库/旧执行模块加载前拒绝；不只核对错误文案，还检查没有服务监听、DB连接和旧程序进程。`NODE_ENV=test`也不应让正式脚本接受legacy-test。

Web正例使用formal、付费关闭、worker暂停、合成不可达数据库地址；容器只在自己的network namespace监听，不发布主机端口：

```powershell
docker run --detach --name $taskWebContainer --label $taskOwnerLabel --network=none --cap-drop=ALL --security-opt=no-new-privileges -e VIDEO_EXECUTION_MODE=formal -e VIDEO_PAID_GENERATION_ENABLED=false -e VIDEO_WORKER_PAUSED=true -e DATABASE_URL=postgresql://disabled@127.0.0.1:1/disabled $taskImageTag
docker exec $taskWebContainer node -e "fetch('http://127.0.0.1:3000/api/v1/capabilities').then(async r=>{const b=await r.json();if(r.status!==200||b.capabilities.find(x=>x.id==='video.replicate')?.status!=='unavailable')process.exit(1);console.log('formal capabilities checked')})"
docker exec $taskWebContainer node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(async r=>{const b=await r.json();if(r.status!==503||b.status!=='degraded')process.exit(1);console.log('unconfigured database stays degraded')})"
```

正式Web可以启动并返回明确降级；health不应在无数据库时伪报ready。capabilities为公开静态发现，不能验证用户Key或供应商配置。无认证旧POST应401，但这不证明已认证旧入口门禁，后者仍需专门账户夹具或镜像内边界测试。

## 6. 带一次性数据库的worker正例：需后续单列授权

这一层不是本轮已有数据库测试的自动延伸。实际执行卡必须列出数据库镜像digest、现有迁移范围、合成账户夹具及清理范围。

建议步骤：

1. 新建带owner标签的Docker internal network，仅供本批数据库和待验镜像使用，不连接默认bridge或外网。不发布数据库端口，不挂载现有volume。
2. 使用已在本地且校验过digest的PostgreSQL镜像。创建唯一命名空库与新临时volume；一次性网络可使用明确标为测试用途的本机信任认证，或在临时secret文件内生成随机密码。不得使用环境中已有连接信息，不输出密码/连接串。
3. 在运行迁移前通过连接内的`current_database()`、空表清单及本批容器ID核验目标，只将既有迁移应用到这个新库。关闭数据库端口发布和所有供应商网络；不执行生产迁移脚本或compose启动。
4. 插入合成User/VideoAsset/VideoJob/VideoWorker所需数据；覆盖旧/缺backend/非法backend/direct混合、超期租约、终态输出。供应商账号全部禁用或无凭据；记录任务/账本/permit完整前快照。
5. 正式worker设置`VIDEO_EXECUTION_MODE=formal`、明确direct静态尺寸/下载域名、`VIDEO_WORKER_PAUSED=true`、`VIDEO_PAID_GENERATION_ENABLED=false`。缺真实凭据时就绪应false；观察至少两次20秒心跳，确认没有领取、租约扫描、扣费、上传或提交。即使暂停也会写自身心跳，不能把“零数据库写入”设成误判标准。
6. 发送受支持停止信号，确认循环退出、自身心跳记录删除、进程结束且业务快照不变。测试进程超时要保留现场并定位，不能删除仍运行的数据库目录。
7. 已认证API行为及有效执行正例必须注入假transport或本地fixture服务，在隔离测试进程内完成；真实launcher没有可直接通过环境注入假HTTP的接口，不发明现成能力。需要容器内专门fixture入口时，由01另派准确测试文件，不能偷偷修改业务工厂。

当前新增`video-formal-postgres.test.ts`可以作为后续镜像内真实DB行为复验的输入，但其最小DDL没有VideoWorker/完整账户系统，**不能直接充当上述launcher/API正例的全库**。Linux运行embedded PostgreSQL还需非root用户与已有Linux二进制；缺条件就标未执行，不临时安装。

## 7. 清理、留证和验收出口

- 只停止/删除本批记录的容器ID，先核对owner标签和镜像ID；不按模糊名字批量操作，不执行system prune、volume prune或全局镜像清理。
- 数据库先优雅停止并确认进程退出，再删本批新volume/network。卷/网络不存在任何非本批使用者后才移除。
- 递归清理主机目录前验证解析后的绝对路径、父目录、唯一前缀、所有权标记与非reparse point；保留报告和证据归档，单一shell执行清理。清理被拒绝或失败时如实记录残留，不换工具绕过。
- 交付包含输入manifest、基础/最终镜像digest、构建日志/退出码、各层清单、依赖审查、Web和worker分别的结果、临时DB目标/清理证明、失败及未执行项。
- 只有构建、层检查、启动和隔离业务行为分别获得证据，才能标“正式镜像本机隔离验证通过”。这不自动批准部署、来源商用、真实生成或发布。

CR10/CR11仍是后续专家/接口设计的独立验收。本规格不把同片复用、自主创作、内容质量或传播效果写成镜像验证结果。

## 8. 2026-10-25补充：严格正式stage工具已实施，旧默认构建尚未替换

依据[正式stage实施卡](2026-10-25-formal-stage-implementation.md)，本批新增 `scripts/stage-formal-build.mjs`、`infra/tencent/formal-input-policy.json`、`infra/tencent/Dockerfile.formal`、纯Node清单检查器和专用production tsconfig。此前各节的实际证据原样保留；本补充没有执行Docker、Next构建、依赖安装、Prisma生成、daemon启动或数据库操作。完整本地结果与失败记录见[本批交付报告](reports/coordination-20261025/COORD-formal-stage-implementation.md)。

**现用 `infra/tencent/Dockerfile`、根 `.dockerignore`、compose/bootstrap均未修改。** 直接使用旧默认入口仍会执行其原有 `COPY apps/web`；不能把本批新工具的存在宣称为所有正式镜像已经排除旧链。新Dockerfile仅消费生成上下文中的 `formal-input` 命名空间，未来正式接线须另行审定。

### 8.1 输入与状态含义

- 当前policy是345个明确路径的开发基线候选，区分源码、配置、磁盘运行资源和公开资产。运行时不会扫描目录后自动扩大allowlist。8旧执行模块、旧worker、开发/local/test脚本、vendor、环境文件、私有运行数据及已知构建缓存均不得进入输入。保留的历史类型/投影仍受原owner读取及正式门禁约束。
- 仅4个脚本进入stage：`check-video-execution-mode.mjs`、`check-formal-stage.mjs`、`video-worker.ts`、`video-worker-direct.ts`。stage package保留build/start/video:worker/typecheck:formal/lint/db:generate六个入口；删除seed/local/test/dev/迁移执行入口。原仓库package仅增加typecheck:formal，开发入口与测试文件保持。
- 生成器先检查路径、缺失项、重解析点/符号链接、大小写冲突、完整第一方运行/类型/资源图及package-lock一致性；然后流式复制并核对源、目标SHA与源文件身份。输出只能是新建且有归属的目录。失败保留 `stage-status.json` 的failed状态，不复用或覆盖目录。
- `formal-input/manifest.json`分别记录source和derived输入。package投影、Dockerfile/policy逐字迁址、逐路径Docker ignore生成各有规则。manifest不哈希自身；其SHA写入ready状态并独立返回，归属与状态文件单列校验。ready只表示输入一致，始终保留candidateOnly和非最终发布冻结标记。
- 页面/布局/特殊入口/API/worker的运行边与被擦除的类型边、CSS/静态资源边分别记录。worker-loop改为就地声明同形结果类型，不再类型导入旧processor。`tsconfig.production.json`继承既有严格选项，仅在 `LAMP_FORMAL_STAGE=1` 时由Next选用；没有关闭类型或lint错误。exclude不作为导入隔离证明。

### 8.2 当前可运行的本地检查接口

下例只说明接口；输出路径必须是新目录，父目录须已存在。共享业务源变化后，未知依赖会被拒绝，需要负责人审定清单或提供一致的冻结源，不能为通过而自动添加文件。

```powershell
node scripts/stage-formal-build.mjs --source-root <批准的源根> --output <新上下文绝对路径> --owner <批次名>
node scripts/stage-formal-build.mjs --verify <上下文绝对路径>
node scripts/stage-formal-build.mjs --typecheck <上下文绝对路径> --dependencies <现有Windows-node_modules绝对路径>
```

离线typecheck使用受限编译器host：第一方文件只来自stage清单，第三方从显式指定的既有依赖解析，不创建node_modules链接，不借用仓库遗漏源码，不读取旧`.next/types`。它是Windows预构建类型证据；不证明Linux原生依赖、Prisma引擎或Next生成类型可用。

本轮实时源因03新 `lib/billing/associations.ts` 不在清单而被拒绝，随后按01明确来源指令建立本卡证据目录内的隔离overlay：优先使用B02b已接受冻结文件、本卡工具字节及指定旧schema；第二份overlay仅按01批准补齐旧billing contract的一致来源。它们用于验证构建工具，不能作为当前所有业务改动的最终候选。

### 8.3 后续Linux验证仍不可省略

实际获准构建时应使用**生成上下文的Dockerfile及上下文目录**，保留本规格原有离线网络/缓存/镜像digest限制。新镜像工作目录为 `/app/formal-input/apps/web`，所有镜像文件检查须采用此路径。Docker引擎实际纳入的路径（含动态路由方括号路径的ignore处理）、每层文件、npm生命周期与依赖树、Prisma生成、Next完整构建及trace、Web/worker真实启动仍需分别取得证据。尚未执行这些步骤，也未解除公开资产和其他来源的分发资格待审状态。
