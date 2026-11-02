# 另一台电脑恢复 Lampstage

适用日期：2026-11-02。先恢复并验证，后开发；不启动收费任务、生产worker或旧任务恢复工具。下列步骤面向Windows；换操作系统必须重新安装原生依赖，不复用旧node_modules或PostgreSQL物理目录。

## 1. 先取得两种交付

1. 私有仓库 `https://github.com/boss007jie-ui/lampstage`，分支 `migration/safe-handoff-20261102`。commit以旧电脑外部 `DELIVERY.json` 为准，和 `git rev-parse HEAD` 对齐。
2. 旧电脑 `C:\Users\boss0\Lampstage-Migration\lampstage-20261102-175123` 的审计、snapshots、git-history、supplemental、用户需求附件及恢复工具。只有复制到安全目标并在新电脑校验，才算资产转移；本机备份不等于跨设备完成。`incomplete-do-not-transfer` 是中断的临时产物，不是有效备份；tooling、migration-workspace、recovery-rehearsal无需作为必需资产转移。

原始快照可能含私人媒体、数据库内容、日志和历史Git对象，不上传GitHub或公开网盘。仅转到用户控制的加密盘/受控安全存储。真实env、数据库密码配置、WorkBuddy原生凭据、SSH私钥未进入普通快照；按 `SECURE-TRANSFER.md` 单独恢复，不能从聊天索取。

## 2. 准备工具和仓库

旧机记录：Git、GitHub CLI、Node 22.20.0/npm 11.19.1、Python 3.14.0、FFmpeg/FFprobe 8.1；Prisma 6、Next14。优先相同主版本，版本差异记录在恢复报告。安装程序走各自官方来源；认证通过 `gh auth login --web`，不把Token写入命令或聊天。

```powershell
git --version
gh --version
node --version
npm.cmd --version
python --version
ffmpeg -version
ffprobe -version
# 选择一个新目录；目标已存在时停下，不覆盖。
git clone --branch migration/safe-handoff-20261102 --single-branch https://github.com/boss007jie-ui/lampstage.git C:\Projects\lampstage
Set-Location -LiteralPath C:\Projects\lampstage
git status --short --branch
git rev-parse HEAD
```

阅读顺序：AGENTS → PROJECT_CARD → docs/STATUS → HANDOFF → 本文 → PROJECT_GUARDRAILS → docs/PRD、docs/SPEC、docs/DECISIONS。只按任务再读历史，不把旧部署或旧授权当当前事实。CC Switch或第三方模型连接属于新设备自身配置，未收集其Token、Codex登录状态或聊天数据库；本项目文档不依赖这些聊天才能接手。

## 3. 校验资产和取回未提交工作

```powershell
# 用实际收到的备份位置替换；先核验收据中所有正式归档及文件清单。
python scripts/migration/restore_backup.py verify --backup E:\LampstageBackup\lampstage-20261102-175123
# 仅当verify通过，恢复原始快照到全新的救援目录，不覆盖正在开发的仓库。
python scripts/migration/restore_backup.py snapshot --backup E:\LampstageBackup\lampstage-20261102-175123 --root-id 17 --destination C:\LampstageRescue\local-data
# 恢复某工作区：先list核对索引，脚本clone bundle、应用暂存/未暂存patch、复制未跟踪文件。
python scripts/migration/restore_backup.py list --backup E:\LampstageBackup\lampstage-20261102-175123
python scripts/migration/restore_backup.py workspace --backup E:\LampstageBackup\lampstage-20261102-175123 --workspace-id 9 --destination C:\LampstageRescue\retry-v2
```

不要双击解压旧 `.git` 然后直接运行git：其中worktree指针有旧电脑绝对路径。新工作区从bundle和记录HEAD重建；raw .git用于保留reflog、索引及不可达对象。所有旧分支清单见 audit/branches.json、各工作区head/branches/reflog文件；main仓库bundle为 git-history/repository-00-all-refs.bundle。需要完整本地refs时在空目录执行 `git clone --mirror <bundle路径> C:\LampstageRescue\history.git`，不要push --mirror。

恢复原始snapshot时不会自动创建10,932个目录链接及2个Linux旧node_modules链接；目标和原始标签已保存在audit/reparse-targets.json及file-reparse-points.json。绝大多数是可重装依赖，其他12个为内部测试/缓存链接，目标也在快照范围内；按需映射新路径重建，不能原样跟随旧绝对路径。旧Linux `/sessions/.../WO-002` 工作树不可访问，其未提交内容无法证明已取回；已有commit和Git元数据保留。

未完成@2候选另有主快照 `.codex-tmp/recovery-duration-ui-20261102/migration-handoff/` 的24文件归档、patch和逐文件manifest，归档SHA256 `920bf549b30e2888ff46fec92ae1039dbbf72b386c79659fd8818a29cfaded38`。最终测试被中断，不自动把候选覆盖到迁移分支运行目录。专家候选有原生凭据诊断脚本等未跟踪成果，也在各workspace快照中，先审查再集成。

## 4. 本地配置、数据库与媒体

- `apps/web/.env.local` 与生产 `infra/tencent/.env.prod`用途不同；不得把生产数据库URL、生产存储写权限或供应商Key直接复制成开发配置。用户在新设备受限配置文件/原生凭据入口恢复，不显示值。
- 保留 `apps/web/.local-runtime/config.json` 很重要：它含原本地数据库密码与本地登录配置，被单独排除。`providers.json`也须安全恢复；`state.json`的旧PID/controlToken应重新生成，不能当新设备登录凭据。旧“本地登录与配置.txt”不提交、不在聊天展示。
- root17含停止状态下的本地PG18.4物理集群与历史备份（采集时未见postgres/pg_ctl进程）。只在**副本**上、同Windows架构和兼容PG版本恢复；校验复制成功不证明数据库逻辑可读。迁移包中的历史SQL/dump不是今天生产数据库的完整镜像。若需要跨系统，先在隔离副本恢复，再做逻辑导出；不得为此启动未知worker。
- 旧本地数据位置 `%LOCALAPPDATA%\LampstageLocal\2c926204181c\postgres`。旧launcher以WEB_ROOT绝对路径的SHA256前12位选择目录，新路径通常会变。若需要恢复历史launcher数据，先在新仓库根执行以下命令确定目标目录，再把**已验证副本**放到对应空目录，并恢复原config。原launcher仍含历史Hypit路径，只用于取回历史数据的隔离诊断；不是当前正式执行路径，不用于商用或付费验收。

```powershell
node -e "const p=require('node:path');const c=require('node:crypto');console.log(p.join(process.env.LOCALAPPDATA,'LampstageLocal',c.createHash('sha256').update(p.resolve('apps/web')).digest('hex').slice(0,12)))"
```

- root0保留 `.codex-tmp/`发布证据、六个恢复视频、专家projects、private-media、生成素材和历史输出；root18是WorkBuddy历史制作目录；root19是已安装专家包。原片832×1440、派生720×1280均6.583333秒，三条是seg-1候选，不是三个连续镜头。SHA不同来自补边，按来源链审查。
- 可选独立AI-media-tools项目仅保存了相关连接器源码、既有Git bundle（仅当另行完整校验通过）和状态/patch；其无关媒体库不属于本项目迁移范围。旧local-profile会引用其 `.env`，需要时安全另转；正式平台本身不导入该项目代码。旧安装版Skill在supplemental/installed-old-skill.zip，仅历史参照，当前自有Skill以仓库video-production-director为准。
- 生产数据库、COS对象和服务器卷仍在腾讯云；本次不停止、不迁移、不修改生产，也未把它们冒充本地资产。部署控制权还依赖SSH授权、服务器环境及存储权限另行恢复。

## 5. 安装依赖与离线验证

```powershell
Set-Location -LiteralPath C:\Projects\lampstage\apps\web
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run db:generate
npm.cmd run typecheck:formal
npx.cmd tsx --test scripts/tests/video-duration-range.test.ts scripts/tests/direct-output-acceptance.test.ts scripts/tests/direct-output-media-acceptance.test.ts
Set-Location -LiteralPath C:\Projects\lampstage\video-production-director
python -B -m unittest discover -s tests -q
python -B -m compileall -q scripts tests adapters
```

本次迁移发现旧受控lock与package声明的sharp0.35.5/undici7.30.1不一致；迁移分支恢复了既有正式构建一致lock，没有升级package声明或复制旧node_modules。原始CRLF副本SHA256为 `3a10671ced3dc42509bb3d568d1ceff0005478cd6a92b73e071b3e0bec3ebbbf`；Git按仓库规则保存的LF版本为 `e3213d88cf12720bd1f7a22909f23aeb9ab5ff5d4ea3e152df4e1e737a1d6b95`，内容语义相同。若npm ci仍失败，保留日志并诊断，不用npm install临时漂移版本或修改测试掩盖。

全量lint有3个已知基线错误、旧视频回归未全绿，package当前无typecheck/video:test脚本。按实际输出记录新旧差异，不能把缺脚本或既有失败写成通过。离线测试不代表真实宿主、供应商、画面语义或商业验收。

## 6. 启动开发服务（通过前述验证之后）

先通过用户在受限本地配置中填写的 `DATABASE_URL`/`DIRECT_URL`确认目标是127.0.0.1隔离数据库；按受控schema准备一个新的开发库，或恢复已验证本地副本。数据库初始化/迁移另记录，不对生产执行。未配置数据库时只完成离线验证，不能把UI壳可打开称为完整运行。

```powershell
Set-Location -LiteralPath C:\Projects\lampstage\apps\web
$env:VIDEO_EXECUTION_MODE='formal'
$env:LAMP_FORMAL_STAGE='1'
$env:VIDEO_WORKER_PAUSED='true'
$env:VIDEO_PAID_GENERATION_ENABLED='false'
$env:VIDEO_DIRECT_AUTO_RECOVERY_ENABLED='false'
$env:VIDEO_DIRECT_BOUNDED_RETRY_ENABLED='false'
npx.cmd next dev --hostname 127.0.0.1 --port 3000
```

开发界面为 `http://127.0.0.1:3000`。此步骤不启动worker；准备真实业务时另按SPEC核验隔离环境。Windows不能直接使用含POSIX `exec` 的npm video:worker命令，需在受控Linux/Docker环境按发布流程运行；不要为启动修改生产配置。正式构建使用 `node scripts/stage-formal-build.mjs --source-root C:\Projects\lampstage --output C:\LampstageRescue\formal-context --owner recovery` 准备新的白名单上下文（输出目录须不存在），再按release-runbook检查，不能跳过clean-room/输入检查。

## 7. 恢复验收与下一步

新设备生成 `RECOVERY-RESULT.md`，记录分支/commit、收到的资产与SHA、秘密仅配置状态、缺失文件、数据库读取范围、实际命令/退出码/测试数量、已知基线与新回归、是否启动任何服务。原始资料不可访问的条目必须保留UNKNOWN。旧机本次恢复演练不等于新电脑实机通过。

验收清单：迁移分支commit一致；全部正式快照/清单SHA通过；主工作区及@2候选patch/未跟踪成果可恢复；媒体来源链可核；配置已安全恢复或明确阻塞；npm ci/Prisma/formal类型和相关离线测试通过；没有指向生产的本地worker或付费任务。全部满足后才恢复业务开发。

接管后的第一项业务任务：无付费核对WorkBuddy专家加载、工具注册、契约和素材就绪，准备有独立次数/预算授权的单镜头Pilot。网站@2重试与站内告警候选在独立分支继续审查和测试。真实Provider传输、动作/商品语义、整片、同片复用效果和商业验收仍未完成，不把三条旧片技术恢复当成全产品交付。
