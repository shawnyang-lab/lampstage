[待验收]
# 自有视频skill：安装前需求检查

日期：2026-10-25。用户要求先判断自有skill是否符合复刻、人物/场景/产品调整及无Hypit商用依赖要求，再处理WorkBuddy安装堵塞。本轮是安装前只读检查，不是真实效果验收。

## 结论

**当前候选有实际工具和流程，不是空壳；但还不能判定满足全部要求，不能把剩余问题归结为“只差装进WorkBuddy”。**

安装前应先核清功能覆盖、工具衔接、来源及实际后台依赖；实际视频效果仍须之后在WorkBuddy测试。检查顺序不意味着仅靠阅读skill就能证明生成质量。

## 本次实际核对

直接阅读我方私有候选的video-generation/SKILL.md、专家入口、expert-operations/expert-handoff/production-plan/lampstage-single-call文档；检查其inspect_media、variant_impact、lampstage_mcp、lampstage_calls等自有脚本。核对Lampstage自有route/processor代码与已有验收报告。不读取Hypit上游或vendor实现，不执行候选代码，不加载凭据或.mcp.json，不修改冻结包。

独立脚本审查实际spawn参数：skill_contract_review / gpt-6-sol / medium / fork_turns=none；只读，不运行/修改文件。主代理核查关键入口和发现，以下不以子代理自报替代证据。

## 逐项结果

| 要求 | 本轮看到的实际内容 | 结论与下一步 |
| --- | --- | --- |
| 看懂新参考片、保留必要动作 | inspect_media可抽帧；文档要求观察完整源片；validate_plan只检查所填写的观察记录、动作列表和时间覆盖；12个工具主要负责请求与状态，语义理解依赖宿主模型和本地工具 | 有观察工具和规则，尚无新片独立分析成功证据。先补明确的“观察→动作清单→计划”检查样例，再用WorkBuddy实际读取原片验证；不能把缺内置视觉模型直接当代码故障 |
| 人物/场景/产品参考真正进入生成 | MCP参数允许三种角色；prepare按计划核对参考图角色、文件哈希、顺序，构成reference_assets/prompt/body并预览后提交 | 静态调用链成立，不能笼统说“没传图”。模型是否遵守、是否保留未要求改变的内容，仍需独立真实样例 |
| 能按反馈做修改 | variant_impact接收人工/专家给出的changed_segments/locked_segments，分析后代依赖；kind只支持local_edit/product_swap；它明确不读媒体、不创建变体 | 有修改影响检查，但不是自动完成修改。人物/场景可按local_edit规划，不能因此说不支持，也不能说已有专门的身份/场景一致性保证。需写清变化如何进入新计划、素材、提示词及复用检查，并跑完整修改案例 |
| 能发现不合格结果并阻止交付 | QA分技术/视觉/动作/音频/播放；assemble默认不接受被拒收片段；真实漏动作候选曾被挡住 | 防止坏片交付的机制已有证据；仍缺能稳定产出好片的证据，不能只修安装 |
| 正式链路完全不使用Hypit | 所查候选API适配器调用Lampstage，未见直接调用Hypit；但平台route未指定默认后端时返回hypit-single-call-v1，旧处理器调用我方hypit-runner封装 | 当前代码仍保留旧路；不能仅据skill没有Hypit命令就宣布独立运行。现场实际后端未知。商用前需确认新任务直连、旧路边界及不回退Hypit |
| skill和代码可以作为自有产品发行 | 既有来源报告仍有commercial_clearance pending，历史基线与研究影响未闭合 | 不因文件哈希匹配或已打包就判可商用。需要逐项补来源证据或处理不合要求部分，不作已经侵权的判断 |
| 客户使用费用明确 | 平台积分和供应商账单分开；当前RH实际费用仍unknown | 防超额机制不等于知道实际成本；需平台回执与客户端共同处理，不能用零积分判免费 |
| 专家能在用户环境完成全过程 | 文档中的观察、QA、合成及变体多数需运行包内CLI脚本；新12工具并未覆盖全部制作动作 | 不强制把全部脚本改成MCP工具；必须验证WorkBuddy能实际执行这些本地步骤、读取帧图、播放/审听，并明确无法做到时如何报告 |

## 关键代码证据

候选根：C:/Users/boss0/Desktop/05-项目文件夹/hypit/_team/integration-candidate/lampstage-creative-expert-0.11.5-vrd-dev。

- [工具及参考角色](C:/Users/boss0/Desktop/05-项目文件夹/hypit/_team/integration-candidate/lampstage-creative-expert-0.11.5-vrd-dev/scripts/lampstage_mcp.py:18)：角色参数及32行起的12工具。
- [预览与请求装配](C:/Users/boss0/Desktop/05-项目文件夹/hypit/_team/integration-candidate/lampstage-creative-expert-0.11.5-vrd-dev/scripts/lampstage_calls.py:249)：准备、素材核对及319行请求body；提交复用冻结请求。
- [观察记录检查](C:/Users/boss0/Desktop/05-项目文件夹/hypit/_team/integration-candidate/lampstage-creative-expert-0.11.5-vrd-dev/scripts/validate_plan.py:222)：检查声明完整及证据，不判断画面事实。
- [修改影响分析](C:/Users/boss0/Desktop/05-项目文件夹/hypit/_team/integration-candidate/lampstage-creative-expert-0.11.5-vrd-dev/scripts/variant_impact.py:29)：只读结构估计；107行变化类型、155行依赖传播。
- [平台默认后端](../apps/web/lib/video/direct/route.ts:5)：未配置时保留旧路径。
- [平台新旧路分派](../apps/web/lib/video/processor.ts:79)及[旧单次处理器](../apps/web/lib/video-calls/processor.ts:7)：解释为什么平台侧仍需要检查与开发。

真实效果、原生安装和来源状态引用[最新能力盘点](2026-10-25-commercial-replication-status.md)及其原件，本轮没有重新生成或播放视频。

## 修订后的工作顺序

1. **Codex先审查自有skill**：把每项要求对应到已有规则/工具，区分代码缺口、流程缺口、来源问题与待真实测试，不凭测试数量判完成。本轮已完成这一轮初查。
2. **补确定缺口和试用清单**：重点是新片观察到计划、人物/场景/产品变化到实际请求、保留项与局部复用、模型/本地工具能力边界，以及无Hypit的完整调用路径。代码修改仍按具体SPEC，不由本轮只读检查自动展开。
3. **WorkBuddy安装与不生成的检查**：确认正确版本、工具、文件读取、抽帧及本地操作真正可用；原生权限问题仍需受支持方式解决。
4. **WorkBuddy真实功能测试**：在明确素材、次数和费用范围内验证复刻、单项/组合修改、反馈返修、完整播放下载；不调用历史预算自行开始。
5. **统筹复核是否可商用**：依据实际作品、使用过程、费用与来源/依赖证据给结论。

## 为什么平台工作存在，但不必马上单开聊天

实际过程：WorkBuddy专家决定怎么做并发出请求 → Lampstage后台调用模型服务并保存结果 → 专家收回素材、审片和剪辑。

平台侧负责模型连接、任务状态、恢复、结果下载、权限/费用，以及替换Hypit执行路径；不另做一套与skill竞争的分镜、修改或审片逻辑。Codex负责改这些程序，WorkBuddy负责使用与测试。是否单开平台开发聊天取决于待修工作量和文件边界，之前“5个对话”仅为组织建议，本轮未新建或派单。
