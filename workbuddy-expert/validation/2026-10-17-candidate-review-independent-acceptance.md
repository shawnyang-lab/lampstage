# Expert 0.11.1 后端适配包独立验收

2026-10-17。用户授权 Expert 同步已部署的后端修复、检查适配并重新打包，由统筹代理独立验收，先不重新付费生成。

## 结论与范围

**0.11.1 安装包的适配、离线回归与发布内容独立验收通过。** 规范/安全和需求/契约两路审查均无实质问题。可交付此包进入后续 WorkBuddy 原生更新验收。

此结论不包括 WorkBuddy 安装、真实带凭据调用或原任务恢复。全仓类型检查存在包外 desktop-auth 错误，不声称整仓检查通过；此包不包含或依赖该模块，也没有借本次发布重新部署它。

## 固定对象与实际差异

| 对象 | SHA-256 |
| --- | --- |
| 已接受 0.11.0 基线 | `a56560a3a466130aa398fad73828fb318d143df8f9c72837aa28e9f92728e885` |
| 本次 0.11.1 ZIP | `c5649f7c3bd6983a990eeb78c2cb76b13ff4b8b5346e7eb8def6815c708c4c3f` |

实际 ZIP 为 110367 字节、23 个文件：7 个既有文件更新，新增 `skills/video-generation/references/candidate-review-recovery.md`，15 个不变，无删除。使用实际包的逐文件比较，未将共享工作区其他改动纳入差异。44 个原有发布文件摘要全部不变；新包与 manifest、当前源目录逐字节一致。

`.mcp.json` 与错误解析 `lifecycle-errors.mjs` 均与基线相同，桥接运行代码只更新握手版本字符串。包内 58 个相对 Markdown 链接有效；文本敏感模式和私有任务/素材标记检查通过。唯一二进制是基线已有的 `avatars/expert.png`，字节未变、PNG 文件头有效。没有将真实任务 ID、token、私有视频或生产回执带入包。

主要变化为：区分两层时长原因和两种无 TTL 状态摘要；识别原生 MCP 业务错误与兼容桥错误封装；恢复时读取最新状态、缺字段保留不确定性；明确 4/5/6/8 请求时长与小数源窗的区别；接受后使用后续正常查询所得的新摘要；不增加正常轮询，不自动裁剪、重放写操作或付费重试。具体剪辑仍需完整回放审阅及有效授权。

## 统筹代理实际重跑

| 检查 | 实际输出 |
| --- | --- |
| 根目录全部九个 `scripts/tests/*expert*.test.mjs` | `tests 89 / pass 89 / fail 0 / skipped 0`，退出 0 |
| `python -B -m unittest validation.test_validate_expert_release validation.test_fail_closed_evidence -q` | `Ran 38 tests`、`OK`，退出 0 |
| 公开查询、候选质量、quality MCP、reference API 与新增 native Expert 契约五个 TS 测试文件 | `tests 27 / pass 27 / fail 0 / skipped 0`，退出 0 |
| 实际 ZIP 校验器，固定版本和上述 SHA，指定本机 Node | `status=verified`，23 文件，完整模式 28 工具，本地上传专用模式 2 工具，退出 0 |

新增测试数量与实现者记录一致：原 85 项专家测试增加 4 项，原 35 项 Python 校验增加 3 项；27 项后端定向包含新增 4 项 native 错误封装用例。根代理检查新增 native 测试使用合成路由响应，不访问真实数据库、鉴权或收费上游。

实际校验器返回 `installed=false`、`online_verified=false`、`workbuddy_import_verified=false`、`remote_live_verified=false`。声明的远程 27 + 本地 2 工具不是实际线上发现结果。

根代理读取了 Expert 的全仓类型检查日志：`npm run typecheck` 退出 2，30 个错误集中于 `lib/desktop-auth/memory-repository.ts`、`lib/desktop-auth/service.ts`、`scripts/tests/desktop-auth-core.test.ts` 的 `transaction/transact` 不一致及回调隐式 any。根代理没有重跑或修改这三个包外文件；该检查保持未通过。实现者的视频完整套件 251 通过、22 跳过及 provider mock 13 通过属于其验证记录，不冒充统筹代理本轮重跑结果。

## 两路独立审查

### 规范与安全

硬规范违规 0，实质代码气味 0。未发现秘密泄漏、自动付费/写入、新增无意义调用或错误通道混淆。恢复指南明确禁止打印 token、自动重放写操作，以及未经回放和授权的剪辑。

### 需求与后端契约

实质缺失 0、越界 0、错误实现 0。字段及行为与当前 GET、候选审阅路由、MCP dispatcher 对齐；保留未完成宿主验证的明确说明。

上述两个子代理实际 spawn 参数均为 `model=gpt-6-sol`、`reasoning_effort=medium`、`fork_turns=none`，名称 `expert0111_standards_review` 和 `expert0111_spec_review`。前置后端只读核对 `expert_backend_contract_acceptance` 使用相同实际参数。Expert 是用户指定的既有聊天，发送任务时未覆盖其模型设置。统筹代理固定审查对象、独立重跑并负责最终判断。

## 交付与未验事项

- [0.11.1 安装包](../releases/lampstage-creative-expert-0.11.1.zip)及[发布说明](../releases/lampstage-creative-expert-0.11.1.release.md)。
- WorkBuddy 原生更新、原生凭据认证只读验证、当前会话工具发现、真实上传及原任务恢复尚未验收。
- 后端已部署及原候选可恢复条件沿用[后端部署验证](../../docs/deployment/2026-10-17-candidate-review-verification.md)。本轮没有读取/写入生产任务，不声称重新核对了其当前生产状态；此前 0.21 秒剪辑仅数学兼容，仍待具体完整回放认可。
- 临时验收证据：`.codex-tmp/expert-candidate-backend-acceptance-20261017/`，包括实际包差异、固定摘要、独立测试日志、内容检查和结构化验证结果。

本轮真实业务写操作与付费生成均为 0，没有安装或覆盖 WorkBuddy、读取/打印秘密、真实上传、剪辑/接受/重试/合成/关闭任务、生产部署、数据库改动、commit/push 或新依赖。用于复刻目的触碰 Hypit 源码：否。
