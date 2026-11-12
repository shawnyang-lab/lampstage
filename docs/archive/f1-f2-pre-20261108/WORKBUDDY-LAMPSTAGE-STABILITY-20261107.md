# WorkBuddy 与 Lampstage 稳定运行基线

更新时间：2026-11-07（Asia/Shanghai）

## 用户确定的近期核心任务

用户要求把大量时间投入到 WorkBuddy 专家的功能测试和专家调试，不再在每次更换 Agent 或恢复对话后重复搭建连接、认证和闸门。

这句话是近期核心任务的一部分，和专家真实功能测试同等优先。

## 要达到的状态

- Lampstage 客户视频连接只保留一条长期连接，由 Agent 复用，不按分支、候选包或对话重复创建。
- WorkBuddy 使用一个经过指纹核验的专家包。换 Agent 时复用包和连接，不重新上传 guide，不重新认证，不重建账号配置。
- 连接、包、billing 和 readiness 结果形成一份可复用回执。新 Agent 先读回执，只在回执失效或环境发生变化时重新核查。
- WorkBuddy 的真实测试从已准备好的状态开始，把时间用于功能测试、输出审片和专家调试。

## 当前固定基线

| 项目 | 当前值 | 状态 |
|---|---|---|
| 长期客户连接 | `lampstage-customer-video` | 已启用，禁止按 Agent 新建同端点连接 |
| 临时连接 | `lampstage-customer-video-d2test` | 已关闭 |
| 连接预算 | `scripts/check_connection_budget.py` | 最近已通过，交接前后只读复核 |
| 当前候选包 | 68 文件 private review candidate | archive SHA `9e0fd4b3…f3327a`，manifest SHA `4be5e039…1d3097` |
| 当前活跃安装 | 68 文件，adapter 修复候选已安装 | active manifest 与 archive 已核，等待宿主重启后的真实加载握手 |
| Lampstage billing | `standard` | 临时单次报价 10 `platform_credits`，不是最终商业定价 |
| readiness | `reference_video/original_images available` | 已由网站负责人修复 |
| 已上传 guide | `cmw30u41n01ndo0157fvy10fk` | 上传次数已用 1 次，后续不得重复上传 |
| 当前测试计数 | upload 1，prepare 0，submit 0，generation 0 | 只允许按冻结工单继续 |

当前稳定性状态为 `ADAPTER_FIX_INSTALLED_HOST_HANDSHAKE_PENDING`。连接、平台闸门和磁盘层包身份已通过，68 文件 adapter 修复候选已安装。仍需宿主重启后的真实加载握手，握手通过后才允许一次冻结 seg-1 prepare。

## 这次只做一次的稳定化动作

WorkBuddy 已把原 67 文件安装完整备份，并将 68 文件 adapter 修复候选包切换到同一个活跃路径。archive、manifest、validator、plan_review、包测试和协议级 tools/list 均已离线核验。当前只等待宿主重新拉起同一个 `lampstage-customer-video` 进程，任何握手异常都按备份回滚，不创建新连接，不上传素材，不调用 prepare。

## 每次交接只做三项检查

1. 读取本文件和 [当前协调断点](current.json)。
2. 运行 `python scripts/check_connection_budget.py`，确认没有重复连接或多余进程。
3. 核对当前 WorkBuddy 活跃安装的版本、加载路径和 manifest SHA 是否与已批准包一致。

三项检查通过后直接进入专家功能测试。不得因为更换 Agent 再做连接创建、认证、上传或重复 billing/readiness 核查。

## 必须重新核查的情况

只有发生以下变化时才重新建立闸门回执：

- Lampstage endpoint、账号、凭据归属或连接注册表发生变化。
- WorkBuddy 宿主版本、活跃安装路径或专家包内容发生变化。
- billing.mode、标准报价或 worker readiness 发生变化。
- 连接预算检查返回 FAIL 或 UNKNOWN。

发生变化时先记录变化和原因，再做对应的最小核查。不得借机重传素材或重跑已经有结果的请求。

## 责任边界

- Codex 统筹维护本基线、回执和交接顺序。
- 网站负责人维护 Lampstage 生产、账号 billing 和 worker readiness。
- WorkBuddy 专家对话维护原生客户 MCP、专家包加载和真实功能测试。
- 用户只需要把冻结测试指令转给 WorkBuddy。连接和前置回执有效时，不再承担重复搭建工作。

## 与旧交接文档的关系

旧 D2 文档中要求为候选包建立独立 `d2test` 连接的段落已被本基线取代。当前默认复用长期 `lampstage-customer-video`。只有用户明确批准临时隔离测试且写明删除时点，才允许新增临时连接。
