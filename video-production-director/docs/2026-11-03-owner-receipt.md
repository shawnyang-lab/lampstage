# Skill 所有者接单与 manifest 复核

状态：待验收。日期：2026-11-03（Asia/Shanghai）。

## 接单与边界

- 角色：视频生产 Skill｜主研发；thread `01a18f42-adff-7a71-b42e-d8a29a47ef60`。
- 唯一实施所有者：本对话；范围仅 `video-production-director/`。
- 当前基线：`C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next`，分支 `codex/next-phase-20261103`，HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`，与派单一致。
- 迁移全面暂停已由用户当前电脑无付费工作授权替代；新设备恢复验收独立待办。
- 已读当前 AGENTS、全局角色表、STATUS、根 HANDOFF、下一阶段基线卡、本目录 HANDOFF、manifest/readiness 合同及现有专家 readiness 报告。
- 本轮仅审查现有实现并新增此报告、追加目录 HANDOFF 导航。未修改全局治理、网站、专家包、外部已安装 Skill 或原现场；不提交、不部署、不新生成、不重投旧任务、不调用供应商。

## 复核结论：保留修正

当前目录原有唯一 tracked 变化是 `adapters/workbuddy/manifest.json`，diff 只更换 `files[0].sha256`，版本、运行时、凭据策略和模式声明均未改动。

| 项目 | 实际值 |
|---|---|
| 旧记录入口 SHA | `8e34d6fc4e4db591932dc2fe23f3a55c003a3af6085bb49c4503cb03df120bd6` |
| 当前入口 SHA / 修正值 | `2ac071b2166852b90ced857bdeee2c8256aabc69b8aab3506226c7904256e91f` |
| 当前 manifest 文件 SHA | `2ccaba63c4981810c4278d3b4f16c2131623cdc98fb27492b31b238f9dcc868b` |
| 与统筹冻结 manifest SHA 比较 | 一致 |

冻结证据：共享基线 `.codex-tmp/coordination-20261103/candidate-before-owner-review.json`，其中 base_head 与上述 HEAD 一致。

旧源候选 `f6dc6d8eb5f6b1276f1915d970357f5839827712` 的 Git blob 中，`SKILL.md` 实际 SHA 已是 `2ac071b2…`；与当前入口字节相同。旧候选中的 manifest 却仍记录 `8e34d6fc…`。旧源到迁移基线的入口、校验器及相关测试无 Git 内容差异。因此这是已存在的入口完整性元数据失配，不应推断迁移改变了 Skill 行为；也不能单凭该比较认定当时工作副本的换行状态。

正式校验器 `scripts/integration/workbuddy.py` 使用二进制读取计算文件 SHA，校验版本、相对路径、运行时声明和 host-native 凭据策略。使用旧 manifest 校验当前目录得到 `valid=False`；使用修正 manifest 得到 `valid=True`。建议保留现有单字段修正，不回退、不修改校验规则放行旧哈希。

## 本轮实际验证

执行目录为当前基线的 `video-production-director/`；所有下列命令退出码 0。

```text
python -B -m unittest discover -s tests -q
Ran 46 tests in 0.483s
OK

python -B -m scripts.cli workbuddy-check templates/project --skill-root . --manifest adapters/workbuddy/manifest.json --require-manifest --mode offline
status=ready
connector_status=offline_ready
credential_status=unconfigured
manifest_valid=pass
secret_checked=false
```

此外，使用 `python -B -c` 对 scripts/tests/adapters 下 42 个 Python 文件逐一调用内置 `compile(..., 'exec')`，全部通过；使用内存编译避免产生 `__pycache__`，本轮未再次执行会写 `.pyc` 的 compileall。统筹报告中的 compileall 通过为已有证据。

实际调用 `preflight_pilot` 和 `build_dry_run_record`，输入为内存中的合成引用，无真实媒体或网络：

```text
ready=true; dry_run_ready=true; execution_ready=false
provider=lampstage.video; warning=provider_unverified
network=false; paid_service=false; acceptance=unverified
request_hash=49d6498f10f3393b81f4f91c0526abb267734cab0c054a241ab79698def6c6d0
```

该样例只检查数据合同，合成 ref 不证明真实输入已读取、哈希已冻结、报价有效或媒体质量通过；未生成生产任务或项目实例。46 项测试使用各自临时夹具，不依赖旧六秒视频。

## 其他证据的层次

- `workbuddy-expert/reports/2026-11-03-skill-readiness.md` 记录专家 109 项通过、1 项跳过，相关目标专项 6/6。本轮读取报告，未重跑专家测试或修改其夹具。
- 用户转交的 WorkBuddy 宿主加载、工具发现、素材解析和零生成 dry-run 报告已由统筹接收；本轮未进入宿主，未直接复核原始日志，不能归为本轮实测。
- 部分专家夹具是按来源/SHA 恢复的被忽略本地资产，干净克隆的专家验证可重复性仍需专家所有者处理；它不影响本轮 Skill 46 项测试。
- 当前平台 5–15 秒、输出 ±1 秒与有效竖屏的状态以根 STATUS/发布收据为准，不用历史 5 秒能力条目推导当前生产限制。三旧结果恢复不属于本 Skill 的新 Pilot。
- 真实 Provider transport、submit/status/recover/download 闭环、本次真实 Pilot、媒体分层 QA、内容与商业验收仍待；offline readiness 不验证认证，也不能证明可实际生成。

## 下一项可独立无付费任务与依赖

建议实施“干净检出包完整性回归”，由 Skill 主研发在独立分支/worktree 中完成；本轮只提出任务，不修改代码。

1. 在既有 manifest 校验器上增加对仓库实际 SKILL/manifest 配对的回归，防止只测试临时合成 manifest 而漏掉实际入口失配。
2. 明确发行/检出时的字节和换行策略，对入口修改、陈旧 SHA、版本不匹配保持拒绝；不得通过忽略哈希或统一放行来消除失败。
3. 核查 Python 打包元数据与实际内容：当前 pyproject 为 `0.2.0.dev0`、Python >=3.10，而 Skill/manifest 为 `0.2.6-dev`、Python >=3.11；显式 packages 清单还需验证 integration/adapters 是否随包交付。先确定支持的交付载体，再作最小一致性修正，不将仓库运行成功等同可安装包成功。
4. 验收：干净离线检出严格 readiness 通过；入口被改动时明确 blocked；原 46 项无回归；无凭据、网络、项目生成或外部依赖安装。

此任务不依赖真实 WorkBuddy、Provider 或两条旧视频。依赖是干净隔离工作区、Python，以及交付载体/版本契约；后续实现与具体测试范围需按工单接续。宿主实际项目的报价、固定请求、输入 SHA、父版本/恢复引用和停止条件由专家在 staging 准备；本 Skill 只提供合同，不代写专家记录，不沿用旧预算授权新任务。

## 工作区与交付状态

报告写入共享基线的本目录，文件此前不存在，未覆盖原改动；manifest 保持统筹冻结字节不变。应用原生隔离 worktree 创建操作 `c4d770e8-22e3-4ff4-8801-f9be64c819ea` 尚未返回完成，未在其目录实施或提交。后续代码任务先确认隔离操作完成及分支，再写入；不要把未完成的创建操作当已可用工作区。

本轮接回后续 Skill 实施责任，交付统筹待验收；未触碰 Hypit 受限源码、Runtime、CLI、私有接口或任何秘密值。

## 主动回报规则确认（2026-11-03）

已通过 `read_thread` 直接读取统筹对话 `01a18812-e080-7762-af86-076dbd40a3ff` 的用户 turn `01a19fbc-fde9-7251-8131-5a598620669d`，核实人类用户原话：“有些任务 我会直接发给执行对话框 她们也要能自觉向你反馈任务情况”。同时已读全局角色表“用户直派任务与主动回报”。此授权替代此前无需跨对话回信的说明，不新增业务、发布或付费权限。

今后本项目接单、关键阻塞/范围或接口变化、阶段/最终交付时，先保存本目录报告，再向上述统筹发送无秘密的事件回报；无变化不重复发送，注明仅供登记、无需回信。用户已授权的范围内继续实施，不因回报增加重复审批。

当前任务保持：manifest 所有者复核已交付待验收，保留修正；46/46 测试、42 文件内存编译、offline readiness 与合成 preflight 通过。未提交、未部署、未生成、无付费；真实 Provider/live Pilot/商业验收仍待。下一项包完整性回归只是建议，未启动。

消息状态：已回报。`send_message_to_thread` 已成功向 `01a18812-e080-7762-af86-076dbd40a3ff` 发送一次 `[执行回报][规则确认] Skill 主研发主动回报链路`，返回同一 threadId、无错误；正文注明“仅供登记，无需回信”。不再为确认该规则重复发送。
