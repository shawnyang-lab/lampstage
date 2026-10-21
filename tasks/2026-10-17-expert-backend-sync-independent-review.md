[待验收] Expert 后端候选审核适配包独立验收

## 用户授权与范围

用户要求将已经部署的后端修复同步给 Expert，检查适配并重新打包，由统筹代理独立验收；本轮不重新付费生成。Expert 聊天负责实现与发布，统筹代理负责固定包差异、回归重跑及独立审查。

后端事实以 `docs/deployment/2026-10-17-candidate-review-verification.md` 和实际实现为准。旧基线为 Expert 0.11.0，ZIP SHA-256 `a56560a3a466130aa398fad73828fb318d143df8f9c72837aa28e9f92728e885`。

## 验收要求

- 对照已部署的 GET/MCP 候选时长诊断和 accept 错误契约，区分 `duration_incompatible`、`review_changed` 与无 reason 的未知失败。
- 不把状态摘要 token 描述为按时间过期；恢复时使用最新状态，不自动接受、裁剪、重试或发起生成。
- 生成时长仅支持 4/5/6/8；源片段与交付时长可为小数，数学兼容不能替代完整视觉审核。
- 远程连接、本地上传与原生凭据声明不发生无依据的变化；真实任务标识、token、素材、生产操作脚本和秘密不得进入发布包。
- 实际 ZIP、源码、manifest 和版本一致，旧发布包保持不变，必要回归及发布校验通过。
- 分别报告离线验收与 WorkBuddy 原生安装/在线验证状态，不以模拟鉴权或 HTTP 公共健康检查代替真实认证验证。

## 执行记录

- 已将完整后端事实、报告路径、边界与交付要求发送至现有 Expert 聊天，线程 `01a13075-e8bd-7651-bc68-bf567dda9a92`，保留其原配置模型。
- 已固定 0.11.0 基线并记录现存发布文件摘要。独立验收临时证据位于 `.codex-tmp/expert-candidate-backend-acceptance-20261017/`。
- 委派后端契约只读核对：`expert_backend_contract_acceptance`，实际 spawn 参数 `gpt-6-sol` / `medium` / `fork_turns=none`。该子代理不读取或改动 Expert 正在修改的文件。
- 待 Expert 交付后，执行实际包差异核对、独立审查、回归与发布验证，记录结果。
- 本轮没有付费生成、任务接受、裁剪、重试、合成、关闭、生产修改或凭据操作。用于复刻目的触碰 Hypit 源码：否。
- 当前无需用户补充批准或提供秘密。

### 独立验收结果

Expert 已交付 0.11.1，ZIP SHA-256 `c5649f7c3bd6983a990eeb78c2cb76b13ff4b8b5346e7eb8def6815c708c4c3f`。统筹代理固定实际包并重跑：专家测试 89/89、验证器测试 38/38、后端定向契约 27/27，实际 ZIP CLI 校验退出 0。23 文件、7 更新 1 新增、44 个旧发布文件不变，58 相对链接有效。两路规范/需求独立审查无实质发现，实际 spawn 均为 `gpt-6-sol / medium / fork_turns=none`。

安装包离线验收通过，详见[独立验收记录](../workbuddy-expert/validation/2026-10-17-candidate-review-independent-acceptance.md)。全仓类型检查在包外 desktop-auth 文件有 30 个错误，保留失败记录，未修改其他任务代码，不能称为整仓通过。WorkBuddy 原生安装、真实鉴权和原任务恢复仍未验；本轮付费生成及真实业务写操作 0。无新依赖，无为复刻目的触碰 Hypit 源码。后续原生安装和具体剪辑按对应授权与实际回放处理，本轮无需用户额外批准。
