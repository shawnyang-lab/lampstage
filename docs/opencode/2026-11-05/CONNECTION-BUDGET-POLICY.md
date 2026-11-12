# lampstage 连接预算政策 v1（拉通用）

2026-11-05。适用：lamp-saas-mvp 全部分支 + workbuddy-expert 交付包 + WorkBuddy 宿主连接注册表。本文是约束，不是建议；与任何一次"临时实测指令"冲突时，以本文的连接部分为准。

## 一、实测现状

| 指标 | 数值 |
|---|---|
| `网站制作/` 下 lamp-saas-mvp 分支目录 | 12 |
| 分支内 `.mcp.json` 文件 | 19 |
| 其中的服务声明总数 | 31 |
| 真实不同服务 | 4（远端 `api/mcp`、`lampstage-http.mjs`、`local-mcp.mjs`、`vrd-customer/lampstage-customer-stdio.mjs`）|
| 声明中明文密钥 | 0（31/31 为 `${LAMPSTAGE_API_KEY}` 占位符）|
| 宿主全局注册表 `~/.workbuddy/mcp.json` lampstage 条目 | 6（今日已停用 1）|
| 当前存活 lampstage node 进程 | 3 |

31 条声明、4 个真实服务、6 条全局注册。**重复率约 5 倍。**

## 二、根因

连接数增长的机制不是业务需要，而是三件事叠加：

1. **打包侧**：每个候选分支都产出一份 `workbuddy-expert/lampstage-creative-expert`（及 `lampstage-local-video-trial`），包内自带 `.mcp.json`，且同名服务声明随包复制。12 个分支 → 19 份声明。
2. **宿主侧**：WorkBuddy 对"同名但不同来源"的服务不做去重，来自包内声明与全局注册表的同名条目会被视为不同连接，各起一套进程。
3. **流程侧**：每次候选验证都要求"加载本次候选包"，若照搬包内声明，就等于在注册表里再加一条。

结果：分支越多、候选越多、实测越多，注册表越长，且没有任何一条被回收。

## 三、责任划分（拉通用，不追责）

| 环节 | 事实 | 归属 |
|---|---|---|
| 19 份包内同名声明 | 分支复制导致，随每个候选包分发 | **统筹/打包侧，结构性主因** |
| 全局 6 条注册 | 历史累积：远端、本地上传、试用、客户视频、drama、今日新增 d2test | 混合 |
| 今日 `lampstage-customer-video-d2test` | 由 D2 §1 要求"独立测试加载入口"而新增，1 条，已登记生命周期 | **执行侧（WorkBuddy 会话），1 条，已认领** |
| 同名不去重 | 宿主行为，不可改 | 事实约束，只能靠命名与回收规避 |

结论：**不能把"连接越来越多"归因于某一次实测。主因是包内声明随分支扩散，加上没有回收机制。**

## 四、硬约束

- **R1 一个端点一条连接。** 同一 `LAMPSTAGE_API_KEY` + 同一端点，全局不得存在两条常驻条目。
- **R2 包内 `.mcp.json` 只是声明文档。** 交付包、候选包均不得要求用户在宿主里"新增/信任连接"作为验证前置。要求加载即视为打包缺陷。
- **R3 新增必须带删除条件。** 任何新增条目必须在提出时写清：谁加、为什么加、对照哪份工单、何时删（工单结束 / 最长 48 小时）。没有删除计划的，不得新增。
- **R4 切分支不切连接。** 换分支只换工作区与代码路径，连接注册表不动。禁止按分支复制连接条目。
- **R5 用完即删。** 临时测试连接（后缀 `-d2test` 等）在工单收尾后必须从全局注册表移除，并停掉其进程；下一工单重新需要时再建。
- **R6 不改已安装包。** 清理重复进程时只停进程、不动包内文件，避免破坏发布校验与 67 文件 SHA 对照。

**目标稳态：4 条常驻 + 至多 1 条临时。**

常驻白名单（只有这 4 个职责允许常驻，名字固定）：

| 条目 | 职责 | 类型 |
|---|---|---|
| `lampstage` | 远端图片/人物/账户 | streamable-http |
| `lampstage-local-upload` | 本地上传单文件 | stdio |
| `lampstage-customer-video` | 客户视频 14 工具（回切基准） | stdio |
| `lampstage-drama` | 新专家连接 | streamable-http |

临时槽位：至多 1 条，必须带 `-d2test` 后缀与删除时点，计入常驻总数统计但单独判定。

**任何白名单之外的新条目，等于回归。**

## 五、当前待处理清单

| 条目/进程 | 状态 | 动作 |
|---|---|---|
| `lampstage-trial` | 已 `disabled: true` | 保持停用；如需试用另开工单 |
| 旧工作区包启动的重复 local-upload（12:03 已停 PID 19800） | 已停 | 若再次出现，只停进程，不改包 |
| `lampstage-customer-video-d2test` | 已关闭 | 不作为后续交接默认入口；只有用户单独批准临时隔离测试并写明删除时点时才可重新建立 |
| 其余 13 份分支包内声明 | 未加载 | 不主动清理（R6），但不得再信任 |
| 19 份包内声明本身 | 存在 | 若后续要收敛，走"打包模板统一 + 版本化"，不在本政策内做批量改写 |

## 六、机器可校验口径

每次交接前后各跑一次 `scripts/check_connection_budget.py`，任一 FAIL 即视为回归：

```
C1 启用条目集合 ⊆ 白名单 ∪ {1 个 -d2test 临时条目}
C2 同一 (key, endpoint) 的启用条目数 <= 1
C3 存活的 lampstage node 进程数 <= 启用的 stdio 条目数
C4 每个 -d2test 条目必须有未收尾工单，且到期日未过
C5 包内 .mcp.json 未被登记为"交付包验证前置"（人工核对验收文档）
```

判定口径：PASS / FAIL / UNKNOWN。读不到配置或进程清单一律 UNKNOWN，不得当作 PASS。

实现：`lamp-saas-mvp-next/scripts/check_connection_budget.py`（只读，不打印密钥正文，只输出 10 位指纹）。

```bash
python scripts/check_connection_budget.py        # 退出码 0=PASS 1=FAIL 2=UNKNOWN
```

该脚本已做双向自测（2026-11-05）：

- 正向：真实配置 → `C1 4/4 常驻、临时 1/1`、`C2 5 组无重复`、`C3 存活进程 3`、`C4 已登记` → PASS。
- 负向：注入白名单外条目 + 第二个临时条目 → `C1 FAIL`；复制一份 local-upload → `C2 FAIL`；未登记临时条目 → `C4 FAIL`。
- 修复记录：初版曾把进程清单解码失败当作 0 个进程（假 PASS），已改为只回传整数、解码失败返回 UNKNOWN。**凡是"读不到"一律 UNKNOWN，这是本脚本的硬要求。**

调试用 `LAMPSTAGE_MCP_CONFIG=<path>` 可指向临时配置副本，无需改动真实注册表。用完必须删除副本（副本含明文密钥）。

手工核对命令（只读，不改配置）：

```powershell
(Get-Content -Raw "$env:USERPROFILE\.workbuddy\mcp.json" | ConvertFrom-Json).mcpServers.PSObject.Properties.Name | Where-Object { $_ -match 'lampstage' }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'lampstage' } | Measure-Object
```

## 七、下一位统筹的接回动作

长期稳定目标和交接顺序以 [WorkBuddy 与 Lampstage 稳定运行基线](../../coordination/WORKBUDDY-LAMPSTAGE-STABILITY-20261107.md) 为准。用户近期核心任务是把时间用于 WorkBuddy 专家的功能测试和调试，不在每次更换 Agent 后重复建立连接。

1. 复核本文第一节数字（会变动，以实测为准），确认基线。
2. 后续任何"加载候选包做实测"的指令，按 R2 改写成：**复用现有 `lampstage-customer-video`；先核活跃安装的版本、路径和 manifest SHA。只有用户单独批准隔离测试时，才新增一条带 `-d2test` 后缀的条目，并写明删除时点。**
3. 交付包验收项加一条：包内 `.mcp.json` 不得作为验证前置被要求信任。
4. 连接、billing、readiness 和包身份回执有效时，换 Agent 只读复用，不重建连接、不重复认证、不重传 guide。现有 D2 seg-1 停点与连接无关，不要因为本文而重跑 prepare。
