# WorkBuddy 自有 Skill 离线 readiness

日期：2026-11-03（Asia/Shanghai）

## 结论

离线检查已通过。用户转交的 2026-11-03 宿主回执报告加载、工具发现、素材解析和零生成 dry-run 通过；统筹按报告证据接收，真实 Provider、Pilot 和商业成片仍未验收。详见 [宿主回执复核](2026-11-03-host-readiness.md)。

| 检查项 | 结果 | 证据 |
|---|---|---|
| Skill 入口 | PASS | `video-production-director/SKILL.md`，版本 `0.2.6-dev` |
| WorkBuddy manifest | PASS | `adapters/workbuddy/manifest.json` 与当前 `SKILL.md` SHA256 一致 |
| 离线宿主检查 | PASS | `workbuddy-check` 返回 `status=ready`、`connector_status=offline_ready` |
| 凭据状态 | 分环境记录 | 本地离线检查为 unconfigured；用户转交的 WorkBuddy 宿主认证检查报告 authenticated=true；两者不能互相替代 |
| Skill 单元测试 | PASS | `python -B -m unittest discover -s tests -q`：46/46 |
| Skill 编译检查 | PASS | `python -B -m compileall -q scripts tests adapters`：退出 0 |
| Pilot preflight | 合成离线样例 PASS；实际项目 BLOCKED | 早前合成样例生成 fake request hash；本次实际项目仍缺报价、固定请求和恢复/停止记录，不能复用合成样例结论 |
| 专家验证 | PASS（离线） | 目标两个模块 6/6 通过；完整可运行模块 109 项通过、1 项跳过 |
| 专家验证缺口 | 本地离线专项通过 | 历史样本已按 SHA 恢复，但仍被 Git 忽略；干净克隆的可重复验证问题尚未收尾 |
| 真实宿主 | PASS（用户转交报告） | 版本 0.12.2-vrd-dev.1；59/59 manifest SHA 匹配，工具发现与素材解析通过；原始回执尚未直接复核 |
| 真实 Provider | UNKNOWN | 尚未发起供应商请求 |
| 商业验收 | UNKNOWN | 尚未进行用户内容和整片验收 |

## 本轮修正

manifest 原先保存的 `SKILL.md` SHA256 为 `8e34d6fc...`，与当前文件实际 SHA256 `2ac071b2166852b90ced857bdeee2c8256aabc69b8aab3506226c7904256e91f` 不一致，导致严格检查拒绝加载。已在后续 worktree 中只更新 `adapters/workbuddy/manifest.json` 的文件哈希，没有修改 Skill 行为或调用外部服务。

## 实际命令

```powershell
python -B -m scripts.cli workbuddy-check templates/project --skill-root . --manifest adapters/workbuddy/manifest.json --require-manifest --mode offline
python -B -m unittest discover -s tests -q
python -B -m compileall -q scripts tests adapters
python -B -m unittest validation.test_customer_delivery_policy validation.test_customer_readiness validation.test_customer_video_attempt_limit validation.test_fail_closed_evidence validation.test_validate_expert_release validation.test_vrd_customer_build -q
```

离线 Pilot 使用临时合成素材和临时计划执行：

```text
preflight.ready=true
preflight.dry_run_ready=true
preflight.execution_ready=false
provider=lampstage.video
issue=provider_unverified (warning)
dryRunRecord.network=false
dryRunRecord.paid_service=false
dryRunRecord.acceptance=unverified
```

## 未完成与下一步

为恢复离线验证，按来源清单只复制了 3 个文件：`test_review_contract.py`、`test_product_creation_pipeline.py`、`test_product_creation_plan.py`（来自原工作区固定交付包，manifest 有字节/SHA 记录），以及 `video-director-skill-group-readiness.json`（来自精确专家基线，SHA 已核对）。这些固定样本位于被 `.gitignore` 排除的本地恢复路径，**当前没有提交到 Git**；因此“干净迁移分支克隆后能否直接重现 6/6”仍需要单独决定是否允许纳入私有测试资产。实际命令 `python -B -m unittest workbuddy-expert/validation/test_customer_prepare_create_policy.py workbuddy-expert/validation/test_video_director_skill_group.py -q` 返回 6 项通过。

宿主只读加载和工具发现已有用户转交的通过报告，无需重复全套检查。当前平台能力接口亦已明确声明视频 9:16、720P、5–15 秒。下一步是补齐 staging 副本的输入 SHA、父版本/恢复引用和停止条件，已有预算和素材齐备时可按契约进行零生成的认证报价准备；它会写本地 prepared 记录，不得描述成纯离线。当前代码的 `private_library=available` 已代表底层归属验证通过，工具投影不返回 `connection_context`；只需核对实际加载代码版本。新生成仍需本次素材、费用、次数和重试边界的明确授权。

本报告不证明真实 Provider、供应商费用、视频画面语义、整片质量或商业转化结果。未读取、打印或保存任何凭据值，也未为验证创建付费任务。
