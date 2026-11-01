[执行中]
# SPEC S0：版本基线与发布流程

日期：2026-10-21
对应 PRD：[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) CR10、§5商用验收。旧§1.4第5条见主PRD历史快照。
前置：无。这是 S1–S5 上线的共同前置。

> 当前执行入口见[SPEC导航](README.md)。下方10-21版本号、未提交数量和迁移数量是历史基线；今天的现场情况需按[现场清单](../docs/deployment/2026-10-25-direct-readonly-and-acceptance.md)核实。本文保留原发布规则，不因整理而授权提交、迁移或部署。

## 0. 现状

- 本地 `master` 的 HEAD 是 `d1200f1`（2026-10-15，深色主题）；`git status` 有大约 660 项未提交的改动和文件，里面混着视频、桌面端、API Key、计费等多条工作线的成果。
- 生产（腾讯云香港）实际跑的镜像、代码版本、已执行的迁移，都没有统一记录。`docs/deployment/2026-10-13-overseas-migration-runbook.md` 还是"待执行"，迁到香港的实际过程没有落成文档。
- `apps/web/prisma/migrations/` 里有 11 个本地迁移不在 HEAD 中（`20261015120000_video_permits` 到 `20261021150000_api_key_credit_ledger`）。生产库执行了哪些，还不清楚。

## 1. 目标

1. 搞清楚生产当前运行的版本和数据库迁移状态（只读）。
2. 把工作区里的改动按工作线分组，形成可以审阅的提交方案。**只出方案，不自动提交。**
3. 建立以后每次上线都要走的流程：候选版本 → 检查 → 迁移 → 部署 → 冒烟 → 回退方式。

## 2. 任务

1. 只读核对生产（需要用户提供只读访问方式，或者由 WorkBuddy 执行）：
   - 镜像构建时间和代码 SHA；
   - `prisma migrate status` 的结果，以及 `_prisma_migrations` 表里的记录；
   - 各 compose 服务的状态；
   - Caddy 的域名配置；
   - 地域和实例规格。
   结果写成 `docs/deployment/2026-10-2x-hk-production-baseline.md`。**不改生产。**
2. 工作区分组：用 `git status`、`git diff --stat` 按目录和工作线分组（视频、桌面端、API Key、计费、人物库、专家包、文档），每组列出文件清单、对应的 SPEC、验收状态。输出 `.codex-tmp/release-baseline-2026102x/grouping.md`，并给出建议的提交顺序和提交信息。**不执行 commit。**
3. 迁移对照：把本地迁移和生产已执行的迁移对比，列出待执行清单和执行顺序；每个迁移标注"只做加法 / 有破坏性"。
4. 发布手册：写 `docs/deployment/release-runbook.md`，内容包括：
   - 构建候选镜像（打 tag）；
   - 迁移前备份（现有 `infra/tencent/backup-db.sh` / `infra/tencent/verify-backup.sh`）；
   - 按顺序执行迁移；
   - 部署；
   - 冒烟清单（health、登录、API Key、图片 1 张需单独授权、视频只读接口）；
   - 回退方式（镜像回滚，以及迁移只加不删的约定）。

## 3. 红线

- 不 commit、不 push、不部署；不改生产配置和数据；不读密钥。
- 读取生产信息要经用户授权，并且只能用只读命令。

## 4. 需要用户拍板

1. 生产只读核对由谁执行（WorkBuddy 还是你本人），以及访问方式。
2. 提交分组方案确认后，由谁来提交（你本人，或者另行授权给执行者）。

## 执行记录

### 2026-10-21 第一轮（Claude）：本地盘点与方案

用户指示"整理工作区"。本轮完成第 2、4 项（本地部分）和第 3 项的本地对照。第 1 项（生产只读核对）还需要用户提供访问方式。

**做了什么**

- 第 2 项：盘点了 `git status` 的全部 661 项。
  - 用 `git diff --ignore-cr-at-eol` 识别出 **87 个文件只有 CRLF 换行符变化**，内容和 HEAD 完全一致。原因是仓库没有 `.gitattributes`，HEAD 里全是 LF。
  - 其余按 14 个工作线分组，给出依赖顺序和提交信息。清单和 `pathspec` 都放在 `.codex-tmp/release-baseline-20261021/`。
  - 报告：[grouping.md](../.codex-tmp/release-baseline-20261021/grouping.md)。
- 敏感信息扫描：只输出命中位置，没有输出值。没有发现真实凭据（命中的数据库连接串、私钥、令牌都是示例或测试夹具）。`docs/deployment/` 里有真实邮箱 12 处、服务器 IP 14 处。
  - 另外核对到远端 `boss007jie-ui/lampstage` 是**公开仓库**（GitHub API，`private: false`），建议先改为私有再推送。
- 第 3 项（部分）：用 10-17 发布 `20261017-candidate-review-01` 冻结清单里的 365 个文件哈希和工作区对比：321 个一致，43 个有改动，1 个已删除。可以推断**生产大约停在 10-17**，10-18 到 10-21 的改动都还没上线。已经部署的迁移（根据 manifest）：`20261016020000_recharge_integrity`、`20261016103000_internal_test_credits`，以及 10-15 的 video_permits、templates。其他迁移在生产上是否执行过还不清楚，等第 1 项核对。
- 第 4 项：[发布手册](../docs/deployment/release-runbook.md)，内容基于 10-15 到 10-17 实际用过的冻结清单、同一镜像、排空、备份做法整理。
- 关键发现：`infra/tencent/bootstrap-ubuntu.sh` 是 `git clone` master 后构建的，但 master（`d1200f1`）远远落后于生产代码。过去几次发布实际靠的是上传冻结文件清单。今后要以 git tag 为准。

**改了哪些文件**：新增 `.codex-tmp/release-baseline-20261021/`（`grouping.md`、14 组清单、`eol-only.txt`）和 `docs/deployment/release-runbook.md`，更新本 SPEC。**没有 commit、add、checkout、reset，也没有删除或改动任何业务文件、`.gitignore` 或 `.gitattributes`。**

**验证**：`git status --porcelain` 共 661 项（174 M / 486 ?? / 1 D）；`git diff --ignore-cr-at-eol --numstat` 中有实际内容变化的是 88 项；`git grep $'\r' HEAD` 结果为 0；冻结清单哈希对比的结果见上。

**未做**：生产只读核对（第 1 项）；执行提交；修改 `.gitignore` 和 `.gitattributes`；GitHub 仓库可见性。

### 2026-10-21 第二轮（Claude）：执行整理与提交

用户答复：提交方式按建议，仓库可以改为私有，同意加 `.gitattributes`，授权我执行 commit，生产只读核对交给 WorkBuddy。

- 备份：提交前的 `.git/index`、HEAD 和 status 副本放在会话工作目录（不在仓库内）。
- 新增 `.gitattributes`（统一 LF；`*.cmd`/`*.bat`/`*.ps1` 用 CRLF；媒体和 zip 标为 binary），`.gitignore` 增加临时产物、`apps/desktop-harness/` 等。
- 原先只有 CRLF 差异的 87 个文件，在新规则下不再显示为修改。
- 提交前对 `docs/`、`tasks/` 里的 19 个文件做了打码：1 个真实邮箱 → `<OWNER_EMAIL>`，生产 IP → `<PROD_SERVER_IP>`，旧广州 IP → `<OLD_GZ_SERVER_IP>`。被改过的文件清单在会话工作目录。
- 提交（本地 `master`，**未 push**）：

| 提交 | 内容 |
| --- | --- |
| `9812b60` | chore：`.gitattributes`、`.gitignore`、`.env.example` |
| `5e52feb` | feat：10-15 至 10-21 后端累积提交，473 个文件（schema 和 11 个迁移、视频、计费、图片、人物库、API Key、Agent 服务端、账号页组件、infra） |
| `0bfe6e4` | style：品牌组件和展示素材，12 个文件 |
| `2d6f3cc` | feat(expert)：专家包和发布物，147 个文件（冻结 zip 的字节不变） |
| `a813f69` | chore(scripts)：本地脚本和桥接测试，20 个文件 |
| `c921d50` | docs：根文档、`docs/`、`tasks/`，394 个文件 |
| `de4a4bd` | docs(tasks)：生产只读核对任务单 |

- 验证：
  - 提交后 `git status --porcelain` 为 **0 项**。
  - 用 `git archive HEAD apps/web` 导出一份干净副本，在上面跑 `tsc`：50 个错误，与基线相同，全部是副本缺 playwright 和 tailwind 依赖造成的，本次文件 0 个。
  - 关键测试：API Key 8/11/6、video-call-acceptance 4、video-lifecycle-http 10、video-sixref-api 11、agent-image-jobs 28、recharge-provider 11、provider-usage 9，全部通过，0 失败。
  - 暂存区扫描：新增行里没有邮箱、生产 IP 或 Key 形态的字符串。
- 第 1 项（生产只读核对）：已写好 [WorkBuddy 任务单](2026-10-21-prod-readonly-baseline-workbuddy.md)。
- **未做**：push；GitHub 仓库改为私有（需要用户在 GitHub 网页上操作，Settings → General → Danger Zone → Change visibility）。

**需要用户拍板**：见 grouping.md §7（第二轮已答复）。
1. 分组提交还是累积提交（推荐累积提交）。
2. 先把仓库改为私有。
3. 同意加 `.gitattributes`、补 `.gitignore`。
4. 由谁执行 commit。
5. 生产只读核对的执行方式。
