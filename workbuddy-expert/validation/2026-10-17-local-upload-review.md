# 0.11.0 本地上传接入审查

2026-10-17。实现与离线验收已完成；WorkBuddy 安装、原生密钥表单、认证请求与真实素材上传仍待验收。

## 根因与宿主证据

0.10.1 的原生 `.mcp.json` 只声明远程 `lampstage`，没有启动随包附带的本地桥。远程仅提供 URL 导入，本地绝对路径不能通过该入口上传。图片的 SHA256 名称由共用存储去重逻辑产生，不能证明客户端上传通道变更。聊天附件也未证实会自动成为 Lampstage 资产。

本轮在正式 WorkBuddy 5.8.3 原生界面看到 `lampstage` 为 27/27 工具已启用；专家详情显示 v0.10.1。只记录界面状态，未读取安装缓存，也未声称界面版本证明文件字节一致。另有 WorkBuddy AI 5.8.4 安装，此轮没有向该应用添加配置。

“添加 MCP”实际打开整份配置编辑器，未提供专用凭据表单；在内容检查前退出，没有读取或保存凭据。随后只读检查正式 WorkBuddy 的应用发行代码，不读取用户配置、缓存、账户凭据或原始日志：

- `main/module.app-server.js`：`readMcpServersDeclaration`／`readMcpServersFile` 将专家内声明文件目录传给规范化函数；`resolveExpertMcpLaunchConfig`／`resolveArgPath` 将 `./` 开头的参数解析到该目录内。因此本包根声明中的 `./scripts/lampstage-http.mjs` 可移植，启动开关原样保留。
- `main/server.js`：`importServer` 先调用 `applyTokenValues`；该函数递归处理字符串、数组和对象，故 `env` 中的占位符也会替换，同时剥去 `x-workbuddy` 展示元信息。
- renderer `contexts-DgzzFjnf.js`：`getMcpTokenSchema`／`connectExpertDependency` 按 `workbuddy.auth.type=token` 请求原生表单，不限定 HTTP 传输，并将返回的 token values 交给 importServer。`localizeWorkbuddyMeta` 处理双语字段。
- 若存在 `existingMcpId`，该路径可能跳过重新导入，故不能保证重导入专家会更新现有同名连接器。

上述仅为 5.8.3 代码证据，没有复制宿主代码进实现或发行包，没有调用宿主内部 API 绕过界面。官方依据为[专家依赖声明](https://open.workbuddy.cn/docs/expert)和[连接器开发](https://open.workbuddy.cn/docs/connector)；独立连接器文档明确支持 stdio 的原生 token→env，但本次使用的专家内嵌路径另外以应用代码核对。

## 实现

根 `.mcp.json` 新增 `lampstage-local-upload`，通过 `node ./scripts/lampstage-http.mjs --local-upload-only` 启动，声明 Node 20 runtime、固定 API 基址、密码类型原生字段与 env 占位符。原远程连接器对象与仓库 HEAD 逐字段相同，不读取或迁移旧密钥。两个连接应由用户配置同一 Lampstage 账户。

专用模式的 tools/list 和 tools/call 都只接纳 `upload_local_asset` 与 `check_local_upload_connection`。后者仅允许显式空对象，使用本进程的凭据执行认证只读 GET `/account/usage`；前者保持精确路径、类型／大小／文件头校验和原有 multipart 路由。没有凭据时，专用模式在文件读取前失败。EACCES／EPERM 固定映射为 `local_asset_access_denied`、`retryable:false`，要求原生处理后再继续；ENOENT／ENOTDIR 映射为 `local_asset_not_found`。错误不回显系统原始路径。

旧完整桥继续有 28 个工具；两个声明连接合计 29 个，包含远程 27 和本地 2。没有把完整 28 工具桥再注册一遍。专家指引补充实际工具发现、首次本地凭据检查、附件证据、文件名误判和宿主拒绝后的停止规则；正常任务不反复认证检查或新增付费试单。

只读行为基线发现旧指引会建议公开 URL／换通道，且缺少本地连接验证与同资源拒绝处理。修订后 A–C 场景满足路由、认证和拒绝边界。D 场景进一步区分未经授权自动扫描与用户明确要求且宿主已授权的限定查找；E 明确同名连接器不一定被重导入更新。该行为检查不是 WorkBuddy 真实任务验收。

## 失败、修正与实际结果

- 本地模式第一轮 RED：6 项中 4 项失败，证明原脚本缺少模式隔离、连接检查、版本和无密钥前置拒绝；首轮 GREEN 6/6。
- 主审发现泛化错误掩盖权限拒绝；合成 EACCES／EPERM 和 ENOENT 用例先 2/2 失败，补安全错误码后最终新测试 9/9。multipart 改为解析边界后字节精确比较，并直接检查未转义的错误消息，避免 Windows 路径转义造成脱敏测试假通过。
- 根代理最终运行全部九个 `*expert*.test.mjs`：85 tests，85 pass，0 fail，0 skip，4125.0093 ms。原 76 项未改断言。
- `npm run typecheck`：退出码 0。
- 独立审查指出原离线校验器只接受 0.10.1 的旧声明摘要，不能验证新包。改为按版本分别冻结；新测试 RED 后 GREEN，未删除旧 pin 或放宽未知版本。
- 根代理合并运行实际取证入口及纯证据判定测试：35 tests，OK（18+17）。
- 根代理对实际 0.11.0 ZIP 运行取证 CLI：退出码 0，`status=verified`，22 成员，默认完整模式 28 工具和专用模式 2 工具握手均通过。`installed=false`、`online_verified=false`、`workbuddy_import_verified=false`、`remote_live_verified=false`。
- 包内 52 个相对 Markdown 链接有效；敏感模式扫描通过。ZIP SHA-256 为 `A56560A3A466130AA398FAD73828FB318D143DF8F9C72837AA28E9F92728E885`，103,680 字节。原生 `.mcp.json` pin 为 `06c94e293638fcbf6a1e31acda0cc21bb282a38bcd94fae4064b40ae59c38408`。

## 委派记录

以下模型及推理档位来自实际 spawn 参数，非子代理自报：

- `upload_provenance_readonly`：gpt-6-sol / medium / fork_turns=none，上传与存储来源只读核对。
- `local_connector_native_auth_design`：gpt-6-sol / medium / fork_turns=none，官方契约与宿主发行代码独立核对。
- `local_upload_bridge_mode`：gpt-6-sol / medium / fork_turns=none，仅桥接脚本及新增测试。
- `upload_guidance_baseline`：gpt-6-luna / low / fork_turns=none，行为基线及复核。
- `local_upload_candidate_review`：gpt-6-sol / medium / fork_turns=none，独立候选审查。
- `offline_validator_review`：此前实际以 gpt-6-sol / medium / fork_turns=none 创建，本轮 followup 仅更新校验器及测试；未覆盖模型配置。

主代理负责需求、原生 UI 检查、方案决策、源码文档、最终回归、实际 ZIP 验证和验收结论。无平行文件写入。

## 限制及待验收

本轮未在 WorkBuddy 安装 0.11.0、未触发或操作原生认证表单、未读取密钥、未访问用户两份素材、未调用线上 Lampstage API、未上传或付费生成；未改后端、部署、数据库及宿主安全设置。先前 `ipc_fail` 的宿主原因未由本轮修复，不能通过新桥或离线校验器重试已拒绝的同一资源。用于复刻目的触碰 Hypit 源码：否。

用户须通过原生更新与凭据流程完成最后接入；出现表单后只在原生字段填写，缺失则继续诊断而非聊天收集凭据。真实会话工具发现、一次认证只读检查、获准的真实图片和视频上传响应分别记录，才可宣称本地上传已打通。
