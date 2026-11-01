# B04原创平台固定版本独立复验

01已全文读B04报告、精确输入合同、original-contract及原创恢复测试。独立复验只读F=R/.codex-tmp/round08-review/B04-r2，R为本仓根。主manifest304项SHA=2ca960c92445dcea9b1820aed8a73dd5736ad3ac6059db5fbaba0d6920cdb41c；固定生成客户端18项manifest SHA=7e728d30a1d282ab1aa85aecc27cbd34da2c686eb1eb86f4daeedb4b16f5a0b6。来源为作者after302项及两报告，49项增量；当前03后续D09修补不在本版本。

首次B04冻结因01错误要求生成schema与源schema逐字相同而中止，不作为验收版本。r2逐项核作者hash，生成schema SHA匹配作者记录7eb2a0d665fd9480817b7b3f33247588d7394d3d40a14d67162a10aa9711393b；去除唯一明确generator output行后，保留字符串的Prisma词法token完全相同，差别为格式和生成路径。只用r2。video-preflight开工原件缺失，作者明确是两处逆向重建，不能宣称同期基线。

仅新增报告tasks/reports/coordination-20261025/COORD-B04-independent-review.md及.codex-tmp/b04-independent-review自有证据。不能写F、现行业务、schema、共享生成客户端、旧证据；不能读真实.env/凭据、运行受限vendor实现、联网/生成/安装/启动真实worker/生产/WorkBuddy。使用最小环境、已有tsx/Prisma/FFmpeg和嵌入Postgres，新随机ASCII临时库和回环随机端口，不继承现有DATABASE_URL，不输出连接串/测试口令。

先检查固定源码和作者最终日志（R/.codex-tmp/round07-B），核输入/资产预检/受理/claim/CAS/恢复/收取/账本完整分派。限定抽验：v1黄金摘要保持；v2 canonical与三图SHA/owner/顺序/review绑定；20并发同request只扣一次与跨mode冲突；模式/source SQL约束及历史行；一次假提交后的真实合成媒体下载/解码/固定ID恢复、关闭新配置仍不多投；仅intent/unknown有ID不能重投；receipt与账户关联真实PG核验；空源旧入口拒绝与输出身份负例。选择作者已有真实PG完整链/并发测试中的关键项，追加少量独立边界即可，不机械重跑465宽套件或全部重复矩阵。

所有第一方导入必须来自F；@prisma/client映射F/generated-prisma/index.js，其runtime只解析既有apps/web/node_modules/@prisma/client/runtime。可参考D09自有runner的隔离方式，但不得加载其旧schema客户端或回落移动第一方源。固定client无须再次generate。若测试副本需改加载路径/DDL适配，保留原业务断言并明确环境改动，不改F以通过。

发现确定缺陷给固定路径/行号、触发、实际影响和最小修补建议；测试环境失败先定位，不盲重试或误报业务失败。有工具拒绝则保留原因和边界，不绕过。只判本地合同/状态/事务，不判真实账号、效果、商业权利或实际费用。主代理01作最终接受；不要向其他聊天发消息。

## 执行记录

实际原生spawn gpt-6-astra/high/fork_turns=none。F2漏公共依赖导致两个测试文件加载失败，主代理补59项已验未改依赖形成B04-r3，363项manifest SHA=8643b92ff3140271f611d4a740b2aea7643fdc2fe37c43bd073241ca2c6f94d4，18客户端不变；原失败保留。独立22关键回归+4边界通过，0skip，固定/加载验证一致。01全文读报告与关键源后限定接受，见COORD08及COORD-B04-independent-review；未触碰受限Hypit源码，不代表真实供应商/生产/费用验收。
