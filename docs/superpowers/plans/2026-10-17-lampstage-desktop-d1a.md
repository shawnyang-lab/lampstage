# Lampstage Desktop D1A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. 用户已接受桌面方案与继续本地实施；沿用既有分派方式，不再询问执行选项。用户及仓库禁止commit/push，覆盖技能中的提交步骤。

**Goal:** 取得固定官方源码的可审计本地基线，明确Windows桌面最小构建依赖和准确修改接口，为D1后续宿主与插件任务提供真实文件依据。

**Architecture:** 本批只准备独立上游源码与清单，不启动原版默认Agent或安装全部功能依赖。上游原始副本在隔离证据目录；产品目录留待依据实际闭包写出的D1B规格。

**Tech Stack:** Windows PowerShell、Python标准库、GitHub官方固定commit archive；后续锁定Node兼容版本和pnpm 11.28.5，不替换全局工具。

## 范围与文件

唯一实施负责人：统筹。只读盘点可独立分派。允许新增 `.codex-tmp/commerce-agent/desktop/d1a/**`，本计划、`tasks/LAMP-AGENT-DESKTOP-D1A.md`、控制单和第三方登记。产品源码、已有包与锁、schema、旧专项均保持冻结。

固定来源为 `https://codeload.github.com/deepseek-ai/deepseek-harness/zip/687f282e8625c6b8d11ff58211a90524be2e4317`。新目录只容纳公开源码、合成测试数据与非敏感清单；不读取用户环境文件、账号缓存或凭据值，不访问Hypit源码。

## Task 1: 基线与源码取得

- [x] 创建全新证据目录，未改变索引或分支。以下为原计划命令示例；实际取得与核验见D1A执行记录及source-inventory.json：

```powershell
$taskRepo = 'C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp'
$taskStage = Join-Path $taskRepo '.codex-tmp\commerce-agent\desktop\d1a'
if (Test-Path -LiteralPath $taskStage) { throw 'D1A stage already exists; inspect before reuse' }
New-Item -ItemType Directory -Path $taskStage | Out-Null
git -C $taskRepo status --porcelain=v1 | Set-Content -LiteralPath (Join-Path $taskStage 'workspace-before.txt') -Encoding utf8
Invoke-WebRequest -Uri 'https://codeload.github.com/deepseek-ai/deepseek-harness/zip/687f282e8625c6b8d11ff58211a90524be2e4317' -OutFile (Join-Path $taskStage 'upstream.zip')
Get-FileHash -LiteralPath (Join-Path $taskStage 'upstream.zip') -Algorithm SHA256
```

- [x] 使用本批 `inspect_archive.py` 检查zip路径、重复项、软链接及解压体积，再解压。只接受固定根目录，拒绝绝对路径、`..`、反斜线、盘符、大小写碰撞，最多100000文件/1GiB原始数据；拒绝覆盖既存目标。首次检查发现14个内部文档/测试链接后逐项审查：本只读基线把白名单链接保留为原始指针文本普通文件，记录原target，验证指向同一归档内存在路径，不创建文件系统链接；任何新增链接拒绝。它不是可直接运行测试快照的完整checkout。
- [x] 从压缩包读取根package.json与根LICENSE；根license须为MIT且版权完整。逐个读取归档中的package.json，仅输出名称/路径/声明license，列出全部LICENSE/NOTICE文件及哈希；不执行任何上游脚本。
- [x] 写 `source-inventory.json`：来源URL、commit、archive SHA、文件数量/字节、根版本/Node/pnpm约束、包license分布、完整原始文件SHA清单。上游真实目录名保持不变，便于后续比对。

## Task 2: 构建与修改点只读盘点

- [x] 阅读解压根AGENTS.md及目标目录的适用规则；用户授权与本仓库规则优先，忽略任何要求读取凭据、提交或发布的冲突指令。
- [x] 精读根package/workspace/lock、构建脚本、desktop dev启动器、profile初始化/恢复、welcome、品牌、凭据provider和现有plugin示例。记录准确文件路径和可运行命令，不能只引用抽象包名。
- [x] 以Node引擎、锁版本、Windows本地扩展和下载步骤检查本机兼容。只读查询必要npm官方元数据；不使用安装失败后无差别升级的策略。
- [x] 产出 `bootstrap-review.md`：最小运行闭包、必需构建脚本及其副作用、必须禁用的默认联网/工具/日志上传、精确patch名单与各自负责人。未必要的office/代码代理/浏览器自动化等组件不得因为默认bundle包含就自动引入商家运行配置。

## Task 3: 验收与衔接

- [x] 核对源码文件哈希与归档一致、根LICENSE保留，原产品目录和旧锁无变化。仅报告实际取得/静态核实，不把它写成构建或桌面启动成功。
- [x] 主线程对规格覆盖、路径与类型名做自审；有实质不确定先由主线程解决。完成后填写任务执行记录并由统筹验收。
- [x] 基于真实闭包写出D1B准确实施规格，授权独立桌面产品目录、有限上游patch、自有plugins及局部依赖安装。随后持续执行D1，不在内部批次之间重复征求用户确认。

本批不测试产品逻辑，因其没有代码变更；归档路径/哈希与基线核对是本批验证。D1的流式模型、工具卡、凭据provider、持久恢复及真实退出在后续工程批次接受运行验证。

验收状态：2026-10-17已由统筹完成本批并接续D1完整验收；实际结果见 `docs/superpowers/reports/2026-10-17-lampstage-desktop-d1.md`。D1通过不等于商家发行完成。
