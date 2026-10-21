# Lampstage Desktop D1B Implementation Plan

> 沿用subagent-driven-development。用户已接受设计及本地D1实施，不重复询问执行方式；不commit/push覆盖技能默认提交步骤。

**Goal:** 在真实Windows Electron内完成离线模型→工具→持久作品→重启恢复，并验证系统保护凭据provider。

**Architecture:** 唯一执行循环是官方Harness，产品差异由独立bundle和插件实现。Windows credentials使用DPAPI当前用户保护；没有在线凭据或付费行为。

**Tech Stack:** 固定DeepSeek Harness 0.2.1-rc.2源码、Node22.20、pnpm11.28.5、Electron44.7、Cordis/React/TypeScript、Windows DPAPI/Koffi。

## 1. 独立副本与工具链（统筹）

- [x] 从D1A已验证基线复制到全新apps/desktop-harness，保留版权和原14个指针文件；记录副本文件计数与哈希。
- [x] 新增LAMPSTAGE-DESKTOP.md与补丁范围记录。排除可选Claude SDK包的workspace/Host/bundler路径；初次安装仅ignore-scripts。
- [x] 在D1B/tooling局部安装pnpm精确版本，依官方锁安装产品依赖；保留锁变化与许可报告，审阅后重建必需模块。

## 2. 独立Host插件（子任务）

- [x] offline-demo：实现真实LLM adapter的流式输出、显式演示意图到单次lampstage_demo_image调用、持久元数据与拒绝其他工具；测试取消和重放。
- [x] credentials-windows：完整CredentialProvider，DPAPI加密文件原子落盘、互斥读改写、提交后事件、损坏失败关闭，无环境回退；合成数据验证与可审阅测试。
- [x] 每个子任务只编辑自己目录，统筹接入共享构建图；先规格审查再代码质量审查，不通过项由owner修复或主线程处理。

## 3. 产品启动与配置（统筹）

- [x] packages/bundle/lampstage-desktop：明确必要服务和Web client组合，避免默认preset重新开启工具；只允许离线工具。
- [x] apps/desktop/src/project-manager.ts：初始化/运行/恢复同一产品bundle；apps/desktop/src/main.ts：产品离线首次启动/激活/重启/退出恢复路径，避免账号watch/welcome依赖。
- [x] apps/desktop/scripts/dev.ts与apps/desktop-host/src/index.ts：产品模式明确跳过未使用Office/Python资源，维持参数/IPC一致；净化启动环境、新建专用home/userData。
- [x] packages/lampstage/client-workbench：品牌、离线/未绑定状态、真实toolview与会话作品侧栏，从结果事件投影，无独立全局历史来源。

## 4. 验证与验收（统筹）

- [x] 聚焦插件测试，真实Windows DPAPI合成读写/重启/删除与错误脱敏，工具白名单和插件处置。
- [x] build:artifacts → build:check；旧apps/web npm run typecheck。
- [x] 真正Electron启动执行演示，观察流式消息与作品卡；退出/重启恢复，同一jobId不重复执行；退出核查进程和端口清理。
- [x] 产出验证报告与本地运行入口说明，实际截图；更新规格执行记录、控制单和第三方声明。D1通过才进入后续D2，不冒称商家安装包已完成。

验收状态：2026-10-17已由统筹完成本批并接续D1完整验收；实际结果见 `docs/superpowers/reports/2026-10-17-lampstage-desktop-d1.md`。D1通过不等于商家发行完成。
