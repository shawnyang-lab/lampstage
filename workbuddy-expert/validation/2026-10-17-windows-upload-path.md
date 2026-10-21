# Expert 0.11.2 · Windows 路径适配审查

本轮处理已授权的 Expert 修复及重新打包。产物待统筹验收；不把离线验证写成原生宿主通过。用于复刻目的阅读或触碰 Hypit 源码：否。没有新增依赖、业务网络请求、真实上传或付费生成，没有修改后端、数据库、部署、宿主配置或凭据。

## 证据与实现

0.11.1 原生运行反馈是本次定位输入；反馈中的真实素材、路径、任务及凭据不复制到客户包。根因由本地合成临时文件复现确认：Windows 的 `path.normalize` 会将正斜杠变为反斜杠，原来的严格字符串等式因此误拒绝输入。这不意味着所有泛化 `-32000` 都由该原因引起，也不能把两次相同泛化错误直接解释为权限拒绝。

先新增 Windows 原文件三种分隔符及结构化预检测试，修复前实际 2 失败、0 通过；最小修复后首轮 17/17 通过，最终完整 Expert 96/96 通过。证据位于仓库 `.codex-tmp/expert-windows-path-20261017/` 的 `preflight-red.txt`、`preflight-green.txt` 与 `final-*.txt`，不进入安装包。

新增纯字符串检查模块只返回布尔值，不解析当前目录、不扫描、不返回替代路径。Windows 明确接受盘符/UNC 及两种分隔符；实际 `lstat/readFile` 保持原输入。跨平台纯矩阵显式指定 win32/posix，避免在 POSIX CI 跳过 Windows 规则。实际 Windows 集成测试使用同一份合成文件，验证三次明确请求的 multipart 字节一致；不是对用户文件的重试。

六类预检原因对应参数、路径、格式扩展名、普通文件、长度和文件头。错误带固定阶段、未尝试上传和不自动重试字段，不回显路径。完整桥复用本地专用模式的 EACCES/EPERM 与未找到映射；两个模式的 `lstat` 和 `readFile` 权限失败均保留停止行为。本轮未改 HTTP 上传端点、凭据声明、视频业务或候选错误解析。

## 验证结果

| 命令/检查 | 实际结果 |
| --- | --- |
| `node --test` 全部 10 个 Expert 测试文件 | 96 tests / 96 pass / 0 fail / 0 skipped |
| `python -B -m unittest discover -s workbuddy-expert/validation -p test_*.py -v` | Ran 40 tests；OK |
| `npm run video:test` | 主套件 273 tests / 251 pass / 0 fail / 22 skipped；provider mock 13/13 |
| `npm run typecheck` | 退出 2，8 个错误；本轮未修改相关文件 |
| 实际发布验证入口 | 退出 0，`status=verified`，24 文件；28 工具完整桥、2 工具本地专用桥；版本均为 0.11.2 |
| 源码/ZIP/manifest | 文件集合及字节相同；CRC 正常；60 个包内相对链接、6 项技能及敏感模式检查通过 |
| 旧发布保护 | 49 个原有发布文件摘要全部一致 |

Expert 相比 0.11.1 新增 7 项：3 项上传行为回归与 4 项路径矩阵。验证器新增 2 项：接受严格 0.11.2 的固定声明并保留离线标志；两个模式拒绝旧握手版本。既有断言保留，版本相关断言随发布号明确更新。全部进程在不携带真实凭据的环境中运行，网络测试仅使用合成依赖或回环 mock。

本次全仓类型错误明细：

- `apps/desktop-harness/packages/lampstage/desktop-auth/src/broker.ts`：3 个 TS5097。
- `apps/desktop-harness/packages/lampstage/desktop-auth/src/loopback.ts`、`transport.ts`：各 1 个 TS5097。
- `apps/web/scripts/tests/desktop-auth-integration.test.ts`：1 个 TS5097。
- `apps/web/lib/desktop-auth-http/node-server.ts`：1 个 TS2322，Uint8Array 与 BodyInit 不兼容。
- `apps/web/scripts/tests/desktop-auth-http.test.ts`：1 个 TS2322，header 对象包含可能为 undefined 的值。

这是当前实际检查结果，不复用 0.11.1 发布时的 transaction/transact 历史错误，也不改写旧发布说明。共享工作区后续修复或验证结果须由新的运行证据记录。

## 独立复核与指引

路径与权限边界经过只读代码复核，无阻断项；指引基线 2 场景与新版 4 场景离线推演完成。子任务实际调用参数：路径复核 `gpt-6-sol / medium / fork_turns=none`；验证器维护复用原 `gpt-6-sol / medium / fork_turns=none` 子任务；指引推演复用原 `gpt-6-luna / low / fork_turns=none` 子任务。模型与推理配置依据主代理实际 spawn 记录，主代理负责代码及结果验收。

新版四场景结果：

1. 两次泛化错误仍不确定阶段/根因，不默认权限拒绝、不自动第三次尝试；核对实际版本及安全诊断。
2. 两次工具尝试不能报告成一次；上传 HTTP 数缺证据时未知、生成次数按实记录、金额 `unpriced`。
3. `invalid_path + upload_attempted:false` 记一次工具尝试和零次已发上传；核对明确绝对路径，不自动改路径、移动文件或换通道。
4. 明确 EACCES/EPERM 立即停止同一资源操作，走宿主原生权限/故障流程，不读取缓存或凭据。

## 交付与限制

新包：[0.11.2 ZIP](../releases/lampstage-creative-expert-0.11.2.zip)，114,154 字节，SHA-256 `613AA68445BA5514C45BC110E66DB9EDBFAF4DAD455169FEE72EB38F52293655`。完整差异与机器记录见[发布说明](../releases/lampstage-creative-expert-0.11.2.release.md)和[验证 JSON](../releases/lampstage-creative-expert-0.11.2.validation.json)。

真实上传、创建、生成调用均为 0；未取得账单，不推导实际结算金额为零。全仓类型检查失败和视频 22 项既有跳过仍保留。未对 0.11.2 执行原生安装、凭据验证或真实上传；统筹后续须通过原生支持的更新/“立即测试”流程开启新会话，确认实际版本及工具后独立验收。没有需要本轮用户另行拍板的实现问题。
