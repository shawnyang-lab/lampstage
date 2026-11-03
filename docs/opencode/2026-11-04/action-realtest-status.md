# 动作实测接续状态

状态：`blocked`（外部宿主工具/真实 prepare 状态待核）

## 已核对的本地事实

- 冻结项目、revision、source/guide SHA、两段 plan review、六参考顺序和 20/10 预算边界沿用既有交接材料。
- 本轮本地合同变更只扩大专家/Skill 新请求到 5–15 秒，不修改冻结计划内容、预算、delivery policy 或动作验收门槛。
- 已准备的实际执行顺序仍是 seg1 一次，完成技术/视觉动作/人物商品/末态与切镜核验后，才允许 seg2 一次；无自动重试。

## 未执行

- 未读取凭据或私密授权正文。
- 未调用 WorkBuddy prepare、供应商 submit、生成、下载或重试；未取得新的 quote、request_sha256、真实 artifact 或费用。
- 当前会话没有可证明已认证且正确绑定冻结项目/guide SHA 的客户工具入口，因此不能把公开 health/capabilities 或本地 validator 当作 prepare 成功。

## 可直接交接动作

1. 在 WorkBuddy 原生入口确认 `vrd_prepare_platform_video`（或宿主实际同名客户工具）可用，并只绑定冻结 project/revision、三媒体 SHA 和两段 prompt。
2. 仅执行一次 prepare，核资产归属、包版本、能力、准确 quote 与 `request_sha256`；单段不超过 10、总计不超过 20，超限立即停止。
3. 若 prepare 成功，按 seg1→真实播放/动作观察→合格后 seg2；unknown 只查询原 ID，不重投。若入口缺失，记录工具名/宿主版本/缺口后交 WorkBuddy，不拼 HTTP 替代。

未触碰受限 Hypit 源码：否。
