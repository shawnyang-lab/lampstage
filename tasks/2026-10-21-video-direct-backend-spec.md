[执行中]
# SPEC S3：视频生成直连 RunningHub 官方 API（生产链路去 Hypit）

> 2026-10-25 最新：单次调用已补当前公开 14 项输入证据、生产工厂和独立 readiness，见[本轮记录](2026-10-25-direct-production-factory.md)。保持默认关闭；未部署、未修改真实配置或付费。其他视频路径尚未迁移，S3 整体继续执行中。下方未装配/未核验说明属于各自历史时点。

日期：2026-10-21
对应 PRD：[主PRD](../docs/product/2026-10-21-lampstage-platform-prd.md) CR08、§0自有能力、§4正式运行规则。旧§4/§6见主PRD历史快照。
前置：[S0 版本基线](2026-10-21-release-baseline-spec.md)

> **当前正式运行边界**：以[B02 §3](2026-10-25-b02-contract-spec.md)和[B02a实施卡](2026-10-25-round02-implementation.md)为准。正式新任务仅走明确启用且就绪的direct通道；旧任务保留身份与结果读取，不能在正式模式继续或重新启动旧制作。该决定覆盖下方原方案“已有任务继续用原来的Hypit后端走完”；保留历史代码不等于允许其进入正式镜像或运行。
关联：`tasks/LAMP-C31.md`（去 Hypit 评估，[待执行]）、`tasks/LAMP-AGENT-VIDEO-W2.md`（直连运行时，[待验收]）、[S2 号池](2026-10-21-runninghub-account-pool-spec.md)

## 0. 为什么做

- 现在生产上的三条视频路径（三参考、六参考、单次调用）都是通过 `lib/video/hypit-runner.ts` 拉起 Hypit CLI 提交的。`@hypit/hypit` 的授权禁止多租户和 SaaS 用途；衍生作品必须沿用同一授权，并且不得用于商业获利（`THIRD_PARTY_NOTICES.md` §2）。
- 用户已确认拿不到官方许可，另一个对话框在做"借鉴复刻 Hypit skill"。按 `LAMP-C31.md` §0 的分析，复刻产物有被认定为衍生作品的风险，本 SPEC **不依赖**它。
- 仓库里已经有我方自写、没有读过 Hypit 源码的 RunningHub 直连实现：
  - `lib/video/backends/*`：协议层、注册表，以及"确定未提交 / 已受理 / 不明"三态判定（Wave 1，2026-10-16 已离线验证官方协议）；
  - `lib/video/backend-runtime/*`：持久化运行时，包括租约、fence、permit、候选收取（Wave 2，[待验收]，有隔离 PostgreSQL 测试）。
- 两份 README 都写明：还没接入生产，`enabledModes` 为空，真实应用的节点映射还没验证。

本 SPEC 要做的，就是把这套自有实现**接入生产 Worker**，按路径逐条替换 Hypit。

## 1. 目标

1. 新视频任务可以选择直连后端（`runninghub-direct`）完成提交、查询、取回产物，全程不调用 Hypit CLI，也不 import `vendor/hypit`。
2. 后端绑定在任务上：已有任务继续用原来的 Hypit 后端走完，新任务按配置用默认后端。
3. 直连后端从号池（S2）选号；在 S2 上线之前，先用单账号配置（account01 的直连身份，**与 Hypit 的 account01 运行配置分开**）。
4. 三条路径都切换完、各自验收之后，移除 Hypit 依赖。

## 2. 非目标

- 不做模板合成（HyperFrames）。拼接继续用现有 `assembleVideo()`（FFmpeg）。
- 不改对外 API 和 MCP 的请求、响应格式。
- 不改提示词和候选审核规则（这些属于 2026-10-18 PRD 的范围）。

## 3. 设计要点

### 3.1 接入点

- 在 `lib/video/processor.ts` 的分发入口（第 76–78 行）之前，按 `job.data.backendId` 决定走哪条路：
  - 没有这个字段，或值为 `hypit-*`：走现有路径，行为逐字节不变。
  - 值为 `runninghub-direct:*`：走新的 `lib/video/direct/*`。这一层是新写的适配，内部调用 `backends/runninghub.ts` 和 `backend-runtime/*`。
- 新建任务时，后端由环境变量 `VIDEO_DEFAULT_BACKEND` 按路径决定，例如 `single_call=runninghub-direct`。没配置时默认 Hypit，也就是保持现状。

### 3.2 应用映射（必须有证据）

每个 AI 应用都要提交一份映射配置，放在服务端私有配置里：`webappId`、`nodeId`、`fieldName`、取值规则，以及证据来源。证据只能来自以下途径：

1. RunningHub 官方文档；
2. 用户在 RunningHub 控制台里看到的应用节点信息，截图或导出文件放到 `.codex-tmp/`；
3. 一次授权过的**只读**查询。

**禁止**为了拿到节点映射去读 Hypit provider 源码（`vendor/hypit/packages/**`、`node_modules/@hypit/**`）。拿不到证据就停下报告。

已知应用 ID（出自我方文档，没有读 Hypit 源码）：三参考 AI App `2102538614549868545`（`vendor/hypit/README.md`），六参考 AI App `2104148114306322433`（`docs/deployment/2026-10-15-sixref-runtime.md`）。

### 3.3 提交结果三态（沿用 `backends/README.md`）

- `definite_not_submitted`：在发送之前就被拦下，或者收到了白名单里的明确业务拒绝 → 可以释放名额，可以重新选号。
- `accepted(taskId)`：立即用 CAS 写入绑定；之后只按这个 taskId 查询。
- `submission_unknown`：保留名额，任务进入 attention，人工核对；**永远不自动重投**。

### 3.4 素材上传

参考图和源视频怎么传给 RunningHub，按官方 `/openapi/v2/media/upload/binary` 或 `/task/openapi/upload` 的文档实现。上传是否收费、文件保留多久，都要在执行记录里附上文档原文。

### 3.5 产物收取

沿用 `backend-runtime` 的候选收取器：只走 HTTPS、校验域名、不跟随重定向、有字节上限、做媒体探测、存储只新建不覆盖。收进来的候选必须经过现有审核才能进入合成。

## 4. 阶段与验收

### 阶段 A：接线（离线）

1. 后端分发、`VIDEO_DEFAULT_BACKEND`、直连 Worker 适配、单账号直连身份的配置读取（环境变量引用名，例如 `RUNNINGHUB_DIRECT_KEY_01`）。
2. 测试：
   - 用假 transport 跑通单次调用的 accepted → completed → 收取 → 交付全流程；
   - unknown 时不重投；
   - 未配置默认后端时，现有全部视频测试的结果数量完全一致；
   - Hypit 任务不会被直连路径接走。
3. 验收：typecheck 通过；视频测试的实际输出贴进执行记录。

### 阶段 B：单次视频调用的真实验收（需要用户授权：预算、次数、测试素材）

1. 用和旧链路相同的输入，各跑一次直连和 Hypit，对比时长、分辨率、帧率、画面，以及**RunningHub 实际扣费**。
2. 通过后，把 `single_call` 的默认后端设为直连，但只给内测账户开放（`credits_unlimited` 或白名单）。

### 阶段 C：六参考切换

节点映射需要证据，然后重复阶段 B 的做法。2026-10-18 PRD 里的时长和起态等契约照样适用。

### 阶段 D：三参考切换，移除 Hypit

1. 等三参考的存量任务全部进入终态，或者用户决定停用三参考这条路径。
2. 移除：`apps/web/vendor/hypit/`、`infra/tencent/Dockerfile` 里的 `@hypit/hypit` 全局安装和 vendor 的 `npm ci`、`package.json` 的 `video:test` 里的 vendor 测试、`hypit-runner.ts` 以及引用它的代码。
3. 在 `THIRD_PARTY_NOTICES.md` §2 记录"已移除"及移除日期。
4. 验收：在镜像里执行 `grep -ri hypit` 只剩下历史文档里的提及；重新构建镜像、视频冒烟测试都通过。

## 5. 授权与红线

- `AGENTS.md` §4.1 的 clean-room 规则是最高优先级。执行记录必须声明"用于复刻目的触碰 Hypit 源码：否"。
- 另一个对话框的 Hypit 复刻产物，只有按 PRD §6 过了授权关卡，才能作为参考或合入。
- 不 commit、不 push、不部署；不读密钥；阶段 B、C 的付费调用必须由用户书面授权。
- 本 SPEC 不改 Prisma schema。如果需要加字段，标准做法是放进 `VideoJob.data` 的版本化 JSON；必须加列时停下来提出。

## 6. 需要用户拍板

1. 阶段 B 的预算、次数和测试素材。
2. 三参考路径是迁移到直连，还是直接停用（它依赖首尾图准备，成本更高）。
3. 另一个对话框的复刻产物和本 SPEC 怎么分工。

## 执行记录

### 2026-10-25：单次调用离线接线待验收

已按用户授权合入 WO-003 最小补丁，并增加 `lib/video/direct/` 单次调用适配：任务路由固定、选号后精确账号身份、占槽/绑定同事务、一次性门禁、轮询、unknown 隔离、回执恢复、候选收取及退款交付。既有无字段/Hypit 路由保持原分发，没有把 Agent 审批伪造到单次调用上。

实际文件、验证命令/输出、失败与修正、保护清单见[本轮执行记录](2026-10-25-direct-pool-offline-wiring.md)。离线验证包含真实 v2 协议适配器与假 HTTP transport，不使用真实节点、密钥或网络服务。

真实应用节点/可选图槽与上传字段仍需证据，生产工厂、凭据解析和 readiness 未装配，公开直连入口保持关闭；因此 S3 整体仍执行中，阶段 B–D 未开始。不部署、不付费、不改 schema。用于复刻目的触碰 Hypit 源码：**否**。
