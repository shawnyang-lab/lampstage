<!-- 状态：[待验收]；本文件只记录 Skill 与产品方向的本地一致性审查。 -->

# PRD 与 Video Production Director 一致性审查（2026-11-06）

## 审查范围

对照当前产品定义和保护规则，审查了：

- `PROJECT_CARD.md`
- `PROJECT_GUARDRAILS.md`
- `docs/PRD.md`
- `docs/product/2026-10-21-lampstage-platform-prd.md`
- `video-production-director/SKILL.md`
- `video-production-director/HANDOFF.md`
- `video-production-director/docs/PRD.md`
- `video-production-director/docs/QA-EVIDENCE-CONTRACT.md`
- `video-production-director/docs/2026-11-03-audio-visual-contract-review.md`
- `video-production-director/docs/THREAD-COORDINATION.md`
- `video-production-director/adapters/workbuddy/manifest.json`

本轮没有读取凭据、调用供应商、安装宿主、部署或修改 Skill 目录以外的文件。

## 一致性结论

当前产品与 Skill 的方向一致。两者都把电商视频生产作为产品场景，把参考视频复刻、受控改编、同片复用、brief-to-video、变体、修复和续作放在同一套可继续编辑的生产记录中。参考复刻仍是主要入口，但没有把 Skill 限制为单一复刻工具。

参考片契约覆盖了产品要求。`SKILL.md` 现已明确 `reference_clone` 要保留已观察的镜头顺序、剪辑与转场结构、动作顺序、时序和节奏。`reference_adaptation` 要逐项记录授权改动，并重新检查受影响的继承动作和剪辑。参考阅读规则继续要求记录起始状态、动作/转场、接触关系、结果状态和时间证据。

音频例外与产品方向相容。产品 PRD 把声音作为独立验收项，当前音频例外只允许特定本次输入在阶段性动作实测中保持 `audio=unknown` 并决定 `continue/stop`。它不会把未知改成通过，也不会修改最终六层 QA、`allow_unknown` 或 `accepted` 条件。完整六层仍要求 audio 和 playback 的独立证据。

宿主前置条件一致。产品流程要求先配置服务、确认制作方案和约束，再制作与检查。Skill 要求在提交前核对输入顺序、时长、分辨率、运动/参考语义、音频、输出下载、恢复幂等、成本和认证状态。当前交接继续把正确宿主消费新版本、guide 接线、只读 capability、prepare、quote 和 `request_sha256` 放在离线 readiness 之后。

## 本轮最小修正

- 在 `video-production-director/SKILL.md` 增补参考复刻的镜头顺序、剪辑/转场、动作顺序、时序和节奏约束，以及受控改编的依赖复核要求。
- 将 `video-production-director/adapters/workbuddy/manifest.json` 的 `SKILL.md` 哈希更新为当前实际值 `f8412070f037e7c6e3916acd69648164b9ddd9957e13c59343075687549781de`。

## 实际验证

在 `video-production-director/` 下执行：

```text
python -B -m unittest discover -s tests -q
Ran 81 tests in 2.449s
OK

python -B -m compileall -q scripts tests adapters
compileall_exit=0

python -B -m scripts.cli workbuddy-check templates/project --skill-root . --manifest adapters/workbuddy/manifest.json --require-manifest --mode offline
status=ready
execution_mode=offline
connector_status=offline_ready
credential_status=unconfigured
checks=project_present/pass, skill_present/pass, manifest_valid/pass, connector_offline/pass
secret_checked=false
```

manifest 与 `SKILL.md` 的实际 SHA256 比对结果为 `manifest_hash_match=true`。Skill 范围 `git diff --check` 没有内容错误，Git 输出的 CRLF 转 LF 提示仅涉及现有 manifest 的行尾归一化。

## 唯一待统筹裁决事项

仍需由用户把冻结的交接指令交给正确的 WorkBuddy 宿主，完成一次无生成的 prepare 和只读 capability 检查，并回传实际 source 版本、guide 归属、`source_audio_scope` 的 `audio unknown/continue` 记录、六层未晋升状态和 `generation_authorized`。在该回执前，Skill 侧没有新的产品方向冲突可裁决。

用于复刻目的触碰 Hypit 受限源码：否。
