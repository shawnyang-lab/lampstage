# Expert 链路连通性核验 + MCP 可观测性缺口

日期：2026-10-13 21:00
范围：`custom-mcp:lampstage` 连接器 → `https://lampstage.com/api/mcp`
结论一句话：**连接层已通（9 工具就绪）；但服务端对 MCP 工具调用零日志，所以"功能跑通"目前不可证实。**

---

## 1. 已证实（连通性）

| 项 | 证据 | 结果 |
|---|---|---|
| 连接器注册 | `~/.workbuddy/logs/daemon.log` `[MCP-AuthDiag] connection-ready` @ 19:53:47 | ✅ `tools: 9`, `totalMs: 4046` |
| 无失败标记 | daemon 状态里 `custom-mcp:lampstage` **不带** `reason=recent-failure`（而 ardot / genie-baas / lighthouse-ops / netdrive 都带） | ✅ |
| 专家包已装 | `~/.workbuddy/experts/custom/<uid>/experts.json` = `["lampstage-creative-expert"]` | ✅ |
| 服务端可用 | `GET /api/v1/health` → `{"status":"ready","checks":{"database":"ready","api_keys":"ready"}}` | ✅ HTTP 200 |
| MCP 端点可用 | `POST /api/mcp` `tools/list`（带真实 key）→ 9 个工具 | ✅ HTTP 200 |
| 密钥有效 | key hash `013958831e38…` == `ApiKey` 表第 4 行 `lmp_live_2DUZPNC…`，`revoked_at` 为空 | ✅ |

`GET /api/mcp` 返回 **405** 属正常（streamable-http 不做 SSE GET），授权诊断里 `challengePresent:false`、
`resourceMetadataPresent:false` ⇒ **`075ad2f` 的修复确实生效了**，客户端不再被引向 OAuth 发现。

---

## 2. ⚠️ 未证实 / 缺口

### 2.1 缺口一（最重要）：MCP 工具调用全链路无日志

- 客户端 `daemon.log`：只有 **McpAuth** 的授权诊断，**没有工具调用记录**；9 个工具名（`capabilities` /
  `upload_asset` / `create_image_job` / `create_video_job` / `prepare_video_job` / `render_video_job` /
  `get_job` / `download_output`）出现次数 **全部为 0**。
- 服务端 `ToolCallLog` 计数 **= 0**，但**这个 0 什么都不证明**：
  `lib/tool-log.ts` 的 `logToolCall` 只被 4 个模块调用 ——
  `lib/lamp-profile.ts`、`lib/prompt-planner.ts`、`lib/providers/openlux-images.ts`、`lib/scene-quality.ts`，
  **全是服务端分析/图片供应商链路**。`ToolCallLog.ToolName` 的联合类型只有
  `lamp_profile | prompt_planner | nano-banana | gpt-image-2 | scene_quality` ——
  **枚举里根本没有 MCP 工具名，`/api/mcp` 一次都不写。**
- Caddy **未配访问日志**（`docker logs tencent-edge-1` 无 access 记录）⇒ HTTP 层也没有痕迹。

⇒ **后果**：客户调了什么、成功没、耗时多少、烧了多少钱，**现在两边都读不到**。
对收费平台这是硬缺口，也是"逐单毛利算不出"的前置条件。

### 2.2 缺口二：日志无法归因到具体 key

`lib/mcp-auth.ts`：

```ts
export type McpAuth = { ok: true; userId: string } | { ok: false; status: 401 | 503; message: string };
```

成功分支 `return { ok: true, userId: key.user_id }` —— **丢掉了 `key.id`**。
一个用户可持有多把 key（本库现有 4 把、其中 2 把已吊销），没有 `keyId` 就区分不出是哪把在用。

（`apiKey.update({ last_used_at })` 是 `void ... .catch()` fire-and-forget，只能证明"用过"，
不能证明"调了什么"。）

### 2.3 缺口三：`health` / `capabilities` 无副作用但同样无记录

`tools/list`、`health`、`capabilities` 不产生业务数据，却正是排障时最需要的证据
（"客户端到底连上了没"）。当下只能靠客户端日志反推。

---

## 3. 建议的最小改动（未执行，待授权）

表、索引、读取接口**都已经存在**，缺的只是"接线"：

| 文件 | 改法 |
|---|---|
| `lib/tool-log.ts` | `ToolName` 联合类型扩展 MCP 通道（如 `mcp_health` \| `mcp_create_image_job` \| … 或统一 `mcp_tool` + `model` 字段放工具名） |
| `lib/mcp-tools.ts` | 在 `dispatchMcp` 的 `tools/call` 分支包一层计时 + 成败，走 `logToolCall`（沿用 fire-and-forget 语义，**不得影响主流程**） |
| `lib/mcp-auth.ts` | `McpAuth` 成功分支补 `keyId: string`，日志据此归因 |

- 读取端现成：`apps/web/app/api/admin/tool-logs/route.ts`（已有 `findMany`）
- 纯增量、不改对外行为、不改 DB 结构（`ToolCallLog` 列已够用）
- 代价：1 次提交 + 1 次 redeploy

**判断**：Codex 说"先跑通、确认功能没问题，再做隐藏"。方向对，但**"跑通"必须先有判据**——
否则 Expert 跑完了我们也只能说"客户端没报错"，而无法回答"它到底调了几个工具、哪个失败了"。

---

## 4. 顺带发现（另案，不属本次）

1. **客户端工具缓存里坐实了供应商泄漏**：`~/.workbuddy/mcp-tool-list.json`（键 `a7f1efce0d36ce717c6b66237c68eaf2`）
   缓存了 9 个工具的描述，其中 `render_video_job` = `"Render an approved video through Hypit"`。
   ⇒ 泄漏确实抵达**客户侧工具列表**（客户机器同理），与 `docs/product/2026-10-13-vendor-name-scrubbing.md` 的清单一致。
2. **明文 key 会被回写 `~/.workbuddy/mcp.json`**：对比三个版本可见
   19:08 手写明文 → 19:29 换成专家包声明式（`Bearer ${LAMPSTAGE_API_KEY}` + `x-workbuddy.tokenSchema`）
   → **19:40 `x-workbuddy` 块被剥掉、换成解析后的明文 key**。
   形态是"连接流程消费声明后回写"。⇒ **客户机器上 key 会明文落盘**（凭据卫生问题，值得写进客户文档）。
3. 19:08 那一版用的 `lmp_live_xNrH7Ou…` 已在 10:59:19 **吊销**（与 `ApiKey` 表第 2 行吻合）——
   即：**旧 key 失效后并未导致连接断开**，说明 19:53 的连接用的是当前这把有效 key。

---

## 5. 复现命令

```bash
# 服务端
curl -s --noproxy '*' https://lampstage.com/api/v1/health
curl -s --noproxy '*' -X POST https://lampstage.com/api/mcp \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 库内证据
ssh -i ~/.ssh/lampstage_deploy_ed25519 ubuntu@<PROD_SERVER_IP> \
  'sudo docker exec tencent-db-1 psql -U lampstage_admin -d lampstage -A -F"|" \
   -c "SELECT name,key_prefix,left(key_hash,12),last_used_at,revoked_at FROM \"ApiKey\" ORDER BY created_at;"'

# 客户端
grep "custom-mcp:lampstage" ~/.workbuddy/logs/daemon.log | tail -8
```

⚠️ `ToolCallLog` 与业务表计数请用**单引号**包 SQL（在 `ssh '...'` 里写 `\047` 会被 psql 当语法错）。
⚠️ 注意：查 `ApiKey.last_used_at` 会**覆盖**上一次的值 —— 本次核验时我的一次 curl 就把它改写成了 20:58:39。
若要用它当"Expert 用过没有"的证据，**必须先查再用**，别边测边查。

---

## 6. 缺口已闭合：MCP 调用日志上线并验证（提交 `d3df837`）

用户授权后按 §3 的方案实施，**未改 DB 结构**（`ToolCallLog.tool` 是 `String` 而非 enum，无需迁移）。

部署后实测（`initialize` / `tools/list` / `tools/call health` / `tools/call get_job` 各打一次）：

| tool | status | http_status | duration_ms | job_id | error |
|---|---|---|---|---|---|
| `mcp_initialize` | ok | – | – | – | – |
| `mcp_tools_list` | ok | – | – | – | – |
| `mcp_health` | ok | – | 1 | – | – |
| `mcp_get_job` | **failed** | **404** | 11 | `does_not_exist_verify` | `not_found` |

⇒ 成功/失败两条路径都落库，耗时与 `job_id` 归因正确。**"跑通"从这一刻起有判据了。**

### 附带证据：连接器会自愈

`mcp_tools_list` 在部署（web 容器重建）后自动出现 3 次（13:12:45 / 13:12:56 / 13:13:22），
不是人工触发的 —— ⇒ **WorkBuddy 客户端在服务重启后会自行重连并重新拉取工具列表**，不需要用户手点「连接」。

### 遗留：仍无法归因到具体 key

`ToolCallLog` 没有 `user_id` / `key_id` 列，`McpAuth.keyId` 已备好但**暂未被消费**。
补齐需要给该表加两个**可空列**（`apps/web/prisma/` 属交接边界，需单独授权；表当前仅 11 行、加列零风险）。

---

## 7. 部署时顺带核出的三件事

### 7.1 生产数据已非空 —— Expert 真的在干活

迁移时这批表**全为 0**，现在：

| 表 | 值 |
|---|---|
| `VideoAsset` | 2（`ready`，13:06:46 / 13:07:16） |
| `GenerationJob` | 1（**`completed`**，13:09:02 → 13:09:54） |
| `ToolCallLog` | 2（`nano-banana` / `gemini-nano-banana-2.1`，`ok`、HTTP 200、30.3s / 49.7s） |
| `UploadedAsset` | 3 |
| `CreditTransaction` | 2（`grant +20` → `consume -2`） |
| `User.credit_balance` | **18** |
| `VideoJob` | **0** |

⇒ **图片链路端到端跑通（含真实扣费）**；但**视频任务一个都还没创建**，
所以"视频复刻"目前只走到"上传素材"这一步。这正是趁早部署日志的价值。

### 7.2 扣费口径与价卡不一致（价卡文档已列为待办，尚未执行）

`lib/generation.ts:44` 是 `const CREDIT_PER_IMAGE = 1;`（"按张扣费：选 N 张扣 N 个额度"），
`:590` 是 `creditCost = imageCount * CREDIT_PER_IMAGE`。
实测 job `credit_cost = 2`（2 张 × 1 币）。

而价卡 `2026-10-13-pricing-and-unit-economics.md:205` 写的是 `nano banana 2.1` **4 币/张**，
同文档第 277 行**已明确列为待办**：「废掉 `CREDIT_PER_IMAGE = 1`，改为按所选模型查价格表」。
⇒ 不是新发现，是**测算了但没落地**：真实扣费比价卡低 **4 倍**，按 4 币/张算的毛利结论目前不成立。

### 7.3 视频链路的闸门比预想的严，但"不扣币"仍在

原先担心的"反复 `prepare` 烧钱"**已被挡住**：

- `prepare`：非 `draft` 直接幂等短路；推进走 `updateMany` + `revision` 乐观锁，`claimed.count !== 1` → 409。
  **同一 job 只能 prepare 一次。**
- `POST /video-jobs`：资产归属校验 + `VIDEO_JOB_LIMIT = 10`（未完结 job 上限）→ 429。
- `render`：必须 `status === "review"`（参考帧已审核）+ `confirm_references`/`accept_estimate` 双重显式确认
  + `validateRenderConsent(data, maxCoins, segmentCoinQuote())` 要求 `max_coins` 不低于报价。

⇒ **"先审核后付费"那道闸门是真实存在的**，只是**不真的落账**（`estimated_coins` 只返回）。
残留风险因此换形态：**单账号可免费跑满 10 条视频 ≈ ¥27–36 真实成本、零收入**
（每条 ¥2.69–3.56，见 `docs/research/2026-10-13-pricing-and-unit-economics.md`）。

### 7.4 泄漏清单需补两条（客户可见）

| 位置 | 现在写的 |
|---|---|
| `app/api/v1/video-jobs/[id]/render/route.ts:36` | `stage: "等待 Hypit / RunningHub Minimax H3 生成"` ← **存进 `job.data`，会经 `get_job` 回给客户** |
| `app/api/v1/video-jobs/[id]/render/route.ts:31` | 错误文案 `"Hypit 视频处理服务尚未启动。"` |

另：`ToolCallLog.model` 落的是**上游真名** `gemini-nano-banana-2.1`（服务端侧，经 `api/admin/tool-logs` 可见）。

---

## 8. 部署操作坑（可复用）

`/srv/lampstage/redeploy.sh` **没有可执行位**（`./redeploy.sh` → `Permission denied`）。
必须 `sudo bash /srv/lampstage/redeploy.sh`。自证段里 web 的 502 仍是刚启动的正常现象，**须单独重跑探针**。

**部署前先查有没有在飞的 job**（`VideoJob.status`），否则重启 web 可能把一笔正在渲染的上游费用打水漂：

```sql
SELECT id, status, created_at FROM "VideoJob" WHERE status NOT IN ('completed','failed');
```

