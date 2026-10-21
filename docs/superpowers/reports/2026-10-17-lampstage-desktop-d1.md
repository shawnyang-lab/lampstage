# Lampstage Desktop D1 验收报告

日期：2026-10-17。结论：**D1独立桌面宿主与插件接缝通过本地开发验收**。当前是Windows离线演示，尚不是商家安装包；D2身份/模型网关/业务接入与D3发行工作仍未完成。

## 已实现的行为

- 官方Electron → Desktop Host → dsh profile → Web/AgentLoop为唯一执行链。独立产品目录 `apps/desktop-harness`；固定上游 `687f282e8625c6b8d11ff58211a90524be2e4317`，版本0.2.1-rc.2。
- Lampstage品牌、中文界面、“离线演示 / 未绑定账号”状态。输入“生成演示图片”经过真实流式adapter和工具调度，生成固定、有离线标记的本地示例图。
- 聊天工具卡与右侧作品从持久Session结果及SessionProjection读取。作品区明确显示当前会话最近100件，重启恢复时不重新执行生成。
- Windows当前用户DPAPI CredentialProvider实现完整接口，包括原子写入、跨进程互斥、提交后通知、损坏拒绝与错误脱敏；没有环境或明文YAML回退。这里只验证合成值和本地桌面内部授权，不代表商家登录已经实现。
- 产品bundle关闭105个默认上游行，保留81个明确允许行并插入4个产品行；默认preset为空。执行器只允许 `lampstage_demo_image`。默认账号、在线模型、遥测/会话上传、插件安装及未使用Office/Python启动依赖关闭。
- 专用home/userData不继承现有Harness配置。默认工作区位于专用home中。初始化、正常启动与恢复使用同一bundle；启动前校验固定bundle顺序、无外部依赖及空用户patch。D1设置只读，Host拒绝配置表单写入和原生文档编辑。

## 真实桌面验收

统筹使用官方 `start:desktop` 启动Electron44.7.0，以Playwright/CDP仅连接本轮自有测试应用，未连接用户已有浏览器或账号。初始错误运行数据保留在D1B的 `first-run-before-composition-fix`，最终数据为重新创建的专用home。

1. 发送一次明确演示指令，完成1轮2步。结果jobId为 `demo-99ba7402-9118-433d-b150-eaf715e49cb3`，聊天卡与作品区一致，作品数量1。
2. 正常退出，随后使用相同专用home重开。恢复同一会话 `0e94c39d-41e0-4668-9e34-314ddb57b3d0`、同一jobId与1件作品；未再发送指令。
3. 退出后直接核对持久日志：工具调用与结果重启前后都各1；事件由19增至20，唯一增量为 `session/end-seed` 恢复事件。没有新模型请求或生成。
4. 最后正常退出码0。桌面PID34208、Host PID33048、启动器PID9796均不存在；当轮4个监听端口55419、54469、54468、54467均释放。没有留运行中的桌面或Host。
5. 专用home内DPAPI文件存在且格式头正确，明文 `.credentials.yaml` 不存在；本机工作区位于产品专用目录。未读取或输入任何真实供应商Key。

![重启后的聊天工具卡和作品区](../../../.codex-tmp/commerce-agent/desktop/d1b/desktop-restored.png)

证据目录统一为 `.codex-tmp/commerce-agent/desktop/d1b/`：`session-before-restart.json`、`session-after-restart.json`、`session-restart-audit.json`、`desktop-owned-listeners.json`、`desktop-cleanup-audit.json`、`desktop-restored.png`。诊断日志隐藏调试器地址，不含凭据值。

## 验证结果

| 检查 | 实际结果 | 证据 |
|---|---|---|
| `Build-Lampstage.ps1` → `build:artifacts` | 7项通过，42.57秒，退出0 | `product-build-final.log` |
| 同一脚本 → `build:check` | 2项通过，12.39秒，退出0 | 同上 |
| Lampstage全部新插件、真实bundle组合、只读设置、产品启动策略、Host生命周期、preload聚焦回归 | 10文件，77通过、1跳过，8.82秒，退出0 | `acceptance-tests.log` |
| 既有settings/config-editor/controller与只读策略回归 | 8文件，66通过，退出0 | `settings-tests.log` |
| 既有网站 `apps/web` 的 `npm run typecheck` | 退出0 | `website-typecheck.log` |
| Electron生成、重启恢复及退出清理 | 通过，见上节 | 两份audit JSON及截图 |

唯一跳过项是“非Windows系统应拒绝DPAPI”的平台分支；本机为Windows。Windows真实DPAPI写入、独立进程恢复、并发写入、删除、损坏拒绝与脱敏测试均执行通过。测试组之间有重叠，不把表内数量相加为独立总数。

聚焦回归命令（在独立产品目录运行，`<pnpm>`为父仓库D1B/tooling下固定pnpm.mjs）：

```text
node <pnpm> exec vitest run packages/lampstage packages/bundle/lampstage-desktop/tests apps/desktop/tests/lampstage-product.spec.ts apps/desktop/tests/host-process.spec.ts apps/desktop/tests/preload-app.spec.ts --maxWorkers=4 --reporter=verbose
```

未运行上游全量会安装可选Claude Agent SDK或访问真实供应商的e2e；未把聚焦通过写成全量上游测试通过。

## 运行中发现并已关闭的问题

- Cordis patch的已有id加name不会替换插件身份：改为禁用原credentials/config-editor，再插入独立产品ID；真实YAML组合回归锁定行为。
- Harness在用户请求后追加user-role runtime-context：演示adapter按真实用户来源识别意图，忽略注入上下文；回归覆盖用户请求后及工具结果后的上下文，防止漏调用或重复调用。
- 默认工作区落入系统Documents：用专用home配置覆盖；新home实跑验证。
- 桌面bootstrap用了未注册的zh-CN偏好：改为注册ID zh，最终截图验证中文；构建固定窗口标题Lampstage。
- 原设置路径可打开并重载profile文档：D1采用Host侧只读编辑器，拒绝表单和原生文档写入；原有设置功能回归通过。

## 来源、依赖与修改记录

初始官方归档16297文件全部哈希验证；产品副本最初与其一致。最终源码清单比较16289个非环境模板文件：20个原文件修改、0缺失、48个新增产品源码/资源/说明文件；8个公开环境模板未读取纳入本次差异检查。完整根、vendor及native LICENSE与基线逐文件一致。

固定工具链为Node22.20、pnpm11.28.5、Electron44.7.0、Koffi3.1.1。初始安装使用ignore-scripts，未运行Lefthook或更改全局工具；未下载Office/Python运行资产。原14个归档内部链接保留为普通指针文本，不宣称它们是可用文件系统链接。

`source-patch-inventory.json`列出源码变化；`installed-license-inventory.json`记录1393个已安装包/版本的声明许可，含未声明和需单独查LICENSE的条目。可选 `@anthropic-ai/claude-agent-sdk` 未安装；通用 `@anthropic-ai/sdk` 属于不同包，声明MIT。根MIT不覆盖所有依赖，本报告不是发行许可放行。

实际原生分派：offline-demo与client-workbench为 `gpt-6-sol / medium / fork_turns=none`；credentials-windows为 `gpt-6-astra / high / fork_turns=none`；只读结构审查为astra/high，产品配置与runtime-context回归为sol/medium。末轮机械差异盘点为luna/low，其将两个Anthropic包混淆，已由主线程按精确包名纠正并重新生成清单。最终构建、真实桌面与验收判断由主线程完成。

## 本机入口与剩余工作

双击 `apps/desktop-harness/Start-Lampstage.cmd`；重建用同目录 `Build-Lampstage.ps1`。这些入口依赖当前开发仓库、Node和局部工具链，没有生成商家安装器。

D1保留上游开发模式CSP警告；设置部分控件仍显示，但Host拒绝持久修改。首次英文运行创建的作品页签可能缓存Works标题，重新打开页签采用当前中文标题。后续发行需独立处理应用协议、签名、自有更新源、CSP以及干净Windows安装/更新/卸载。

下阶段按已批准设计编写D2准确规格：桌面身份/撤销、单次流式模型网关、确定性图片命令层及隔离服务集成。原网站与三个旧专项维持冻结；任何共享文件修改先声明范围和唯一负责人。真实付费、生产迁移、部署、commit/push及真实任务worker仍未执行。
