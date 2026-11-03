# 连续 5–15 秒合同对齐

状态：`ready_for_review`

## 实施

- WorkBuddy `validate_plan.py` 现在接受 5–15 的每个整数；JSON `5.0` 等数值形式仍按整数语义接受，bool、字符串、NaN、Infinity、范围外和小数拒绝。
- Skill registry 与 Lampstage adapter 共用 5–15 的最小/最大值和整数选项集合；4 秒不再作为新请求能力，但历史任务读取/恢复路径未改。
- 旧的 4/6 秒观测保留为 `historical_observed_*` 元数据，仅作为历史事实，不再作为当前请求门禁。

## 文件

- `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/validate_plan.py`
- `workbuddy-expert/validation/test_duration_contract.py`
- `video-production-director/scripts/providers/registry.py`
- `video-production-director/adapters/lampstage/adapter.py`
- `video-production-director/tests/unit/test_engine_quality.py`

## 实际验证

- `C:/Python314/python.exe -X utf8 -B -m unittest workbuddy-expert/validation/test_duration_contract.py -v`：2/2 通过。
- 在 `video-production-director` 目录运行 `C:/Python314/python.exe -X utf8 -B -m unittest tests.unit.test_engine_quality tests.unit.test_lampstage_adapter -v`：11/11 通过。
- 首次从仓库根运行 Skill 测试时出现模块路径错误；改用模块实际工作目录重跑后通过，未修改产品规则规避该问题。

## 限制

未调用真实 Provider 或 WorkBuddy 宿主；`availability=external-unverified` 保留。该项是本地合同和离线路由对齐，不代表真实生成或内容验收通过。

未触碰受限 Hypit 源码：否。
