# WorkBuddy 记录评估与 Lampstage 调整清单

日期：2026-10-15。负责人：项目统筹。执行对话：腾讯云部署、Expert、网页设计。

本文件是问题评估与任务清单。勾选只表示已有证据完成；未勾选项目尚未实施。原始制作记录保留原貌，不将本次评估改写成已上线或已生成成功。

后续执行更新：用户批准的草稿生命周期调整已于 2026-10-15 17:59 发布，详见 [当前实现与验收](2026-10-15-video-draft-lifecycle.md)。相关实现状态以该记录为准；下文保留最初评估快照。草稿配额分离已解除本次名额阻塞，无需直接取消 5 个近期探测草稿。输入字符、Windows 路径与媒体字节治理等其余事项仍未混入本次发布。

## 1. 结论与需要纠正的判断

应优先修复作业生命周期、统一输入契约和实际连接路径。只调高上限、只加一条换行正则，不能解决整条故障链。

用户随后补充服务器容量问题。产品方向更新为：默认在本地保存未提交编辑，明确提交时才创建服务器任务；服务器 draft 仅作为旧接口兼容和短暂内部状态。10 个作业数量限制不能替代真实存储用量管理。新增容量分析及保留策略见 [容量与密钥撤销补充说明](2026-10-15-capacity-and-api-key-revocation.md)。本文件 B1 中的草稿配额分离适用于仍保留的兼容路径，不能理解为必须继续提前创建服务器草稿。

| 事项 | 核对结果 | 对调整方案的影响 |
| --- | --- | --- |
| “账号上限是 5” | 本地与线上运行代码均为 `VIDEO_JOB_LIMIT = 10`；腾讯云部署对话只读核实该账号 6 draft、3 attention、1 review、1 completed，其中 10 个被计数 | 原有 5 个非终态加新 5 个探测草稿达到 10；不能把 10 当作新提额目标 |
| 草稿占配额 | API 和网页登录创建路由均统计 `status notIn [completed, failed]`，draft/review/attention 都计入 | 生命周期缺陷成立；新增 cancelled 必须同步修改计数口径，不能只加按钮 |
| 换行规则 | `six-reference-plan.ts` 的 `label()` 对分段指令、前态、后态及参考标签均拒绝 C0/DEL 控制字符 | 不仅是 LF/CR，也包括 Tab 等；各入口应使用同一规则 |
| “400 产生废作业” | API 先解析输入，后查询额度，最后 create | 无效请求本身不会创建草稿；占额度的是诊断中返回 201 的有效探测单 |
| 全局指令 2000 / 标题 80 | API 当前会 `slice()` 静默截断；网页登录路径会拒绝超长输入 | 应统一拒绝并明确字段，不能静默丢掉用户约束 |
| 原生密钥弹窗 | 源包已有 `dependencies.mcpServers` 和 `x-workbuddy.auth.type=token/tokenSchema` | 不应盲目添加第二套声明；检查实际安装版本、已连接配置、宿主版本与入口 |
| 本地预校验是否生效 | 默认安装连接走远程 HTTP；Expert 进一步核实本轮项目辅助脚本实际调用过本地桥接 | 本轮确实受本地校验缺口影响，但修复还应覆盖默认 HTTP 路径，不能只修一种入口 |
| 3 路与 10 单 | 前者是供应商账户提交并发，后者是 Lampstage 用户未结束作业容量 | 分开定义、展示、测试；本次不能放宽付费并发限制 |
| 六图已经就绪 | `job_payload.json` 有 6 个引用；`assets.json` 仍登记 5 个，REVIEW_RECORD 写第 6 张待上传 | 需要只读核对第 6 个资源归属、可读性及准备快照；不能仅凭 payload 声称全部 ready |
| 0 RH | 原记录仅声明本轮未付费，另载历史累计 4043 RH，旧失败单费用仍未知 | 不把本轮 0 误写成项目总成本 0，不保证此次解除后一定能产出合格成片 |

源码证据位置：

- `apps/web/app/api/v1/video-jobs/route.ts`
- `apps/web/app/api/videos/projects/route.ts`
- `apps/web/lib/video/types.ts`
- `apps/web/lib/video/six-reference-plan.ts`
- `apps/web/lib/mcp-tools.ts`
- `workbuddy-expert/lampstage-creative-expert/scripts/lampstage-http.mjs`
- `workbuddy-expert/lampstage-creative-expert/.mcp.json`
- `workbuddy-expert/lampstage-creative-expert/.codebuddy-plugin/plugin.json`
- `docs/implementation/2026-10-15-six-reference-video.md`

已完成本地纯解析复核：原正式 payload 的 6 个引用、3 个分段通过；分别只向三个分段文本追加 LF 或 Tab，6 个变体全部被拒绝。该检查未访问数据库、网络、密钥或上游生成接口。复现脚本：`.codex-tmp/coordinator-20261015/verify-input-contract.ts`。

## 2. 固定规则：凭据不经过聊天

- [x] 已写入 `C:/Users/boss0/.codex/AGENTS.md` 用户级规则。
- [ ] Expert 主提示词、接入说明和网站帮助同步这条规则。

API Key、Token、密码及其他凭据不得要求用户粘贴到聊天输入框。使用宿主实际支持的原生凭据弹窗、连接器凭据表单，或由用户在聊天以外填写受支持的 secrets 配置字段。弹窗不出现时排查声明、安装状态和版本；不得改为索要明文密钥，也不得声称存在未验证的弹窗。配置检查只输出“是否已配置、鉴权是否成功”，不输出值，不将值写入日志、截图、报告或安装包。

公开 `health/capabilities` 只说明服务可达或能力状态，不能证明密钥有效。鉴权检查使用受保护的只读接口，不通过新建作业验证密钥。

官方依据：[Expert 内置 MCP 与 Token 表单](https://open.workbuddy.cn/docs/expert)。已有连接的依赖不会在每次召唤时重新引导。独立连接器另用 [Connector Token 模式](https://open.workbuddy.cn/docs/connector)，不要把其 `auth_mode/token-schema.json` 与 Expert 的 `x-workbuddy.auth.tokenSchema` 混为一套配置。声明存在不等于本机弹窗行为已经验收。

## 3. P0：腾讯云部署——先解决作业无法退出

### B0：核对实际配额和现有 5 个探测草稿

- [x] 腾讯云部署对话已只读核对（北京时间 2026-10-15 16:05 快照）：线上上限 10，该账号 6 draft、3 attention、1 review、1 completed，active 10；生产 VideoPermit 为 0 条。
- [x] 腾讯云部署对话已核对下列 5 个探测草稿：均无租约、提交意图、生成回执及 permit，具备定向取消的条件。实际变更时仍须在事务中重新检查，不能依赖本次快照。

```
cmv8vr1c60024po0jr5e8yhmv
cmv8vrgth0028po0jsfcm87hc
cmv8vrhz8002apo0jeat6gtmp
cmv8vrj5i002cpo0jdk4pv5m6
cmv8vrkdp002epo0jld2sb7ee
```

- [ ] 解锁优先使用修复后的软取消流程，只处理经证实的未提交探测草稿，保留输入和审计记录。
- [ ] 若上线前必须应急处置，先生成包含上述检查条件、前后数量和回滚记录的精确操作单；本次评估不执行数据库清理或提额。
- [ ] 不把旧 attention/unknown 作业直接标失败；它们可能对应仍需收取或核账的上游任务。

### B1：生命周期和容量口径

修改 `apps/web/lib/video/types.ts`；新增 `apps/web/lib/video/job-lifecycle.ts`、`apps/web/lib/video/job-quota.ts`；由 API 与 session 路由共用。

- [ ] 增加 `cancelled` 终态，保留历史记录，不物理删除素材和作业。
- [ ] 将纯 draft 与执行中作业分开计数。推荐 active 状态显式列举：queued、preparing、review、generating、assembling、attention；completed、failed、cancelled 不计 active。
- [ ] 对未识别状态保守计入容量并拒绝取消，避免新旧版本状态差异造成绕过；将来启用 expired 时同步纳入终态定义和回归测试。
- [ ] 草稿不占 active 名额后，active 容量检查必须移动到 `draft -> queued` 的 prepare 入口，不能仅从创建入口移除限制。
- [ ] 用数据库账户锁/事务完成“统计 + 状态推进”，API 与网页登录两套入口使用同一服务；不能继续先 count、再独立 create/update。
- [ ] 独立草稿数量限制也需“检查 + 创建”原子执行；移动 active 检查不代表创建入口可以放弃并发保护。
- [ ] 草稿保留独立、可配置的数量保护和请求限流，避免无限累积；不得与供应商 3 路 permit 共用计数器。
- [ ] 当前 active 默认容量维持 10；新增状态改变口径后，以服务端返回的 `counted_statuses` 为准。单纯升到 20 仅列作临时缓解，不作为修复验收。
- [ ] 常量修改需要重新构建并发布实际运行的服务镜像；不能承诺“改本地常量立即线上生效”。若改为环境配置，必须核实配置读取及容器更新方式。
- [ ] P1 再加可配置 draft 过期：只转 expired、不硬删除；只适用于未提交且无 lease/permit/回执的草稿。不要把 60 分钟未操作直接应用于等待用户审阅或结果未知的作业。

同时修改：

- `apps/web/app/api/v1/video-jobs/route.ts`
- `apps/web/app/api/v1/video-jobs/[id]/prepare/route.ts`
- `apps/web/app/api/videos/projects/route.ts`
- `apps/web/app/api/videos/projects/[id]/prepare/route.ts`
- `apps/web/lib/video/repository.ts` 及所有终态/可执行判断

### B2：软取消接口

新增 `POST /api/v1/video-jobs/:id/cancel`，以及供网页登录使用的 `POST /api/account/video-jobs/:id/cancel`。先支持纯 draft；后续放开未付费 review 必须另外证明无上游提交。

- [ ] 成功：200，返回 `id/status=cancelled/revision`，保留审计时间与原因；重复取消幂等返回 200。
- [ ] 不存在或非当前账号：404，不暴露其他用户作业。
- [ ] 存在 worker lease、付费提交意图、上游回执、permit 或不是允许状态：409，返回稳定 `error/reason` 和建议操作。
- [ ] 在同一事务中复核状态与 revision、判断无在途操作、修改终态；prepare 与 cancel 竞态只能一个成功。
- [ ] 不宣称取消正在 RunningHub 执行的任务，也不释放 unknown 上游占位。
- [ ] 旧 worker/旧状态读取器升级兼容后再启用新终态。

### B3：可观测配额、列表、可行动错误

- [ ] 新增 Bearer 鉴权 `GET /api/v1/account/usage`、`GET /api/v1/video-jobs?status=draft&limit=20&cursor=...`。
- [ ] 新增 session 鉴权 `GET /api/account/video-jobs`（可同时返回 usage），复用同一查询服务；不能让浏览器拿用户 API Key 再调用公开 API。
- [ ] 列表提供 `id/title/status/stage/created_at/updated_at/progress_updated_at/revision/counts_toward_limit/can_cancel/cancel_blocked_reason` 和 `next_cursor`。分页上限、稳定排序、账号过滤由服务端执行。业务进展时间使用 progress_updated_at，不能将 worker 心跳刷新 updated_at 当作业务推进。
- [ ] usage 至少提供 active count/limit/remaining、draft count/limit、counted_statuses、observed_at。供应商账户 3 路并发单独描述；不返回其他用户作业或供应商账户标识。
- [ ] `429 video_job_limit_reached` 返回 `scope=account/limit/active/remaining/retryable=false` 和实际恢复操作；draft 容量另用 `video_draft_limit_reached`。
- [ ] 只有真正的时间窗口限流才提供有依据的 Retry-After。结构性容量耗尽不能引导循环 POST、换 Key 或固定等待后重试。
- [ ] 复用现有 session 视频列表能力时，先处理 `requireVideoUser` 的 beta 资格门槛；正常账户管理不应因生成内测资格而无法管理自己已有作业。
- [ ] P1 修正 `apps/web/lib/api-key.ts` / `public-api.ts`：鉴权存储故障返回 503，不冒充无效 Key 401。鉴权只读请求可能刷新 last_used_at，应描述为“无建单/生成副作用”，不能宣称完全不写数据库。

## 4. P0：Expert 与后端共同统一输入契约

后端拥有服务端校验与远程 MCP 文件；Expert 拥有安装包、stdio 桥接及其测试。双方先固定同一张契约表，不互改对方文件。

| 字段 | 当前规则及统一目标 |
| --- | --- |
| title | 可选；最大 80；超长 400，不静默截断 |
| 全局 instructions | 可选；最大 2000；不要误套分段“禁止全部控制字符”的规则 |
| segment_plan[i].instructions | 必填非空；最大 1600；禁止 C0/DEL |
| segment_plan[i].before_state / after_state | 必填非空；各最大 400；禁止 C0/DEL |
| reference_assets[i].label | 必填非空；最大 80；禁止 C0/DEL；段内覆盖引用同规则 |
| 引用 ID | 对齐服务端 `^[a-zA-Z0-9_-]{1,128}$`；不重复；合法 role；账号资产归属另由服务端校验 |
| 分段与依赖 | 保留 1–8 段、4/5/6/8 秒、连续覆盖、双向重定时不超 15%、依赖前段且恰一张 start_state |

当前单行约束并非上游模型能力的证明。本次先对齐已有接口；若未来允许 LF/CR/Tab，应作为单独契约变更，验证下游序列化与长度后一起发布，不能悄悄做替换或截断。

- [ ] 后端：将 `SixReferencePlanError` / `VideoReferenceInputError` 扩展为结构化 `field/rule/message`；保留原 `error` 兼容字段。
- [ ] 后端：HTTP API 与 `apps/web/lib/mcp-tools.ts` 返回相同规则；字段精确到 `segment_plan[1].instructions`。不回显完整输入或凭据。
- [ ] P1 提供无建单副作用的 `POST /api/v1/video-jobs/validate`，复用同一解析器检查字段及素材归属；不创建作业、不预留名额、不准备或生成素材。远程调用者可用它验证合同，不再靠探测建单。
- [ ] Expert：在 `scripts/lampstage-http.mjs` 的 preflight 中补齐上述所有约束，而非仅 `/[\r\n]/`。
- [ ] 对齐显式 null 与缺省值、浮点重定时边界的处理；共享合法/非法夹具，避免桥接容差放行而服务器拒绝。
- [ ] Expert：无网络本地校验失败时，能力探测、POST 和上传请求数量均为 0；返回具体字段和修正方法。
- [ ] Expert：实际走远程 HTTP 的安装也要得到精确校验；必须验收实际入口，不能以包中存在脚本为已启用的证据。
- [ ] 同步 HTTP/MCP schema 的 maxLength、pattern、必填字段、错误规则和能力版本。独立分发包可共享契约夹具与版本，不强求运行时引用网站源码。

预期错误示例：

```json
{
  "error": "invalid_video_references",
  "field": "segment_plan[1].instructions",
  "rule": "control_character",
  "message": "本段动作指令包含不支持的控制字符，请改为单行文本。"
}
```

## 5. P0/P1：Expert——连接、恢复和发布

文件所有权：`workbuddy-expert/lampstage-creative-expert/**`、`workbuddy-expert/releases/**`、`scripts/tests/video-*-expert.test.mjs`。

- [ ] E1：对比源目录、ZIP、安装目录、实际运行 MCP 的版本与文件哈希；记录 transport 和有效工具列表，不打印 `Authorization` 或 env 值。
- [x] Expert 对话离线核对：0.4.0 缓存与发布 ZIP 的 16 个文件一致；后续新版本仍需重新验收实际运行路径。
- [ ] E2：核查原生 Token 表单为何没有出现：宿主版本、已连接依赖跳过引导、安装缓存、远程与 stdio 配置切换。现有 token 声明不能重复叠加成一套猜测 schema。
- [x] Expert 对话已核实：源码、市场安装目录和 0.4.0 缓存均有 token 表单；本机 WorkBuddy 5.8.2 含处理代码。当前同名已有连接复用是待验证解释，不能将其写成已经复现的历史根因。
- [ ] E3：在真实宿主里验收首次连接、重连/更换 Key、无凭据、无效凭据四种流程。缺凭据时引导安全设置界面；不向聊天索取。
- [ ] E4：明确远程 MCP 无法读本机绝对路径。本机文件走已安装且实际可调用的 `upload_local_asset`；远程 upload 只接受其合同允许的 URL。若 stdio 尚未启用，明确能力缺口并修安装流程。
- [ ] 修复桥接拒绝合法 Windows 正斜杠绝对路径的问题，测试 `C:/...` 与 `C:\\...`；保留绝对路径、常规文件、格式和大小检查，不能通过删除全部路径校验来修复。
- [ ] E5：收到结构性 429 立即停止创建重试；调用只读 usage/list，按被耗尽的配额提供恢复动作。草稿数量满可取消草稿；草稿已不计 active 时，取消草稿不能宣称释放 active 容量。取消只针对本次诊断草稿或用户选定项目，不擅自清除其他工作。
- [ ] E6：401 使用安全凭据设置和只读鉴权检查；网络超时或提交结果不明时查询原 job/receipt，不重新创建或重新付费。
- [ ] E7：P1 增加 create 幂等键/请求恢复机制（后端配合），避免 POST 响应丢失后重复建单；相同键不同内容应返回 409。
- [ ] E8：主 prompt 与 `skills/jobs-and-assets/SKILL.md`、`skills/video-generation/SKILL.md` 同步恢复流程和密钥规则。根据能力版本判断取消接口是否存在，不能将“永远没有取消接口”写死。
- [ ] E9：发布 0.4.0 之后的新版本；校验源包、ZIP、安装包、运行进程一致。网站公开下载路径归腾讯云部署发布，网页设计不得同时替换安装包。

连续动作默认用前段“已播放审阅且接受”的真实末帧接续；独立镜头不强制串行。保持候选哈希、review token、修改后重新报价与预算授权规则。此次维护不触发付费生成。

## 6. P1：网页设计——最小可自助恢复页面

主要修改 `apps/web/app/account/page.tsx`；建议新增 `apps/web/components/account/VideoJobManager.tsx`、`JobQuotaSummary.tsx`。沿用现有暗黑视觉、语言切换和登录弹窗。

- [ ] 页面增加“视频作业”区域，与 API Key 管理并列；至少能看到使用量/上限、草稿、需处理任务和更新时间。
- [ ] 使用 session API；分页、过滤、取消资格均以服务端结果为准，不能仅凭前端 status 猜测。
- [ ] 纯草稿显示“放弃草稿”，操作前明确具体项目；成功后刷新列表和配额。保留已取消记录可查。
- [ ] 409 显示原因及下一步，重新获取当前状态；不把按钮点击当作已取消。
- [ ] 覆盖未登录、加载中、空列表、网络失败、额度已满、取消中、已取消、不可取消、会话过期。
- [ ] 配额满时说明具体是哪类作业容量，并给相应入口；取消草稿只释放其实际占用的配额。不要写成速率过高、余额不足或建议换 Key。
- [ ] 不将“网站生成/显示密钥”与“WorkBuddy 原生输入密钥弹窗”混成一个功能；网站帮助指向已验证的宿主设置流程。
- [ ] 桌面/手机、中英双语、键盘焦点、加载反馈和状态更新验收；浏览器截图避开密钥显示区域。

UI 开发可使用契约夹具先行；真实联调依赖 B2/B3。后端路由文件归腾讯云部署修改。

## 7. 必须通过的验收

| 编号 | 验收场景 | 通过标准 |
| --- | --- | --- |
| T1 | 正式 payload 与 LF/CR/Tab/NUL/DEL、空白、长度临界值 | 各入口一致；非法输入具体到字段；本地失败 0 请求；API 400 不新增作业 |
| T2 | 全局 2001、标题 81、分段 1601、前/后态 401 | 明确拒绝，不静默截断；边界合法值通过 |
| T3 | 多请求同时 prepare，仅剩 1 个 active 名额 | 仅 1 个成功占位，其余结构化 429；不能超卖 |
| T4 | 同时 prepare/cancel，同一 draft | 只允许一个有效状态推进；被取消任务不得被 worker 执行 |
| T5 | 重复取消、跨账号取消、unknown/已提交任务取消 | 分别幂等 200、404、409；无审计丢失或上游占位误释放 |
| T6 | 作业容量与供应商 3 路并发 | 独立计数；既有 permit 并发与未知回执保护回归通过 |
| T7 | 实际 Expert 安装后缺/错/换凭据 | 原生安全流程可操作，受保护只读接口鉴权，聊天与日志无秘密 |
| T8 | HTTP 与 stdio 实际入口 | 相同字段校验；本地上传工具确实可调用；包版本和运行版本一致 |
| T9 | 结构性 429 | 不循环 POST、不建议换 Key；显示准确数量和可恢复动作 |
| T10 | 账户网页 | 服务端取消结果与数字一致；移动端、登录失效、错误反馈正常 |
| T11 | 历史任务回归 | 原三图/六图、review/attention/reconcile 不被批量改状态；不新增付费调用 |

优先扩展现有测试：`apps/web/scripts/tests/video-sixref-plan.test.ts`、`video-sixref-api.test.ts`、`video-reference-api.test.ts`、`video-permits-postgres.test.ts`、`scripts/tests/video-sixref-expert.test.mjs`。新增生命周期、quota、session/API 权限与竞态测试。

常规命令（在 `apps/web`）：`npm.cmd run typecheck`、`npm.cmd run video:test`、`npm.cmd run build`；数据库与媒体测试使用现有隔离夹具，不能向生产建单。新行为需有针对性失败用例和通过证据；上线前核对 web/worker 的目标版本与回滚方案。当前两者镜像不同（web `f5dd14bfd400…`、worker `f098d00b7712…`），本次检查的核心源码一致；发布应逐文件核验清单/哈希，不能仅看 Git 提交号或假定两个镜像完全相同。

## 8. 顺序、交付与本轮制作单恢复

1. **腾讯云部署**核实 B0，固定 B1/B2/B3 接口与状态契约；**Expert**同时完成实际安装/凭据路径核查和预校验方案。
2. **腾讯云部署**实现服务端生命周期、精准错误和只读接口；**Expert**在自己文件范围实现校验、恢复指引和安装修复。
3. **网页设计**按固定契约完成作业管理；后端确认后接入真实 API。
4. 各对话交付修改文件、测试命令/结果、版本和未验证项；统筹核对接口一致性与冲突。生产发布由腾讯云部署唯一负责，统一纳入 Expert 下载包。
5. 真正恢复制作前，核对第 6 图、16.300 秒完整窗口、音频实际听音和预算记录。优先复用已经有效且可修改的正式单；当前 5 个探测单不因“存在”而自动成为正式单。
6. 正式 prepare 后展示冻结参考图、语义分段与当前报价；用户批准此次预算后才 render。前段候选播放接受后续接、逐段审阅、合成和成片验收沿用原流程。

“本地 payload 解析通过”“服务恢复”“本轮 0 RH”“历史案例曾验收”均不等于这次新成片通过。Hypit 本机安全策略问题单独跟踪，不纳入网站缺陷修复，也不建议绕过其策略。

## 来源

- [WorkBuddy 调整建议原文](C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/_work_20261015/Lampstage_机制调整建议_20261015.md)
- [制作与验收记录](C:/Users/boss0/Desktop/05-项目文件夹/hypit/replicate_weixin_20261006/_work_20261015/REVIEW_RECORD.md)
- 同目录 `job_payload.json` 与 `assets.json`（只用于结构和记录一致性检查）
- [既有六图实现与上线记录](2026-10-15-six-reference-video.md)
- [WorkBuddy Expert 官方契约](https://open.workbuddy.cn/docs/expert)、[独立连接器官方契约](https://open.workbuddy.cn/docs/connector)
