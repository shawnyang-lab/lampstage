# [待验收] 接替专家：视觉证据、项目限定音频未知路径与计划审核

2026-11-03，Asia/Shanghai。执行所有者：专家接替聊天 `01a1a1c5-2de9-7df1-b98a-e522a262132c`；验收者：统筹 `01a18812-e080-7762-af86-076dbd40a3ff`。

## 结果与准确停止点

本地输入阶段已完成。正式 validator 原生退出 **0**，`ok=true/errors=[]`，seg-1/seg-2 均 ready_for_review；最终 plan_context 的两条实际计划审核已写入并用 latest_plan_review 核为当前有效。音频保持 `unknown`，本次输入要求为 `audio_not_required`。

**未执行 prepare。** 本Codex宿主实际工具元数据没有 `vrd_prepare_platform_video` 或等价客户单次请求工具，只有旧 create/prepare/render 链与上传连接器；没有调用它们替代。两份既有参数的 `motion_asset_id` 仍 null，当前远端guide复用ID/归属也尚未核验。WorkBuddy 18:01回执曾有客户14工具，不把本宿主缺失推断成WorkBuddy故障。

本轮 upload=0、prepare=0、quote=0、submit=0、生成=0、预留操作=0；无 quote 或 request_sha256，不造本地替代摘要。不读取真实budget授权正文/账本、凭据/env/私密memory；不把既有账面remaining20当本轮独立核账结果。无新付费生成调用，供应商实际费用仍未知。未安装宿主包、部署、commit/push；Hypit受限源码触碰：否。

## 实际改动

- `lampstage-creative-expert/scripts/vrd-customer/source_bindings.py`：完整视觉播放原检查完成后，显式作用域字段转入严格局部验证；无新字段的其他项目仍沿用原 heard/no_audio_track 要求。
- `lampstage-creative-expert/scripts/vrd-customer/source_audio_scope.py`：只接受本次 project/revision、三媒体固定SHA、固定真实反馈文件字节SHA、项目内证据、真人reviewer及完整观看范围；实核本地身份、源片和两guide字节。证据改写后重算计划SHA也不能改变固定授权。绑定进入现有读取会话，晚发生的媒体修改使会话失效。这是一次项目限定支持，未宣称通用能力或防止恶意修改客户端源码本身。
- `validation/test_source_audio_scope.py`：16项独立合成行为回归，未改旧测试。该目录被现有.gitignore第77行忽略，本次不改根ignore；测试源码已列入本目录变更manifest和可恢复review归档，不能因git status未显示就漏交。
- 独立项目 `projects/kids-clothing-source-visible-test-20261103/`：新真实人类视觉/音频目标证据、仅更新 production-plan.source_review、新计划内容审核证据、两条 records/plan_reviews.jsonl。准确7文件/bytes/SHA见 `changed-file-manifest.json`。

当前工作区 `lamp-saas-mvp-next`，分支 `codex/next-phase-20261103`，原HEAD `6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c`。保留所有既有脏改动；允许修改文件已先备份，见source_bindings.before.py / production-plan.before.json及status-before.txt。只写workbuddy-expert，不修改根治理、网站、Skill或生产。

## 真实人类来源与时间

通过 read_thread 实读统筹消息：视觉 `01a1a0ed-0e13-78d2-a8c9-d82310202548` 回答“三段画面都已完整看完”，其问题明确指源片、6秒guide、5秒guide的正常速度从头到尾；音频 `01a1a0e9-756c-7683-a039-c11cb1e19210` 明确声音无法确认、重点是动作完整复刻。共同用户turn为 `01a1a0e9-731b-7c10-a66c-b4e9a82af6e4`。

项目内非空证据 `evidence/human-visual-audio-scope-20261103.json` SHA256 `9c02d1d0fc1195f5f95d2bfb5a226dece9b7b671da6191e64644809206f6fdf8`。绑定source/guide1/guide2分别为 `031af9a6…566f` / `5f79563a…200c` / `e13c33d1…aea4`，完整范围分别0–10.750884、0–6、0–5秒。完整SHA在证据和manifest中。

read_thread未提供两条反馈的逐消息时间，因此 human_message_at=null；recorded_at=2026-11-03T22:26:51+08:00是本次代录时间。source_review.reviewed_at复用代录时间并显式注明basis，不冒充用户实际播放或消息时间。没有将输入观看确认写成逐动作合格、声音通过、权利确认或新输出接受。

## 实际命令与退出码

以下工作目录均为当前仓库根；Python为 `C:/Python314/python.exe -X utf8 -B`。

| 命令 | 退出码与实际结果 |
|---|---|
| `-m unittest discover -s workbuddy-expert/validation -p test_source_audio_scope.py -v` | 0；Ran 16 tests，OK |
| `workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer/validate_plan.py --project workbuddy-expert/projects/kids-clothing-source-visible-test-20261103 --plan workbuddy-expert/projects/kids-clothing-source-visible-test-20261103/edit/production-plan.json` | 0；ok=true、errors=[]、两段ready_for_review、generation_authorized=false |
| `-m unittest discover -s workbuddy-expert/validation -p 'test_*.py'` | 0；Ran 131 tests in 64.524s，OK (skipped=1)，130通过/1跳过；简洁输出未列具体跳过项 |
| `workbuddy-expert/reports/source-visible-realtest-20261103/takeover-20261103/complete-local-review.py` | 0；14冻结payload核SHA通过、原宿主指令SHA未变、当前plan_reviews=2、音频unknown；只记录本地结果 |
| `git diff --check -- workbuddy-expert` | 0；无输出 |

原测试未修改。131是本次validation目录完整discover数量，其中16为新增；历史109项口径不作为此次计数基线。精确validator输出、命令和回归摘要分别见validator-result.json、regression-result.json。只读探索中曾使用不存在的customer_calls.py路径及Windows不展开的rg文件通配路径，命令退出1；随后按实际目录/rg -g查询纠正，与正式validator/测试结果分开。

## 计划内容审核及保护边界

实际全文审阅最终计划和两prompt，核E01–E10、seg1六切点/seg2 C07、guide局部时轴、E06拆分、前段胸前近景末态、两组袖口、下襟展示后才全身收尾及不补造穿袖/穿腿/逐扣过程。核每段6个参考角色/ID/文件严格原序、prompt原字节CRLF相等、6/5秒、单段cap10且无delivery_policy。冻结manifest及14payload、原workbuddy-instruction.txt均未改。引用已有逐图静态审核，不假称本轮重新看图或代理完整播放视频。

两条事件为 `plan-review-20261103-seg-1-audio-scope-v1` 和 `plan-review-20261103-seg-2-audio-scope-v1`，reviewer是实际代理，非冒名human；每条绑定最终plan_context及项目内计划审核文件。准确摘要在final-local-bindings.json。

没有新视频，不能填写动作实测continue。按最新用户补充：前段生成后使用**独立action-test阶段记录**，绑定其真实artifact/version/SHA、完整视觉播放、技术、人物商品、E01–E06-S1/切镜/近景末态观察及guide2边界对照；这些真实满足时记录continue，否则stop。audio仍unknown/本次非必需，不能因最终六层的audio未审而再次阻断动作实测。该阶段不写accepted，不代替全局六层QA或交付晋升。本轮没有候选，阶段尚未执行，不伪造continue/stop的审核事件。

start_from_segment=null且未绑定运行尾帧；不能保证两段连续。第二段只在前段技术/源可见动作/近景末态合格且与原guide2/原start_state无实质冲突时按既有授权执行一次，记录运行尾帧未绑定。发现实质冲突或需要变更输入/额外上传即停报。没有重试、扩预算或新增授权需求。

## 可恢复接续

新补充说明为 `../workbuddy-resume-scoped-audio-20261103.txt`，不覆盖原宿主指令。先在真正客户工具宿主核本次两个运行文件版本/哈希和最终项目证据，重跑正式validator并核当前plan_reviews；不得直接用尚未支持该路径的旧安装包去执行。客户工具缺失或版本不符即保存具体阻断。guide复用核实/必要单次上传仍依原工单范围，不重传已成功或unknown上传，不继承其他项目guide ID。

只有正确客户工具和真实guide接线等前置齐全，才做一次seg-1 prepare取得准确quote/request_sha256，并核工具实际冻结输入。报价单段>10或累计>20、prompt截断、guide或参考顺序不符、有delivery_policy、未知提交痕迹均停。**本轮交付停在prepare前，不触发submit。**

临时辅助实际spawn为gpt-6-astra/high/fork_turns=none，随后限定只读；其一直pending_init，已中断，未产生报告或验证。本报告的实现、观察和验收由本接替专家直接完成。
