# WorkBuddy 专家测试夹具审计（2026-11-03）

## 范围与限制

只读检查 `test_customer_prepare_create_policy.py`、`test_video_director_skill_group.py` 及其离线依赖；未读取或打印任何密钥，未连接生产、宿主或供应商，未修改实现代码。工作区基线已有改动，审计未覆盖或改写这些改动。本次唯一写入物为本报告。

## 当前阻塞复现

在 `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next` 执行：

```powershell
python -m unittest workbuddy-expert/validation/test_customer_prepare_create_policy.py workbuddy-expert/validation/test_video_director_skill_group.py
```

实际结果：5 项中 3 项通过，2 项错误。

- `test_customer_prepare_create_policy` 导入失败：`ModuleNotFoundError: No module named 'test_review_contract'`。
- `test_readiness_is_explicitly_unverified` 失败：缺少 `workbuddy-expert/validation/video-director-skill-group-readiness.json`。
- 视频测试其余 3 项通过，未见网络调用。

## 文件与哈希证据

| 项 | 当前工作区/来源 | 大小 | SHA-256 | 状态 |
|---|---|---:|---|---|
| 客户策略测试 | `next/workbuddy-expert/validation/test_customer_prepare_create_policy.py` | 11859 | `8eca9b4c104a19a808991e42a7cc26f8692eb7e6ffd7e6730a9e2e2111c1fa4e` | 当前存在 |
| 外部备份同名测试 | `Lampstage-Migration/.../security-review-tree/workbuddy-expert/validation/test_customer_prepare_create_policy.py` | 11859 | 同上 | 字节一致，可保留当前版本 |
| 视频 Skill 测试 | `next/workbuddy-expert/validation/test_video_director_skill_group.py` | 2581 | `a71651d377825f658835725ecc7afa9b3d72a5e5eda9c4ec11dc3569415900b8` | 当前存在 |
| 外部备份同名测试 | `Lampstage-Migration/.../security-review-tree/workbuddy-expert/validation/test_video_director_skill_group.py` | 2581 | 同上 | 字节一致，可保留当前版本 |
| Expert plugin | `next/workbuddy-expert/lampstage-creative-expert/.codebuddy-plugin/plugin.json` | 2331 | `ace0fefca46e8548b0557491515fa52b77e8a4c60c4d67e9468acb1517b39114` | 当前存在；版本字段为 `0.12.2-vrd-dev.1` |
| Director contract | `next/workbuddy-expert/lampstage-creative-expert/skills/video-generation/references/director-contract.json` | 2015 | `55e0339552cc92440b81c97be9f707c794eca244c38069bd0a3ddf54f727a387` | 当前存在；与外部备份同内容 |
| readiness JSON（精确来源） | `C:\Users\boss0\codex-worktrees\lamp-saas-mvp-expert-source-baseline\workbuddy-expert\validation\video-director-skill-group-readiness.json` | 916 | `7b87ff685566f3e63db197af1a462836935b06ef00bdc11a5d3854a035aedc8c` | 原专家基线的未跟踪资产；内容明确 offline、unverified、无 network/paid service |
| 缺失参考夹具：review | 原工作区 `...\lamp-saas-mvp\deliverables\lampstage-desktop-agent-handoff-20261026-v1\reference\test-specimens\python\test_review_contract.py` | 16547 | `da1121f990063747a590e003e1b2e29c5fdc804eb7341d565a7d6e2aa7ee74a7` | 当前 next、外部备份均缺失 |
| 缺失参考夹具：pipeline | 原工作区同目录 `test_product_creation_pipeline.py` | 35146 | `3f359c01e37686b52ff5c715023e784ab5f78a159e6639d260914807eceef5e0` | 当前 next、外部备份均缺失 |

`test_customer_prepare_create_policy.py` 还导入自身专家源中的 `test_budget.py`；该文件当前存在，不属于缺失夹具。

## 来源可信度判断

### 客户策略夹具

原工作区交付包的 `BUNDLE-MANIFEST.json`（SHA-256 `e6bc0e52e562f037e4757dd4cab45f7f89c526112e4252dabd9b4c078d89869e`）逐项记录了两个文件：`category: fixed_client_test_specimen`、`status: reference_tests_require_harness_adaptation`、`transformation: copied_verbatim`；`origin` 分别为 `.codex-tmp/customer-integration/final-source-v2/scripts/tests/test_review_contract.py` 与 `test_product_creation_pipeline.py`。manifest 中的 `bytes`、`sha256`、`origin_sha256` 与原工作区文件实际值一致。

因此它们是有来源和原字节校验的离线参考夹具，不是临时生成的生产数据，也不含需要配置的密钥。原工作区直接运行客户策略测试实际结果为 `Ran 2 tests ... OK`（约 30.8 秒），证明当前实现源与这两个夹具可以完成该测试；本次未在 next 工作区复制它们。

### readiness JSON

`workspace-restore-map.json` 将该文件列为 workspace 3（`lamp-saas-mvp-expert-source-baseline`）的未跟踪资产；该精确 worktree 仍可读，分支为 `codex/20261101-expert-source-baseline`，HEAD `882dc60`（`docs(workbuddy): add shortest skill test path`）。文件内容与视频测试断言完全匹配。外部最终备份的 `security-review-tree` 和 `migration-workspace` 未包含该未跟踪文件，因此不能声称外部备份已保存该 JSON，但精确专家基线仍是可核验来源。

在该精确专家基线执行：

```powershell
python -m unittest workbuddy-expert/validation/test_video_director_skill_group.py
```

实际结果：`Ran 4 tests ... OK`。

## 建议

### 建议保留

- 保留当前 next 中两个测试模块、plugin、director contract；它们与外部 security-review-tree 字节一致。
- 保留原工作区的交付包目录作为只读来源，不要把整个 `deliverables/` 目录批量纳入 next。

### 建议恢复（需后续执行者按显式变更操作）

仅恢复以下最小离线测试资产：

1. `deliverables/lampstage-desktop-agent-handoff-20261026-v1/reference/test-specimens/python/test_review_contract.py`
2. `deliverables/lampstage-desktop-agent-handoff-20261026-v1/reference/test-specimens/python/test_product_creation_pipeline.py`
3. `workbuddy-expert/validation/video-director-skill-group-readiness.json`（从精确专家基线复制，并在复制后复核上述 SHA）

恢复后在 next 工作区运行：

```powershell
python -m unittest workbuddy-expert/validation/test_customer_prepare_create_policy.py workbuddy-expert/validation/test_video_director_skill_group.py
```

预期为 6 项通过（客户策略 2 项 + 视频 Skill 4 项）。该命令为离线测试，不应触发供应商或计费调用。

### 不纳入

- 不纳入 `deliverables/` 其余内容、运行时项目目录、媒体、数据库、`.env`、凭据或任何生产导出物。
- 不从外部备份的 `security-review-tree` 伪造 readiness JSON；其缺失状态应保持可见，来源应使用上面记录的精确专家基线。
- 不把真实 WorkBuddy 宿主、Provider、商业验收或网络/付费结果写成已验证；readiness JSON 本身明确这些均为 `false`/`unverified`。

## 本次未做

未复制夹具、未修改测试或实现、未运行网络/生产/供应商调用、未提交或推送。是否执行上述最小恢复以及恢复后的测试运行，留给后续执行者按 SPEC/用户授权处理。
