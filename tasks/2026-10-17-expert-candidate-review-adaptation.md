[待验收] Expert 0.11.1 候选审阅后端适配与发布

## 授权与范围

用户经项目统筹授权：检查已部署的候选审阅诊断修复与已验收 Expert 0.11.0 的适配，完成必要离线回归和新版本打包，交项目统筹独立验收；先不重新付费生成。后端实际部署依据为 `docs/deployment/2026-10-17-candidate-review-verification.md`，不改其冻结 manifest。

本聊天仅负责 Expert 源文件、相关离线回归、验证器和新发布文件。保留 0.11.0 及全部旧发布文件，保留远程 streamable-http、原生凭据声明与本地上传两工具；不改后端、数据库、部署、宿主安装/缓存或用户凭据。本轮真实 create/render/retry/accept/trim/assemble/close 调用为零；离线夹具不使用真实任务、素材或密钥。无 commit/push。

## 最小适配决策

现有 reason/timing 白名单解析与后端一致，保留解析实现。补充原生 MCP `result.isError + structuredContent / JSON text` 与兼容 bridge `error.data` 的读法、两层 reason、两种状态摘要 token、无 TTL、合法 review/render 状态、安全恢复、缺字段的不确定性和 4/5/6/8 生成时长限制。正常查询节奏不变；刷新不自动重放写操作，不用时长计算替代完整回放与授权。

## 验证计划

- 旧包与源目录逐字节基线、旧发布文件 SHA-256 保护；新 ZIP 明确差异与逐文件 manifest。
- Expert 桥接/上传完整离线回归；真实后端代码的 native MCP / GET / token 相关离线测试；类型检查。
- 新版本验证器的两种本地模式握手、精确工具集合和失败关闭；既有版本验证继续保留。
- 指令消费模拟覆盖 token 过期误判、缺字段、剪辑/付费边界、原生错误封装与时长枚举。
- 包内相对链接、私有数据和凭据模式检查。离线通过不等于 WorkBuddy 原生安装或在线验收。

## 执行记录

已完成指令适配、新版本验证器和回归，冻结 `workbuddy-expert/releases/lampstage-creative-expert-0.11.1.zip`（110367 字节、23 文件），SHA-256：`C5649F7C3BD6983A990EEB78C2CB76B13FF4B8B5346E7EB8DEF6815C708C4C3F`。附逐文件 manifest、验证 JSON、摘要与发布说明；7 更新、1 新增、15 不变，旧发布文件 44 项均保留。原生连接声明和错误解析字节未变，桥接仅版本变更。

验证：Expert 89/89；后端 native/GET/token 定向 27/27；Python 38/38；完整视频主套件 251 通过、22 跳过、0 失败，另 provider mock 13/13；实际 ZIP CLI 校验退出 0，58 个相对链接和敏感模式扫描通过。指令消费模拟由 4 场景基线扩至 6 场景复核。

全仓 `npm run typecheck` 退出 2：30 个错误集中在另一个工作范围的 desktop-auth 仓库接口 `transaction/transact` 不一致与隐式 any，涉及 memory-repository.ts、service.ts、desktop-auth-core.test.ts；本轮未修改这些文件，不能声称全仓类型通过。详见[审查记录](../workbuddy-expert/validation/2026-10-17-candidate-review-adaptation.md)。

修改文件范围：Expert 包内上述 8 项；包外 2 个验证器文件、3 个回归测试文件、README/离线校验说明、本任务/审查记录及 5 个新发布文件。实际 spawn 参数见审查记录，主代理完成最终回归和冻结，待项目统筹独立验收。

未做：真实业务写操作与付费生成均 0，未部署/改 DB/安装/改缓存或凭据；宿主安装、原生鉴权及真实候选恢复保持未验。用于复刻目的触碰 Hypit 源码：否。没有新增第三方依赖。

需要后续决定：项目统筹处理/复核全仓类型错误，并独立验收发布包。候选具体剪辑须由实际用户完整回放认可；本轮不请求也不执行任何额外付费。
