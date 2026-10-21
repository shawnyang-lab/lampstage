# Expert 0.11.1 候选审阅适配审查

结论：已完成最小指令适配、离线回归与冻结 ZIP，交项目统筹独立验收。原 0.11.0 与源码逐字节一致后才开始修改；新包 SHA-256 为 `C5649F7C3BD6983A990EEB78C2CB76B13FF4B8B5346E7EB8DEF6815C708C4C3F`。全仓类型检查失败，不能以本次包/握手校验成功代替全仓或宿主验收。

## 实现依据与决策

只读核对 `apps/web/app/api/v1/jobs/[id]/route.ts`、`lib/mcp-tools.ts`、`lib/video/candidate-quality.ts`、`candidate-review.ts`、`candidate-review-error.ts`、`review-token.ts`、`consent.ts` 及相关路由。新公开 GET 在六参考且有候选时提供时长诊断，原生 MCP 查询走同一路由。原生候选拒绝通过 `result.isError=true` 携带安全结构和 JSON 文本；兼容 bridge 通过 `error.data` 携带 HTTP 状态和安全字段。

0.11.0 的 `lifecycle-errors.mjs` 已有一致的枚举和有界数值白名单，无需更改解析。0.10.0 已有 candidateReason 解析，0.10.1 不是首次；任何本地 bridge 测试也不能代替原生 remote 链路验证。当前后端的实际部署以[部署验证](../../docs/deployment/2026-10-17-candidate-review-verification.md)为依据，未修改其冻结 manifest；不把打包时 prepared_not_deployed 标签当作部署后的现状。

适配主要补齐代理规则：两种无 TTL 状态摘要不可互换，`review_changed` 与 `invalid_candidate_review` 不同；拒绝的 `duration_incompatible` 和诊断的 `duration_out_of_range` 不同；`review/render` 合法；旧/缺字段时明确不确定，不能由此证明旧版本、兼容、过期或永久死锁。恢复旧任务 fresh get_job，成功 review 后再用正常查询取得新摘要供后续操作；不自动重放写操作。小数源窗不能改写 4/5/6/8 请求枚举；数值剪辑范围不等于动作完整或授权。

新增恢复指南由 Agent、视频技能、生产流程和 API 合同链接。`.mcp.json`、原生密码字段声明及本地上传行为未变；桥接源仅握手版本字符串变化。包差异为 7 更新、1 新增、15 不变、0 删除，逐项见[发布说明](../releases/lampstage-creative-expert-0.11.1.release.md)和 manifest。

## 运行过的验证

执行证据保存在仓库 `.codex-tmp/expert-candidate-review-20261017/`，不随客户 ZIP 分发。测试子进程使用明确的本地 Node、清理后的系统环境、合成凭据/本机回环服务；原生契约测试注入合成依赖，不使用真实任务、数据库或收费上游。

| 命令/范围 | 实际结果 |
| --- | --- |
| Node `--test` 全部 9 个 `scripts/tests/*expert*.test.mjs` | 最终 89/89 通过，0 跳过，4452.0759ms |
| tsx `--test`：video-candidate-query、video-candidate-quality、video-quality-mcp、video-reference-api 及新 video-candidate-native-expert | 27/27 通过，0 跳过，1895.8163ms |
| Python unittest：validation.test_validate_expert_release + validation.test_fail_closed_evidence | 38/38 通过，0.864s |
| `npm run video:test` | 主套件 273：251 通过、22 跳过、0 失败，7187.4097ms；provider mock 13/13 通过，156.6004ms |
| `npm run typecheck` | 退出 2，30 个错误，详见下一节 |
| 实际 validate_expert_release.py CLI | 退出 0，23 文件，28+2 精确工具模式，四个宿主/在线标记均 false |
| 包检查 | 58 相对 Markdown 链接有效、CRC/成员/字节一致、敏感模式扫描通过，44 个旧发布文件 SHA 未变 |

测试数解释：89 比 0.11.0 的 85 新增 4 个兼容桥行为测试；27 个定向契约用例含新增 4 个 native 错误封装用例。完整视频主套件较先前 265 增加上述 8 项至 273。38 比先前 35 增加 3 个版本验证用例（21 个实际取证入口 + 17 个纯证据判定）。既有测试断言保留，唯一随有意版本升级同步的是本地上传测试两处握手版本字面值由 0.11.0 改成 0.11.1。

版本验证新增测试先得到 21 tests / 4 failures：旧验证器拒绝 0.11.1 的 `invalid_expected_version` 为预期 RED。最小扩展支持后 21 tests OK；完整 Python 套件 38 OK。新版本沿用 0.11.0 精确连接器摘要、两个握手和精确服务版本，保留 0.10.1/0.11.0 行为及未知版本拒绝。桥接业务没有新逻辑，新增用例为现有兼容性的特征回归，不虚称其经历运行时缺陷的 RED/GREEN。

只读复审发现新增 token 路由用例最初把接受前 token 也用于合成；已改成三个独立合成夹具，各自只发一次显式请求。真实后端接受后摘要会改变，指南现明确使用接受后正常查询取得的新摘要。最终 89 项及完整视频套件是在此修正后重跑。原有透传测试中的数值仅作透传夹具，真实时长算法结论来自后端 candidate-quality/query 测试。

## 全仓类型检查未通过

错误集中在以下本轮未修改的文件：

- `apps/web/lib/desktop-auth/memory-repository.ts`：`transaction` 不在 `DesktopAuthRepository` 中，编译器提示 `transact`。
- `apps/web/lib/desktop-auth/service.ts`：同一接口名不一致及其回调参数隐式 any。
- `apps/web/scripts/tests/desktop-auth-core.test.ts`：同一接口名不一致及回调参数隐式 any。

详细输出为 `.codex-tmp/expert-candidate-review-20261017/typecheck.txt`。它们属于共享工作区的其他开发内容；本次没有为通过类型检查修改它们，也没有排除文件或换检查范围后声称全仓通过。需对应负责人解决后，由项目统筹重新核对。新 TS 契约测试通过实际 tsx 执行；本报告不把它等同于全仓静态类型通过。

## 指令消费模拟与委派证据

修改前使用 4 个场景：九小时/裸错误、数学可剪但未回放、旧 token 冲突、小数生成时长。基线能停止重复写操作，但对无 TTL 和 review_changed 语义只能标为推断。新版复测这 4 个场景，并加入 native `isError + structuredContent` 与只有文本 review_changed 两种封装，共 6 场景；明确按正文区分状态摘要、错误层级和只读恢复，缺字段停止猜测，不以数学计算或传输成功接受候选。用户要求亲自完整回放认可剪辑且本轮只诊断时，停在只读阶段。该结果是代理模拟，不能证明 WorkBuddy 的实际运行行为。

本轮真实 spawn 参数记录（均 fork_turns=none）：

- `candidate_backend_contract_v0111`：`gpt-6-sol / medium`，后端/Expert 契约只读审查及修正复核。
- `candidate_guidance_baseline_v0111`：`gpt-6-luna / low`，4 场景基线和 6 场景更新后消费模拟。
- `candidate_validator_v0111`：`gpt-6-sol / medium`，仅修改验证器及其测试两个文件，主代理执行完整回归与实际 ZIP 验证。

主代理负责范围判断、最小适配、代码复核、最终冻结及交接；项目统筹的独立验收尚未完成。

## 未做与边界

本轮真实业务写操作 0、付费生成 0；未 create/render/retry/accept/trim/assemble/close 真实任务，没有读取/打印凭据或修改 DB、部署、WorkBuddy 安装/缓存、用户凭据。没有 commit/push、新依赖或为复刻目的读取 Hypit 源码。没有真实用户素材回放或候选恢复验收。

新 ZIP 不包含真实任务 ID、token、私有素材、生产 ops、私有回执、回归脚本或本报告。`installed/online_verified/workbuddy_import_verified/remote_live_verified` 保持 false。生产回执中使用真实数据和 stub 鉴权的探针也不能替代原生带密钥端到端测试。保留原任务和候选；实际剪辑/接受及后段生成需后续具体审阅和明确授权。
