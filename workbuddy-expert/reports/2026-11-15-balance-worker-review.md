# 余额与 worker 可用性复核（2026-11-15）

## 范围

- 工作区：`C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-next`
- 分支：`codex/development-mode-handoff-20261112`
- 本次补齐客户专家适配器的账户余额修复，并在本地实现网站侧的排队/延迟扣费边界；未修改数据库 schema、生产配置或凭据。

## Worker 复核结论

此前网站代码把 `single_call_worker_unavailable` 放进视频受理门禁。本轮已将 worker 状态改成独立运行状态：任务保留原 request ID 进入等待队列，worker 恢复后继续；受理时不扣 Token，worker 在真正提交前原子扣费并写账本。余额不足或 API key 额度不足时任务在 worker 侧失败并释放占槽，不会产生供应商提交。worker 长时间不恢复时，视频不会凭空生成，但专家流程不丢失任务或换 ID 重提。

## 本次余额修复

- 新视频请求以认证 `/account/usage` 的 `billing.credit_balance` 为权威余额。
- 支持 `standard` 与 `internal_test`；内测模式要求零报价，标准模式按余额检查。
- 本地旧授权/账本只用于历史展示；缺失或损坏不会阻断账户余额读取。
- 普通单次视频不再要求本地Token账本；`bounded_retry@1` 仍单独保留本地视频尝试次数上限。
- 账户余额不足返回 `insufficient_account_balance`；余额响应畸形返回 `account_balance_unavailable`。

## 验证

- `python -B -m unittest discover -s workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer -p 'test*.py' -v`：21/21 通过。
- `python -B workbuddy-expert/scripts/tests/video-trial-package.test.py`：9/9 通过。
- 客户适配器全部 Python 文件 `py_compile`：通过。
- `cd apps/web && npm run typecheck:formal`：通过。
- `cd apps/web && npm run lint`：通过，仅保留既有 warnings。
- `cd apps/web && npx tsx --test scripts/tests/video-call-contract.test.ts scripts/tests/video-call-acceptance.test.ts scripts/tests/video-duration-range.test.ts scripts/tests/video-call-output-route-static.test.mjs`：18/18 通过。
- `git diff --check`：通过。

## 未完成

- 未构建/安装新的专家包；当前激活包仍是冻结版本。
- 未提交、发布或部署。
- 生产发布、真实 worker 恢复和真实账户扣费仍未验证；本轮仅完成本地代码与离线回归。

Hypit 受限源码触碰：否。

## 网站 worker 复核验证边界

针对 `video-lifecycle-http.test.ts` 与 `video-reference-api.test.ts` 的只读运行因当前环境未打开正式视频执行模式而提前返回 `video_execution_unavailable`；这不是 worker 解耦通过证据。已完成静态代码复核、正式类型检查和 lint；真实 worker 恢复/扣费链仍需独立环境验证。

## 本地候选包

- 已在隔离输出目录构建 70 文件候选包：`output/balance-candidate-20261115/lampstage-creative-expert-0.12.2-vrd-dev.1.zip`
- SHA256：`24885988DAFF52FB9EFCA67FF329596C815CA2715314EFAFAC279719CF7CC74E`
- 仅构建候选，未替换当前激活冻结包。
