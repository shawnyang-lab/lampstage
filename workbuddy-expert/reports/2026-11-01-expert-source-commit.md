# WorkBuddy 专家源码基线提交记录

- 日期：2026-11-01（Asia/Shanghai）
- 范围：仅 `workbuddy-expert/` 的专家源码、合同、构建器、离线测试和小型客户标识资源
- 分支：`codex/20261101-expert-source-baseline`
- 隔离 worktree：`C:\Users\boss0\codex-worktrees\lamp-saas-mvp-expert-source-baseline`
- 提交：`24a5e191822280ae585831c6cbc3da383c09f5ec`
- 提交文件数：66
- 用于复刻目的触碰受限 Hypit 源码：否

## 纳入内容

提交包含 0.12.2-vrd-dev.1 客户视频专家的插件声明、连接器合同、agent/skill 文档、`scripts/vrd-customer/` 桥接与记录逻辑、`build_vrd_customer.py`、三个辅助脚本、导演合同及客户工作流参考、两个客户标识资源，以及离线 `test_*.py` 和宿主导入核对脚本。`director-contract.md` 保留了当前工作副本的文字修正，将“不携带 Hypit Runtime”改为“不携带受限上游运行时”。

该文字修正只是下一候选源码改动：没有重新打包，没有更新旧 ZIP 或 provenance，没有部署，也没有改变已冻结私审制品。

## 明确排除

以下内容未进入提交，原件保留在原工作区，未删除、未移动、未覆盖：

- `.workbuddy/` 本机记忆；
- `projects/` 童装项目、输入、参考图、候选视频、请求、审批、预算和审计记录；
- `validation/` 中的大媒体、童装项目记录、pilot blocker JSON、私审 readiness JSON 和其他生成性证据；
- `integration/` 私审 ZIP、构建目录、来源账本和生成包；
- `scripts/lampstage-key-dialog.cmd` 与 `.ps1` 一次性凭据弹窗工具；
- 任何预算授权文件、真实凭据、Cookie、授权值或外部 Provider 回执。

本次没有读取、打印、复制密钥值；没有调用真实 Provider、创建任务、扣款或部署；没有修改网站、数据库、worker、生产配置或旧制品。

## 离线验证

- `python -m compileall -q`：通过，覆盖构建器、客户桥接、辅助脚本、测试和宿主核对脚本。
- 相关离线 pytest：`67 passed, 1 skipped, 282 subtests passed in 4.26s`。
- `test_customer_prepare_create_policy.py` 未能收集：它依赖工作区外历史 fixture `test_review_contract`（位于 deliverables specimen 路径），本提交未复制该 fixture。
- `verify_vrd_host_import.py`：14/15 通过；唯一失败为被排除的私审构建 `FILES.sha256.json` 不在隔离源码 worktree 中。插件、版本、头像、合同参考和连接器声明均核对通过。

这些结果只证明源码和离线检查状态，不代表 WorkBuddy 真实宿主、Provider live capability、真实生成、商业验收或生产部署已经完成。

## 后续建议

如要形成新的私审包，应以提交 `24a5e191...` 为输入，先把 `director-contract.md` 的中性措辞固定下来，再重新生成 manifest/source-provenance、构建 ZIP 和字节门禁；不要手工修改旧 ZIP 或旧 provenance。
