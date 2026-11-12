# F3 统筹补缺回执

日期：2026-11-09（Asia/Shanghai）

F3 原始报告把旧工作区的 `lampstage-http.mjs --local-upload-only` 进程计入了连接预算 C3。只读核对确认当前存活的相关进程均为本地上传服务，不能计入 `lampstage-customer-video` 的 customer bridge。

## 修正

- `scripts/check_connection_budget.py` 的 C3 现在只统计 `lampstage-customer-stdio`、`lampstage_customer_mcp`、`vrd-customer`。
- 明确排除 `--local-upload-only` 和 `lampstage-drama`。
- 新增 `scripts/tests/test_connection_budget.py`，覆盖本地上传排除、drama 排除和真实 customer bridge 识别。

## 实际验证

- `python -m unittest scripts.tests.test_connection_budget -v`，2/2 通过。
- `python -m unittest scripts.tests.test_check_baseline -v`，4/4 通过。
- `python scripts/check_connection_budget.py`，C1 PASS、C2 PASS、C3 PASS，整体 PASS。
- `python scripts/check_baseline.py ...`，active package PASS、host readonly evidence PASS，customer bridge UNKNOWN，因为宿主按需启动且当前没有常驻 bridge，整体 UNKNOWN。
- `py_compile` 和 `git diff --check` 通过。

## 边界

没有停止进程、修改 mcp.json、重连、换包、调用平台或修改生产。drama 项目和本地上传服务保持不动。
