# 正式构建候选：独立 stage 入口

2026-10-25 B05 已从当前第一方业务生成独立候选，状态仍为 **candidate-not-release**。本轮只完成输入清单、源码/资源图、文件完整性和现有 Windows 依赖下的受控类型检查；没有执行 Docker、Next build、安装、网络、数据库、迁移、Web/worker 启动或部署。

本轮固定目录为 `.codex-tmp/round08-B05/context-02`，manifest SHA256 为 `fde69e9fa46ee97fe3471371fcf7fa0be0f8ef8f232471939b566b16fcde8742`。context-01 因旧 policy 缺原创合同而失败并保留；不得复写它、context-02 或此前工具验证用的 context-04。报告与完整记录见 `tasks/reports/coordination-20261025/B05-current-formal-stage.md` 和 `.codex-tmp/round08-B05/`。

## 输入范围

policy 从345个明确路径增加到351个，仅新增以下6项。每项进入理由同时记录在policy及policy-additions.json，禁止清单和显式运行资源登记未变。

|路径（均相对apps/web）|进入理由|
|---|---|
|components/account/billing-transaction-view.ts|C06 AccountBilling实际导入的关联显示helper|
|lib/billing/associations.ts|B03账户/API账单读取中的视频关联|
|lib/video-calls/settlement.ts|B03/B04调用、direct store和交付共用的回执及结算|
|lib/video-calls/public-status.ts|B02b-R/B04/D09公开投影、旧读出口和关闭分类|
|lib/video-calls/original-contract.ts|B04原创v2输入验证、冻结摘要和联合类型|
|lib/video/direct/original-profile.ts|B04原创三图映射和冻结配置|

当前Prisma schema随清单进入，含B03结算与B04空源模式；既有账户connection-context helper继续在输入中。schema用于日后获准构建时生成客户端，**stage不提供迁移执行入口，也不复制迁移SQL**。生产迁移是独立发布工作，不能从本轮输入检查推断已完成。

stage package只保留build、start、video:worker、typecheck:formal、lint、db:generate六个脚本，原依赖声明与lock保持；依赖声明未作删减或重新解析。第一方测试、旧执行器、旧worker、vendor/受限包源码、环境文件、私人数据和运行输出不进入清单或依赖图。公开图片、字体、图标和品牌资源保留既有逐项登记，但技术可达不等于已具备商业来源及分发资格。

## 当前默认部署尚未切换

`infra/tencent/docker-compose.yml`仍使用仓库根上下文`../..`和旧`infra/tencent/Dockerfile`，仍带历史`./runtime`只读挂载以及旧runtime环境接线。旧Dockerfile、compose、bootstrap、根.dockerignore和生产配置未修改。运行旧compose或bootstrap不能代表使用本候选；本轮没有替换现有部署入口。

当前Linux基础镜像准备的既有记录为Docker Hub HEAD EOF/宿主TLS握手失败。B05未重试pull、install或build。Linux原生依赖、Prisma引擎生成、完整Next构建/生成类型、bundle/trace、实际Docker上下文及每层内容、Web和worker真实启动均未验。

## 日后独立发布卡的审查顺序

以下是供WorkBuddy在另行获准后审查的步骤，不是当前执行指令。每步须以前一步实际通过为前提；失败保留记录，不自动修补policy、切换镜像源、联网下载依赖或回退旧根上下文。发布卡须先固定被接受的业务源码、授权构建依赖来源/网络、列明资源资格及使用隔离的非生产启动验收环境；密钥只通过外部安全配置注入，不写入命令或聊天。

1. 从被接受的源码生成全新stage，或者直接验收本轮已固定context-02。新增业务依赖必须先逐项审查policy；不能以复制整个仓库解决缺文件。
2. 核stage manifest、源与派生文件SHA，运行stage自带校验和完整图；受控Windows类型检查只作补充，不能替代目标Linux构建。
3. 用stage根内Dockerfile及唯一tag构建。禁止使用旧compose、旧Dockerfile或仓库根作为context。现有Dockerfile.formal含apt-get及npm ci步骤，因此不能将一次docker build描述成纯离线操作；没有单独授权和准备好依赖时停止。
4. 检查镜像身份、导出的各层、最终文件清单、无密钥/受限源/旧执行链，再在独立非生产环境验证Web及worker启动。启动验收关闭真实生成入口，既有task恢复也只使用合成隔离库；无真实队列或供应商凭据。
5. 以上记录通过后，才按独立发布卡处理迁移、目标部署接线和放量。本说明不执行或自动安排这一步。

下面命令使用Bash变量，需在已固定源码仓库根运行；变量只放路径、审查编号和网络名称，不放秘密。示例不包含安装、pull、迁移或compose调用。

```bash
# 获准后才设置唯一的本地审查编号；禁止复用已存在的stage目录。
REVIEW_ID='<approved-unique-review-id>'
STAGE=".codex-tmp/release-review/context-$REVIEW_ID"
mkdir -p .codex-tmp/release-review
node scripts/stage-formal-build.mjs --output "$STAGE" --owner release-review
node scripts/stage-formal-build.mjs --verify "$STAGE"
node "$STAGE/formal-input/apps/web/scripts/check-formal-stage.mjs" --context-root "$STAGE"

# 当前没有授权执行下列Docker步骤。缺少本地基础镜像/缓存时必须停止。
# --pull=false禁止主动刷新镜像，--network=none禁止RUN联网；它们不能保证已有所需依赖。
# 如apt/npm无法离线完成，保留失败；网络依赖准备由另一张明确授权的发布卡决定。
TAG="lampstage-formal:$REVIEW_ID"
docker build --pull=false --network=none --file "$STAGE/Dockerfile" --tag "$TAG" "$STAGE"
docker image inspect --format '{{.Id}} {{json .RootFS.Layers}}' "$TAG"
docker history --no-trunc "$TAG"
docker image save --output ".codex-tmp/release-review/image-$REVIEW_ID.tar" "$TAG"
# image save仅保存审计材料；尚需逐层检查，不能只看最终容器目录。
docker run --rm --network none --entrypoint node "$TAG" \
  /app/formal-input/apps/web/scripts/check-formal-stage.mjs --context-root /app --installed
```

镜像静态核验不等于Web/worker启动成功。下面启动命令只能在发布卡已提供隔离验收网络和外部配置文件后使用；文件必须指向合成测试数据库、无真实队列/供应商凭据，不能使用现有`.env.prod`。变量未设置时显式停止。

```bash
: "${REVIEW_NETWORK:?isolated review network required}"
: "${WEB_REVIEW_ENV_FILE:?external synthetic web configuration required}"
: "${WORKER_REVIEW_ENV_FILE:?external synthetic worker configuration required}"
docker run --rm --network "$REVIEW_NETWORK" --env-file "$WEB_REVIEW_ENV_FILE" \
  -e VIDEO_PAID_GENERATION_ENABLED=false -e VIDEO_DIRECT_SINGLE_CALL_ENABLED=false -e VIDEO_ORIGINAL_ENABLED=false "$TAG"
docker run --rm --network "$REVIEW_NETWORK" --env-file "$WORKER_REVIEW_ENV_FILE" \
  -e VIDEO_PAID_GENERATION_ENABLED=false -e VIDEO_DIRECT_SINGLE_CALL_ENABLED=false -e VIDEO_ORIGINAL_ENABLED=false "$TAG" npm run video:worker
```

Web与worker应分别启动、观察并停止，不能把其中一个启动成功当作另一个已验。以上未来命令未在B05执行；生成入口未启用，也未触碰Hypit受限源码。
