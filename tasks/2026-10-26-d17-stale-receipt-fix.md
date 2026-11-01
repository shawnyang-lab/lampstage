# A02d-R：旧回执不得升级缓存或结算

2026-10-26，01正式派发给原生customer_integration，唯一写S。D17继续只读固定v1，不与本任务修改同一副本。v1的102文件、manifest、作者报告和所有旧证据保持不可变。不得改平台/B08/E或放宽合同。

## 已证缺陷与范围

D17-P2-01：`project_response`将incoming available直接写为billing_receipt_status，即使receipt merge outcome为stale仍使用旧snapshot；`_summarize`和`_settle_platform`据此将缓存当本次已核账单。固定v1真实Python stdio→NativeTransport→HTTP FakeServer见证位于`.codex-tmp/round13-D17/stdio-stale-v1/result.json`及`stdio_receipt_witness.py`；纯持久见证为receipt-run-v1/unavailable-stale.json及receipt_witness.py。

真实工具复现仅一次create：queued/refunded r2→completed/unavailable时reserved=12、current=null→completed/旧charged r1时错误输出缓存refunded r2为current，reserved=0、新cost r2。恢复均GET同call，没有新POST。FakeServer组合明确synthetic，不称真实平台已发生同状态。

允许最小修改S/scripts/lampstage_customer_calls.py及scripts/tests/test_lampstage_customer_calls.py，必要同一客户MCP测试可补独立用例；不要改纯customer_receipt解析器、共享预算/中性core、已有断言、标准桥或研究链。若确认必要范围超出这几个文件，先给01具体证据。

## 必须保持的行为

- incoming stale不得将最高历史snapshot标成本次current，不追加费用或触发任何新结算/释放；可保留明确历史snapshot供后续核对。
- unavailable、unknown仍保持未知/占用语义，不能回填0。旧状态版本与费用版本独立处理，不能靠统一丢弃整份响应丢失合法状态更新。
- 新鲜同最高revision、事实相同的duplicate可重新确认当前回执，并幂等补完已持久state/cost但未完成budget的中断；不得一刀切禁止duplicate结算。
- 对既有持久receipt_outcome=stale的客户记录，读取/结算路径也不得把它当当前已核；不自动改用户预算、授权额度或凭空迁移/回滚旧账。
- 身份冲突、同版事实冲突、旧ID404、不允许reconcile、超预算照实记、同主体复用及原链不退化；无新增create、无自动授权。

## 验证和交付

先复现/新增最小红，再最小修补；独立D17测试原件不修改。通过本次负例、fresh duplicate中断恢复、unknown/unavailable/stale/退款/冲突相关必要回归后停止扩大，无需重复所有通过媒体链。新建`.codex-tmp/customer-integration/stale-receipt-fix`证据，固定新`final-source-v2`和`final-manifest-v2.json`，单列相对v1精确变更和最终源/测试SHA。更新新的客户依赖manifest-v2，不覆盖v1或旧报告。交新报告`tasks/reports/coordination-20261025/A02d-R-stale-receipt.md`及重放入口，停止写S供D17复验。

不生产、不付费、不安装、不操作WorkBuddy、不读凭据、不commit/push。来源资格不随修补自动变更。01在D17复验接受之前不做专家合流或候选构建。
