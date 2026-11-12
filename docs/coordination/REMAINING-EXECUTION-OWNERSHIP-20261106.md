# Lampstage 剩余执行职责接管清单

**最新状态覆盖（2026-11-08）**：本文件下方的 billing 阻塞、Hermes 当前统筹、67/59 文件包身份和“prepare 前等待 standard”均属于历史快照。当前统筹是 Codex，billing/readiness 已有 standard/临时报价10/可用回执，68 文件 adapter 修复候选已安装，当前只等待同一 WorkBuddy 连接的真实宿主握手。职责边界和禁止 submit/生成/重试的规则仍有效，当前事实以 `docs/coordination/current.json` revision 41、`journal.jsonl` 最新记录和稳定基线为准。

## 2026-11-06 Codex 接回更新

用户已明确要求 Codex 接回统筹并恢复其它执行对话。当前协调写入权已切换为 Codex（见 `current.json` revision 14）；Hermes 的接管记录继续保留为历史证据。网站、Skill、WorkBuddy 三个执行对话均已收到恢复消息并完成第一轮动作。

- **网站**：认证账号级只读入口已确认可用；回执为 `billing.mode=internal_test`，`standard_price_requires_configuration=true`，标准 `platform_credits` 报价未配置或未确认；两个视频模式 readiness 均为 `single_call_worker_unavailable`。远端容器环境变量核查因命令引号错误未完成；没有生产写入。
- **Skill**：只在 `video-production-director/` 内完成接回文档和独立复核；16 项专项、14 项真实绑定检查、两段 `plan_review` 和文档完整性检查通过；没有供应商调用。
- **WorkBuddy**：只读对账完成；仍无新 billing 回执，历史 prepare 两次均在报价前 `invalid_request`；本轮没有重复调用、重传、submit 或生成。
- **OpenCode**：属于外部执行面，本应用不能直接唤醒；本地 closeout 证据保留，后续续行仍需用户手动发送。

当前唯一闸门是标准报价配置与 worker readiness。未取得新鲜标准报价回执前，WorkBuddy 不得 prepare；不得 submit、生成、下载、重试或改 Token/生产配置。所有执行者都必须保存文件、测试、外部调用和停止原因，未来再次交接时从 `current.json`、`journal.jsonl` 和仓库外备份恢复。

更新时间：2026-11-06 15:02:21 +08:00

本清单补足 OpenCode 本地任务完成后仍未自动转移的执行职责。它是治理/交接文件，不是生产授权，不替代用户手动发送任务。

## 一、接管原则

1. OpenCode 已接管的只是指定本地开发、测试、候选整理和 closeout；不等于接管网站生产运维、数据库、腾讯云发布或 WorkBuddy 原生工具。
2. 原负责人在新执行者完成“明确接单 + 能力/权限确认 + 第一次实际验证”前继续保留责任，不能因为写了交接文件就形成无人负责。
3. 同一职责同一时间只有一个写入/执行者。未完成交接前，原负责人和新执行者都不能双写。
4. Hermes只做统筹、交接、证据核验和状态记录；不自动派发、不后台启动、不替执行者调用外部平台。
5. 所有新任务由用户手动发送。本文只提供收件人、范围、停止条件和验收标准。

## 二、职责总表

| 职责 | 当前负责人 | 当前状态 | 已接管范围 | 尚未接管/禁止事项 | 缺少的能力或权限 | 接管成功的证据 |
|---|---|---|---|---|---|---|
| Lampstage统筹、需求、验收、连续性 | Hermes | **已接管并核验** | `STATUS.md`、`HANDOFF.md`、`DECISIONS.md`、`current.json`、`journal.jsonl`、接回与验收 | 不写业务代码，不代发任务，不做生产/数据库/付费操作 | 无新增权限要求 | `docs/coordination/HERMES-ACCEPTANCE.md`、`current.json` revision 11；实际HEAD、C0/C5/D4和processor证据已核 |
| 指定本地开发/测试/候选整理 | OpenCode | **已接管并完成本轮本地收尾** | processor跨PID回归、C0/C5逐项处置、D4 candidate-only复核、选择性文档提交 | 不代表网站生产运维，不代表WorkBuddy原生工具可用，不得自行部署/改数据库/调用真实平台 | 本轮无缺口；后续新范围仍需用户手动发送 | 最终HEAD `92b0874`；processor 12/12、C0 1600→1599+1排除、C5 183条0 unresolved、D4 candidate-only通过；报告 `docs/opencode/2026-11-06/LOCAL-CLOSEOUT-20261106.md` |
| 网站/API/worker/数据库/腾讯云生产运维 | 原网站负责人对话 `01a187f7-cf98-7b61-a0d1-23e1fa2f9514` | **仍由原负责人负责，未转给OpenCode** | 网站源码、API、worker、已授权数据库、腾讯云发布和回滚仍归网站负责人 | OpenCode不得代替其发布、改生产数据库、改生产配置或判断线上现状；Hermes不代操作 | 需要网站负责人实际接单；如涉及生产，只能使用其已授权的网站/云/数据库入口 | 原负责人明确接单具体任务、给出真实只读/发布能力证明；发布则需runbook、源码/镜像、备份/回滚和线上核验收据 |
| 账号计费模式与标准价格只读核查 | 原网站负责人对话 | **等待用户手动发送；未核验** | 只核当前账号的计费模式、标准报价是否配置、报价阻断字段；只读、不改配置 | 不改计费模式、不改价格、不改Token、不调用submit/生成；不能把余额当报价 | 需要能看到平台/账号 billing capabilities 的只读投影，或由平台负责人提供脱敏只读回执 | 新鲜回执至少包含 `billing.mode`、`standard_price_requires_configuration`、当前报价规则/状态；确认不再以 `internal_test` 阻断且标准价格已配置；记录时间和来源，不含密钥 |
| WorkBuddy原生专家宿主、customer MCP、真实prepare/生成证据 | WorkBuddy专家对话 `01a1a1c5-2de9-7df1-b98a-e522a262132c` | **仍由原负责人负责，等待前置条件** | 原生连接、认证、预算只读核对、冻结输入接线、一次prepare、后续真实submit/生成/审片（均须另过门） | OpenCode没有原生WorkBuddy工具；WorkBuddy在计费核查前不得prepare；本轮prepare后不得自动submit/生成；不得重新上传guide | 需要原生customer MCP工具命名空间、认证、预算投影、已核guide资产ID/SHA；本轮还依赖网站负责人先确认计费配置 | ①明确接单当前D2；②`vrd_check_connection`/`vrd_budget_status`/`vrd_call_record`真实回执；③前置通过后一次prepare返回正整数quote、`unit=platform_credits`、`billing_mode=standard`、`request_sha256`；④本轮submit=0、generation=0、upload不增加 |
| `video-production-director/` Skill实现与测试（不属于已核OpenCode closeout的范围） | Skill原接替对话 `01a1a1cc-7f96-75f2-a486-0498b38b5300` | **仍由原负责人负责；当前无新派工** | Skill目录的独立实现、契约、测试和目录交接，除非用户明确把具体范围交给OpenCode | 不因OpenCode完成本地closeout就默认转移；不与OpenCode双写同一文件 | 新任务需明确文件范围和唯一写入者 | 原Skill对话明确接单，给出实际差异、测试和版本；统筹核验后才改变owner |
| 生产发布/回滚放行 | 网站负责人 + 用户授权；Hermes验收 | **未授权、未启动** | 只有网站负责人按runbook执行，Hermes做证据验收 | candidate-only不能发布；OpenCode/WorkBuddy/Hermes均不能自行部署 | 固定生产源码/镜像、备份、回滚点、runbook和用户手动任务 | 发布前后完整收据、线上健康和功能核验、回滚信息；不能用typecheck或candidate-only代替 |

## 三、本轮 billing 任务的唯一顺序

### 第一步：网站负责人只读核查

- 收件人：原网站负责人对话。
- 动作：只读核查当前账号的计费模式和标准价格配置。
- 不做：不改计费模式、不改价格、不改Lampstage Token、不prepare、不submit、不生成。
- 停止条件：没有只读能力、字段无法确认、平台返回unknown，均报告阻塞，不猜、不改配置。
- 合格结果：提供脱敏的当前字段和值、核查时间、来源和结论；不得包含密钥、账本正文、签名URL或私密授权正文。

### 第二步：WorkBuddy只做一次原冻结请求 prepare

只有第一步明确确认标准报价配置有效后，才由用户手动把任务发送给WorkBuddy。

- 使用当前D2冻结输入、原request ID、原prompt、原六张参考图顺序和已上传guide资产；不重新上传。
- 只执行一次prepare。
- 必须取得：正整数quote、`unit=platform_credits`、`billing_mode=standard`、`request_sha256`。
- 本轮禁止：submit、生成、下载、重试、换request ID、改prompt、改参考图、重新上传guide。
- 如果再次在报价前返回`invalid_request`，立即停止并记录为平台配置仍未修好；不把失败写成免费、不再盲重试。

## 四、可直接由用户手动发送的指令

### 1. 发给网站负责人

```text
【复制粘贴到网站负责人对话】

Lampstage 当前只做 billing 的只读核查，不改任何配置。

请核对当前账号/平台的计费能力，重点返回脱敏结果：
1. billing.mode
2. standard_price_requires_configuration
3. 标准 platform_credits 报价是否已配置，以及当前生效状态
4. 若仍是 internal_test，说明它是否仍会阻断标准报价

禁止：修改计费模式、修改价格、修改Lampstage Token、submit、生成、数据库写入、生产发布。

验收标准：
- 有核查时间和来源；
- 字段值来自当前只读接口/管理入口，不是口头推断；
- 不包含密钥、账本正文、签名URL或私密授权正文；
- 若无法读取或状态unknown，直接报告BLOCKED_READ_ONLY_CAPABILITY，不要自行修配置。

请把回执路径和结论回报给Hermes统筹。该回执只用于决定是否允许下一步WorkBuddy做一次prepare。
```

### 2. 发给WorkBuddy

```text
【复制粘贴到 WorkBuddy 专家对话】

当前任务必须等网站负责人先完成 billing 只读核查并确认标准报价配置有效。未收到该确认前不要调用prepare。

前置通过后，本轮只做一次原冻结请求的prepare：
- 使用当前D2冻结输入、原request_id、原prompt、原六张参考图顺序；
- 复用已经确认的guide资产，不重新上传；
- 不改request_id、prompt、参考图、时长或额度；
- 不submit、不生成、不下载、不重试。

prepare成功时只回报脱敏摘要：
- quote/preview.credits：正整数且不超过本段10；
- unit=platform_credits；
- billing_mode=standard；
- request_sha256存在；
- 输入摘要与冻结请求一致；
- submit=0、generation=0、upload不增加。

如果报价前再次返回invalid_request，立即停止，记录为平台配置仍未修好；不要换参数、换request_id、重新上传或绕过报价门。

请回报实际工具、时间、请求ID、quote/request_sha是否存在、调用次数和停止原因，不要发送密钥、原始响应或账本正文。
```

## 五、接管成功判定

只有同时满足下面三项，才把某项职责从原负责人转为新执行者：

1. 新执行者明确确认了任务、工作区、输入和禁止动作；
2. 新执行者具备本职责需要的真实工具/只读权限/安全入口；
3. 新执行者完成第一次可核验动作并留下路径、时间、结果和限制。

在这三项完成前：

- 网站生产运维仍归原网站负责人；
- WorkBuddy原生执行仍归原WorkBuddy对话；
- Skill实现仍归原Skill对话（除非用户对具体文件范围另行指定OpenCode）；
- OpenCode只保留已核验的本地开发/测试/候选整理范围；
- Hermes继续维护唯一治理记录，不代执行。

## 六、当前明确不做

- 不重做OpenCode已经通过的processor/C0/C5/D4 closeout；
- 不把OpenCode的HEAD或candidate-only输出当作生产发布；
- 不让OpenCode代替网站负责人核生产账号计费配置；
- 不让WorkBuddy在计费核查前重复prepare；
- 不submit、不生成、不重新上传guide；
- 不修改Token、数据库、生产policy、连接配置或权限；
- 不自动向任何执行对话发送任务。
