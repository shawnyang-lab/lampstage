# WorkBuddy 本地接续包与指令（R4）

状态：`ready_for_review`，真实宿主 prepare/生成未执行。

## 冻结项目与输入

- 项目：`project-6e5ad373465f46a9bd987c71d8f9d060`
- revision：`revision-02b33c16f36e47b8923f04b41d465315`
- 本地项目目录：`workbuddy-expert/projects/kids-clothing-source-visible-test-20261103`
- source：`inputs/reference.mp4`，SHA256 `031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f`
- guide seg-1：`inputs/guides/revision-02b33c16f36e47b8923f04b41d465315/guide_seg-1.mp4`，SHA256 `5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c`
- guide seg-2：`inputs/guides/revision-02b33c16f36e47b8923f04b41d465315/guide_seg-2.mp4`，SHA256 `e13c33d1e56763015c2029a5f4e9f8e3bf47ce173b7804dbcc6755e23d21aea4`
- seg-1 prompt 原 CRLF SHA256 `dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d`
- seg-2 prompt 原 CRLF SHA256 `09f02d22ed22b1c9f5ae373e4dafe73a94f8ed3364a7e8978c0d805d0427076f`
- 完整原 prompt、参数、停止条件和回执格式：`staging/workbuddy-instruction.txt`，SHA256 `92aa9c0377ef54358f79f4b4d9d5e0bb90c7a1e4eb7e92b184c8f06040eb9e43`。保持 CRLF 和原字节，不复制到聊天中改写。

六参考顺序按冻结参数保持：`start_state_seg-N.png`、`identity_01b_closeup.png`、`identity_01.png`、`product_01.png`、`product_02.png`、`identity_02.png`。真实运行包必须按该顺序加载并逐项核 SHA；本地文件名不是远端资产 ID。

## 本地运行包

- 候选 staging manifest：`.codex-tmp/opencode-rework-20261104/r4-staging/MANIFEST.json`
- 候选包：`.codex-tmp/opencode-rework-20261104/r4-staging/lampstage-rework-staging.zip`
- 候选包 SHA256：`92ded1f7d721db2071e59349ecbaac3ed4a7241efc5fe275b35dfec10da6ef6a`
- staging 内文件逐项 SHA 见 manifest；包含 R1/R2 所需专家校验和 evidence helper，未包含媒体、env、凭据、私密授权、账本、memory 或 release ZIP。
- 当前正式客户包 manifest：`workbuddy-expert/releases/lampstage-creative-expert-0.12.0.manifest.json`。用当前 `workbuddy-expert` 源根验证该历史包返回 `invalid_source`，所以没有把它当作当前安装包，也没有覆盖用户安装。

## 真实执行指令

1. 在 WorkBuddy 原生入口确认当前包版本、认证状态、`vrd_prepare_platform_video` 和冻结项目/资产真实归属；公开 health/capabilities 不足以证明凭据有效。
2. 运行本地 `validate_plan.py` 和现有两条 `plan_review` 检查；当前 source review 仍是 pending，不能把本地结构校验写成内容通过。
3. 仅执行一次 prepare：seg-1/seg-2 各最多 10 Token，总计最多 20；缺 quote、request_sha256、真实 guide 归属或输入权利证据即停止。`delivery_policy` 不出现，不自动重试。
4. 只有 seg-1 技术/动作/人物商品/末态和切镜真实核验通过，且与 guide2 无实质冲突，才允许 seg-2 一次；unknown 只查询原 request/task ID，不重投。
5. 回执必须包含：本地 project/revision、包版本和 SHA、真实远端 project/revision/guide ID 与 SHA、request ID、request_sha256、准确 quote、每段实际消耗、artifact/version/SHA、六层证据状态、停止原因。没有真实 ID 写 `unknown`，不猜、不补造。

音频保持 unknown/本次非必需；不重新要求用户听音或重复观看。没有真实播放/真人审阅能力时，不能用抽帧、metadata 或 ASR 冒充完整播放。
