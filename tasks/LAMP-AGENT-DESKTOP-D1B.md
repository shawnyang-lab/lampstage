[已完成：D1本地开发验收；非商家发行版]

# DESKTOP-D1B 商家桌面离线纵向验证

用户于2026-10-17接受桌面设计并授权先推进D1，本规格承接CONTROL50–51。D1A的固定源码与哈希为只读基线，本批是已授权D1的具体实施边界。

## 写入范围与负责人

- 统筹：新建独立 `apps/desktop-harness/**`；宿主、bundle、构建配置、安装、集成和验收；新增 `.codex-tmp/commerce-agent/desktop/d1b/**` 工具链、合成运行数据和报告；维护本规格、D1B计划、控制单、第三方登记。
- 离线插件子任务：仅 `apps/desktop-harness/packages/lampstage/offline-demo/**`，普通开发，gpt-6-sol / medium。
- 系统凭据子任务：仅 `apps/desktop-harness/packages/lampstage/credentials-windows/**`，系统接口存在不确定性，gpt-6-astra / high。
- 客户端插件子任务：仅 `apps/desktop-harness/packages/lampstage/client-workbench/**`，gpt-6-sol / medium；统筹整合。子任务不得编辑共享manifest、aggregate tsconfig、锁文件或互相目录。

产品目录从官方commit `687f282e8625c6b8d11ff58211a90524be2e4317` 基线复制。14个已审查symlink继续保留普通指针文本，完整记录限制；不创建链接、不把副本称为原始checkout。根与vendor/native版权全文保留。旧网站、原三专项、Prisma、生产设置、环境文件保持冻结。

## 准确实施目标

1. 继续使用官方Electron → Desktop Host → dsh profile → Web/AgentLoop启动链，不增加第二个Agent loop。
2. 新产品bundle用于初始化、正常启动和故障恢复。配置只加载必要会话、持久化、Web/UI与离线插件；禁用默认账号、在线模型、模型标题、会话上传、遥测、插件安装、默认可执行工具及会话preset里的同类能力。执行工具白名单只允许 `lampstage_demo_image`。
3. 离线模型使用ctx.llm adapter流式输出；“生成演示图片”触发真实工具调用。工具生成带离线标记的本地演示图片/元数据，稳定jobId和结果记入Harness Session；Web工具卡与作品区从已持久结果恢复，重启不得重复执行。
4. 新credentials provider实现完整CredentialProvider接口。Windows DPAPI当前用户保护，不使用环境或明文YAML回退；仅以合成值验证写入、重启读取、删除、损坏拒绝、日志脱敏。D1不收集用户真实凭据，不声明登录已实现。
5. 明确产品名称Lampstage与“离线演示 / 未绑定账号”。保留真实桌面退出、Host清理与OS动态端口。

## 依赖与构建授权

允许在独立D1B工具目录安装固定 `pnpm@11.28.5`（MIT），不改全局工具。产品依赖依据官方锁安装，初始一律 `--ignore-scripts`、CI=true；不运行Lefthook。可在审阅后只重建必要esbuild/koffi/node-pty，下载固定Electron44.7.0官方运行时，不运行发布/签名/安装器构建。

先排除 `packages/subagent/subagent-claude-code` 的workspace选择、Host编译引用和bundler选择，并确认不安装其单独许可SDK。其他完整上游声明保留；MPL-2.0的libreoffice-kit/lightningcss和仅开发LGPL-3.0-only的eslint-plugin-sonarjs须明确记录用途与再分发限制，不能宣称所有依赖均MIT。本批不分发产物。未使用Office/Python资产不下载，产品模式显式取消其运行要求。

统筹可修改新产品副本的根package/workspace/lock、tsconfig聚合/paths、tsdown、desktop/main/project-manager/dev启动器、desktop-host入口/manifest，以及必要的独立品牌设置与测试。不得修改冻结上游基线。不得安装自定义许可SDK来绕过选择失败。

## 验证与完成条件

- 插件聚焦测试：流式内容、单次工具调用/结果、事件持久性、工具拒绝、CredentialProvider完整读写与并发/失败语义；真实Windows DPAPI合成数据重启验证，不打印值。
- 最新 `build:artifacts` 后运行 `build:check`。若官方聚合涉及明确排除的可选包，准确调整选择并记录，不伪造通过。既有网站按仓库规则运行typecheck，结果与桌面分开。
- 真正启动Electron，执行演示交互并检查作品卡；退出后重启恢复同一会话、相同jobId与作品数量；再次退出核实端口和Host进程释放。
- 使用专用DSH_HOME/Electron userData和净化环境。所有运行数据均为合成，禁止读取现有用户账号、密钥或环境文件。不得启动在线模型、真实业务worker、付费任务或生产服务。
- 执行记录包括实际命令结果、产物位置、已知限制与未完成项；由统筹验收，不把源码/构建通过等同商家可分发版本完成。

无Hypit源码阅读或复刻；不commit/push/部署/迁移。本批无需要重复请求的常规实施授权。

## 执行记录

2026-10-17由统筹完成验收。最终 `Build-Lampstage.ps1` 的7项artifacts和2项check全部通过；聚焦回归10文件77项通过、1项非Windows分支跳过；设置/editor/controller回归8文件66项通过；既有网站typecheck退出0。

真实Electron发送一次“生成演示图片”，产生一个工具调用/结果，聊天卡与作品区jobId一致。正常退出重开恢复同一会话、同一jobId及1件作品；工具调用/结果数仍各1，日志只新增1个session/end-seed恢复事件。再次正常退出后检查桌面、Host、启动器及4个监听端口均已释放。Windows DPAPI合成读写、独立进程恢复、删除、并发和损坏拒绝通过；实际桌面新home仅出现DPAPI保护文件，没有明文.credentials.yaml。

真实运行发现的组合替换、runtime-context意图识别、独立工作区和中文初始化问题均已修复并回归。D1采用只读配置；保留设置表单的显示，但Host拒绝写入与打开原生配置文档。源码与许可审计记录排除了可选Claude Agent SDK，保留通用MIT Anthropic API SDK的准确身份，不混淆两者。

完整证据、实际命令及已知限制见 `docs/superpowers/reports/2026-10-17-lampstage-desktop-d1.md`。本机入口为 `apps/desktop-harness/Start-Lampstage.cmd`；D1不代表账号、云模型、业务计费、商家安装器或完整项目完成。
