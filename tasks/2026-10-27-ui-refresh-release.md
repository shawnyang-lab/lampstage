# 账户与连接页 UI 刷新 · 统一发布指令

状态：已完成（2026-10-27 UI refresh release）  
执行者：Codex  
目标：把 `lampstage-account-refresh/` 的设计落到真实页面，并按现行正式发布流程一次性上线。  
本文件是执行指令，不是设计稿；本轮尚未修改生产，也未执行任何发布。

---

## 0. 给 Codex 的开场指令

> 读取 `tasks/2026-10-27-ui-refresh-release.md`，严格按 Phase A → E 执行。  
> 本次只发布 `/connect/workbuddy` 与 `/account` 的 UI 刷新；不要把当前 dirty 工作树整体打包，不要改 API、鉴权、支付账本、任务容量、10 把密钥上限、危险确认规则，不要动数据库和环境变量。  
> 先实现并在本地验收，再从正式基线冻结发布源、构建、切换；任一门禁失败就停下并报告，不要“边修边发”。

---

## 1. 本次发布什么

### 包含

- `/connect/workbuddy`：页头、状态卡、三步说明、折叠安全说明、移动端布局、四态反馈。
- `/account`：账户外壳、左轨/移动端横向标签、五个分区的面板头与记录行、密钥管理抽屉、余额卡、任务/人物/模板列表、空态/加载/失败/忙态、危险确认弹窗外观。
- 中英双语、1440 / 1024 / 390 三档；键盘焦点、Esc、`prefers-reduced-motion`。
- 仅表现层与文案容器；现有业务逻辑、请求路径、状态机、权限与确认规则保持不变。

### 不包含

- 设计审阅板本身（`index.html` / `styles.css` / `app.js`）不上线、不进镜像。
- 当前工作树中视频、账单、迁移、专家包、测试、后台等无关改动。
- 任何 API 合约、数据库 schema/迁移、鉴权、来源校验、支付账本、任务容量/并发/分页/轮询、密钥上限与存储策略。
- 站点头、页脚、登录弹窗步骤顺序；标题与品牌资源。
- 不重新设计 favicon。当前 `apps/web/app/icon.png` 已是“幕启 L”舞台标；截图中的琥珀色锥形图标是旧 favicon 的浏览器缓存，不是线上文件。只在发布后做图标一致性与缓存核验，不为清缓存改代码。
- 新依赖；`package.json` / `package-lock.json` 不应变化。

---

## 2. 唯一设计源与基线

### 设计参考

已复制到仓库内，Codex 直接只读使用：

- `.codex-tmp/ui-refresh-20261027/reference/index.html`
- `.codex-tmp/ui-refresh-20261027/reference/styles.css`
- `.codex-tmp/ui-refresh-20261027/reference/HANDOFF.md`
- `.codex-tmp/ui-refresh-20261027/reference/assets/`

`HANDOFF.md` 是验收规范；`index.html` 是视觉基准。只移植标记、层级、间距、状态与响应式，不复制演示数据、演示密钥或 `app.js` 的模拟逻辑。

### 生产源码基线

当前生产对应的本地正式源：

```text
.codex-tmp/functional-recovery-security-20261027/source
```

- 359 个源文件，`infra/tencent/formal-input-policy.json` 列 357 个输入。
- 目标 UI 文件与该基线逐字节一致；因此本次 diff 应只包含 UI 改动。
- 现行生产身份以发布记录和服务器实际值为准，不要凭记忆覆盖：
  - `docs/deployment/2026-10-27-original-security-release.md`
  - `/srv/lampstage/releases/20261027-functional-recovery-01/release.json`

---

## 3. 不可违反的边界

1. 只改第 4 节列出的文件；新增文件必须进入 `formal-input-policy.json` 并在回执中单列。
2. 不执行 `git add -A`、不提交、不推送、不打 tag，除非用户另行明确要求。
3. 不读取、打印、复制任何密钥或 `.env.prod` 内容；发布定义只引用文件路径。
4. 不修改 `apps/web/prisma/`、`apps/web/lib/`、`apps/web/app/api/`、`infra/tencent/docker-compose.yml`、`infra/tencent/Caddyfile`。
5. 不用旧 `infra/tencent` compose 启动 web/worker；当前生产使用独立 release project 与 `release.json`。
6. 不把整个 dirty 工作树打成发布包；发布源只从第 2 节基线复制后覆盖白名单文件。
7. 状态机优先：`sessionState`、`state`、`pending`、`accountBusy`、`sectionSwitchBlocked`、`navigationLocked` 的赋值顺序与锁语义不得改变。
8. 危险确认仍是单次确认；不新增输入名称、验证码或二次验证。
9. 复制失败仍保留“显示密钥供手动复制”的回退；完整密钥不写入任何客户端存储。
10. 不把“构建成功”写成“用户验收通过”；真实登录、真实密钥、充值回跳、任务分页、归档与 WorkBuddy 宿主验收要单独标注。

---

## 4. 实施范围（Phase A）

在**主工作树**中实现，便于本地起服务验收；每个文件改完后与基线逐文件 diff，确认没有夹带无关改动。

### 4.1 连接页

文件：

- `apps/web/app/connect/workbuddy/page.tsx`
- `apps/web/app/connect/workbuddy/workbuddy.module.css`

要求：

- 眉标 `接入 / WORKBUDDY`；标题“连接 WorkBuddy”；说明压到一句。
- 状态卡：图标 + 当前状态 + 一句补充 + 一个主动作；`aria-live="polite"` 放状态卡；失败时 `role="alert"`。
- 四态：检查中（禁用按钮 + spinner）、已登录（前往获取密钥）、未登录（登录/注册）、失败（重试）。
- 三步：编号、短标题、一句说明；删除重复表达。
- 安全说明收进“密钥填在哪里？”折叠块，原意不删。
- 次要退出链接“暂不连接，返回首页”。
- 保留 `checkSession`、`session` 状态机、`AbortController`、`requestId` 竞态处理、`LoginModal` 回调。
- 移动端步骤纵向、按钮不截断；英文长度允许换行。

### 4.2 账户外壳与 API 密钥

文件：

- `apps/web/app/account/page.tsx`
- `apps/web/app/account/account.module.css`

要求：

- 页头：眉标 + `账户中心` + 一句说明；右侧计划/余额信息只读。
- 桌面左轨 200px `sticky`，1024 收窄到 168px；≤720 变吸顶横向标签，`top` 取站点头实际高度（写 CSS 变量，不硬编码 48px）。
- 保留 hash 五项、`pushState`、焦点落面板、`sectionSwitchBlocked`、`aria-current`。
- 每个分区只有一个面板头：眉标 / 标题 / 一句说明 / 右侧主操作。
- API 密钥改为记录行：名称 + 状态标签、掩码、Tokens/调用次数/最近使用、复制（主）+ 管理（编辑/重置/停用/删除）。
- 新建密钥是分区唯一红色主操作；10 把上限时保留按钮，只在旁边提示 `key_limit_reached`。
- `?setup=workbuddy` 顶部压成一行提示条 + “查看三步”，不重复整段说明。
- 完整密钥只在新建/重置/手动复制回退卡片出现一次，可隐藏；不落 localStorage/sessionStorage。
- 管理抽屉用现有 `Dialog`，保留确认规则与请求路径。

### 4.3 余额与充值

文件：

- `apps/web/components/account/AccountBilling.tsx`

要求：

- 首屏：当前余额（衬线大字）、预计可用、充值按钮。
- 用量 / 订单 / 流水同一行标签切换；切换不触发新请求，复用现有数据。
- 账目行：时间、事项、金额；退款/充值为绿色正数，消耗为墨色负数。
- `recharge_order` 回跳、`RechargeDialog`、轮询、`return` 检查全部不动。

### 4.4 视频任务

文件：

- `apps/web/components/account/VideoJobManager.tsx`

要求：

- 面板头、过滤标签、任务行（缩略图、标题、参数、进度、查看）、空态。
- 保留现有筛选值：草稿 / 处理中 / 待审核 / 需处理 / 历史。
- 不改分页游标、轮询、容量、取消/关闭逻辑。
- 忙态锁定列表与轨道，按钮文案写动作，不只显示 `…`。

### 4.5 人物库

文件：

- `apps/web/components/account/CharacterLibraryManager.tsx`

要求：

- 面板头、三列卡片、图片/名称/参考数/用于任务/归档。
- 保留筛选值：使用中 / 已归档 / 全部；不改搜索、分页、详情/归档状态机。
- 归档确认仍走现有确认规则。

### 4.6 私人模板

文件：

- `apps/web/components/account/VideoTemplateManager.tsx`

要求：

- 面板头、记录行（名称、参数、使用次数、使用模板、归档）、空态。
- 不改模板 CRUD、保存回调与归档请求。

### 4.7 弹窗与登录

文件：

- `apps/web/components/ui/Dialog.tsx`
- `apps/web/components/auth/LoginModal.tsx`
- `apps/web/components/account/CharacterSaveDialog.tsx`
- `apps/web/components/account/VideoDeliveryPanel.tsx`

要求：

- `Dialog` 增加危险变体与影响清单插槽，向后兼容；焦点捕获、Esc、焦点回归不动。
- 危险弹窗说清对象、列出 2–3 条影响、红色动词按钮；不增加二次验证。
- `LoginModal` 只做视觉对齐；`email-input` / `password-input` / `register-*` 四步与提交逻辑不变。
- 人物保存/视频交付面板只对齐按钮与反馈样式。

### 4.8 全局令牌

文件：

- `apps/web/app/globals.css`

要求：

- 只增量添加记录行、状态标签、反馈与焦点令牌；不引入新色相。
- 保留纸色 `#E9E3D6`、surface `#F3ECDF`、墨色 `#1B1A16`、信号红 `#B13622`。
- 焦点 2px 信号红外描边 + 2px 偏移；`prefers-reduced-motion` 下关闭位移与 shimmer。
- 不覆盖站点头/页脚既有样式。

### 4.9 共用件

优先复用现有 `components/ui/Dialog.tsx` 与 `components/account/character-ui.ts`。  
如确需新增 `StatusPill` / `RecordRow` / `Feedback` / `AsyncButton`：

- 全部放 `apps/web/components/account/` 或 `components/ui/`；
- 同步加入 `infra/tencent/formal-input-policy.json` 的 `files`，写清 `category` 与 `basis`；
- 在回执中列出新增文件与原因；
- 新增文件必须被正式源图覆盖，否则 stage 会失败。

---

## 5. 本地验收（Phase B）

在 `apps/web` 下执行：

```bash
npm run typecheck:formal
npm run lint
npx tsx --test scripts/tests/account-c02-state.test.ts \
  scripts/tests/account-connection-context.test.ts \
  scripts/tests/account-workbuddy-setup.test.ts \
  scripts/tests/account-api-key-lifecycle.test.ts \
  scripts/tests/account-api-key-revoke.test.ts \
  scripts/tests/account-billing-associations.test.ts
```

说明：若某项测试依赖数据库或外部服务，使用仓库既有隔离测试方式；无法运行时如实标注，不要跳过还写“通过”。

### 视觉与交互

起本地服务（`npm run local:start` 或既有 dev server），用测试账号检查：

- 1440 / 1024 / 390 三档，两页 × 中英。
- 连接页四态：检查中 / 已登录 / 未登录 / 失败；登录弹窗。
- 账户六态：加载 / 空 / 失败 / 成功 / 忙 / 危险确认。
- 五个分区可切，hash 正确，焦点落面板，Esc 关闭弹窗，焦点回归。
- 390 下无横向滚动；`document.documentElement.scrollWidth === window.innerWidth`。
- 控制台无错误、无失败请求。
- 截图存 `.codex-tmp/ui-refresh-20261027/screens/`。
- 若无法登录或本地数据库不可用，**停止在 Phase B**，不要进入发布。

---

## 6. 冻结发布源（Phase C）

不要覆盖基线，不要复用旧 context。

```bash
BASE=.codex-tmp/functional-recovery-security-20261027/source
SRC=.codex-tmp/ui-refresh-20261027/source
test ! -e "$SRC"
cp -a "$BASE" "$SRC"
```

把第 4 节实际改动的文件从主工作树覆盖到 `$SRC`：

```bash
# 示例：按实际改动清单逐个复制，禁止整目录覆盖
cp apps/web/app/connect/workbuddy/page.tsx "$SRC/apps/web/app/connect/workbuddy/page.tsx"
cp apps/web/app/connect/workbuddy/workbuddy.module.css "$SRC/apps/web/app/connect/workbuddy/workbuddy.module.css"
# ...其余文件同理
```

然后：

```bash
node scripts/stage-formal-build.mjs \
  --source-root "$SRC" \
  --output .codex-tmp/ui-refresh-20261027/context-01 \
  --owner ui-refresh-20261027

node scripts/stage-formal-build.mjs --verify .codex-tmp/ui-refresh-20261027/context-01

node scripts/stage-formal-build.mjs --typecheck .codex-tmp/ui-refresh-20261027/context-01
```

门禁：

- stage 成功，manifest 哈希已记录。
- `verify` 通过，安装后逐项校验通过。
- `typecheck` 为 `passed`，无诊断。
- 正式源图包含全部实际 import 的新文件；无未列入 policy 的文件。
- diff 只含 UI 文件；`package.json` / `package-lock.json` / `prisma` / `lib` / `api` 无变化。

---

## 7. Linux 正式构建（Phase D）

以 `.codex-tmp/functional-recovery-security-20261027/` 下既有 `build_controller.py`、`prepare_release.py`、`rollout.py`、`postflight.py` 为模板，**新建**本轮独立脚本，不改旧脚本、不复用旧 release 目录。

构建要求：

- 在 CVM 的受限 cgroup 内构建，固定 tag，不使用旧 compose。
- 先确认在途任务/lease/permit 为 0；不打断视频工作。
- 构建 exit 0，45/45 静态页；安装后 360+ 项校验通过。
- 记录镜像 digest、tag、manifest 哈希、构建日志路径。
- 构建期间旧 web 保持服务；worker 按既有窗口恢复并确认稳定。
- 构建失败或出现 unknown 状态：停止，不切换。

发布定义：

- 新 release 目录：`/srv/lampstage/releases/20261027-ui-refresh-01`（0700）。
- 新 `release.json`：0600，独占写入；只引用既有 env 文件路径，不读取/输出值。
- 新 project 建议 `lampstage-ui-refresh-20261027`；db/edge/network/视频卷保持原 `tencent` 身份，不重建。
- 旧 web/worker 容器停止但保留，供回退。

---

## 8. 切换与发布后验收（Phase E）

### 切换前

- `docker inspect` 核对当前 project、release、镜像、web/worker 容器 ID、重启次数。
- 只读确认 `busy_jobs=0`、`live_leases=0`、`busy_permits=0`。
- 磁盘余量 ≥ 10 GiB。
- 备份数据库并验证可解码；备份当前 `release.json` 与容器身份记录。
- 新镜像先接现有 DB 做候选探测：公开页 200、匿名私有 API 401 + `no-store`、health ready。
- 候选探测通过后才允许停旧服务。

### 切换

- 停止旧 web/worker（保留容器，不删除）。
- 启动新 project 的 web/worker，固定新镜像 digest，`pull=never`。
- 确认 web/worker 同一镜像、project 标签正确、`restart_count=0`、worker 心跳稳定 ≥30s。
- 若启动终态未知：停止，不叠加启动第二套服务。

### 发布后

- `/api/v1/health` 200，`database: ready`。
- `/`、`/connect/workbuddy`、`/account`、`/developers`、`/help` 200。
- 匿名 `/api/me`、`/api/account/api-keys` 401 且 `no-store`。
- 静态品牌资源/字体 200；`/_next/image` 行为与基线一致。
- 日志无 `uncaughtException`、`unhandledRejection`、`PrismaClientKnownRequestError`、`fatal`。
- 浏览器标签标题与 favicon：按第 8.1 节核验；线上图标文件应已是“幕启 L”舞台标，不因旧标签页缓存而改代码。
- 1440 / 1024 / 390 线上复测；390 无横向滚动；中英切换无截断。
- 真实功能回归（用测试账号，不打印密钥）：
  - 登录/注册、创建密钥、复制、重置、停用、启用、删除；
  - 充值回跳与订单状态；
  - 任务分页/筛选/取消或关闭；
  - 人物搜索/归档；模板保存/归档。
- 写发布记录：`docs/deployment/2026-10-27-ui-refresh.md`，包含实际 ID/哈希/命令/检查/失败/回退状态/未完成项。

### 8.1 浏览器标签 favicon 核验（截图问题）

截图中的琥珀色锥形图标是旧版 spotlight favicon 的客户端缓存，不是当前线上文件。当前线上 `/icon.png` 与仓库 `apps/web/app/icon.png` 哈希一致，均为“幕启 L”舞台标。执行以下核验，不要为此改图标或加新依赖：

1. 取首页 HTML，确认 `<link rel="icon">` 指向的 `/icon.png?<hash>` 与线上实际文件一致。
2. 下载该 URL，与仓库 `apps/web/app/icon.png` 做 SHA-256 对比；同时检查 `/apple-icon.png`。
3. 用全新无痕窗口打开 `https://lampstage.com/`，确认标签图标为“幕启 L”舞台标。
4. 若仍显示旧锥形图标：
   - 先确认不是旧标签页复用（关闭整个窗口后重开）；
   - 再检查 HTML 是否仍引用旧 hash；
   - 如 HTML 已更新而只有图标未变，记录为客户端/CDN 缓存，不修改发布物；
   - 只有确认线上文件或 HTML 引用错误时，才进入修复，并在回执中单独说明。
5. 不要把该缓存问题写成发布失败，也不要用改文件名/新增 favicon 的方式“碰运气”清缓存。

---

## 9. 回滚

- 保留旧 web/worker 容器与镜像，不删除。
- 回滚：停止新 project web/worker → 按原容器 ID 启动旧 web/worker → 核对 health、project 标签、网络别名、worker 心跳与零重启。
- 本次无 schema/数据变更，不做数据库回滚；不要删除新 release 记录或审计证据。
- 停止/启动结果未知时，不得同时运行两套服务；先确认终态再操作。
- 回滚后同样写记录，不把“模拟回滚”写成“生产回滚演练”。

---

## 10. 立即停手条件

出现任一条，停止并报告，不要继续发布：

1. 改动超出第 4 节白名单，或夹带视频/账单/迁移/后台等无关 diff。
2. 新增文件未进入 `formal-input-policy.json`，或正式源图缺文件。
3. `typecheck` / `verify` / Linux build 任一失败。
4. 在途任务、lease、permit 非 0。
5. 当前生产 project / release / 镜像 / 容器 ID 与记录不一致。
6. 磁盘 < 10 GiB，或数据库备份不可解码。
7. 容器停止/启动终态未知，或出现重复服务/网络别名冲突。
8. 需要读取、打印或复制密钥/环境变量内容。
9. 本地无法完成登录或关键视觉验收。
10. 设计与现有业务规则冲突，且无法在不改逻辑的前提下落地。

---

## 11. 回执格式

完成后只回执事实，不写“应该”“大概”：

```text
发布结论：成功 / 失败 / 已回滚 / 停在某阶段
设计源：.codex-tmp/ui-refresh-20261027/reference/
改动文件：逐个列出（新增/修改/删除）
未改：api / lib / prisma / env / package / compose / Caddy
本地验收：typecheck、lint、测试、截图路径、未覆盖项
正式源：manifest sha256、stage/verify/typecheck 结果
构建：镜像 digest、tag、45/45 页、安装校验
生产：project、release.json、web/worker ID、重启次数
发布后：health、页面、401/no-store、worker 稳定、日志
favicon：线上 icon.png/apple-icon.png 哈希、HTML 引用 hash、无痕窗口结果（旧图标=缓存则如实标注）
真实功能回归：逐项通过/未做
回退：旧容器/镜像是否保留，是否实际回滚
未完成：真实用户验收、WorkBuddy 宿主、费用对账等
```

---

## 12. 参考

- 设计与实施规范：`.codex-tmp/ui-refresh-20261027/reference/HANDOFF.md`
- 当前生产记录：`docs/deployment/2026-10-27-original-security-release.md`
- 正式构建说明：`docs/deployment/2026-10-25-formal-staged-build.md`
- 发布手册（历史基线，compose 部分已过时）：`docs/deployment/release-runbook.md`
- 正式源基线：`.codex-tmp/functional-recovery-security-20261027/source`
- 构建/切换脚本模板：`.codex-tmp/functional-recovery-security-20261027/`

