# Video Production Director 0.2.6-dev · WorkBuddy 接入契约

## 研发基准

[固定目标与当前研究问题](director-contract.json)写在 `research`。目标面向陌生商品，给定参考带货视频、商品事实和改编要求，专家能自主解释开场、卖点、证明动作与收尾的作用，选择合适的生成或剪辑方法，交付可复核、可修改的完整视频。Hypit 是长期能力对标对象。技术路线独立选择，只依据允许使用的可观察结果与公开资料，正式制作不依赖受限运行时。变更定位或基准需要项目负责人明确决定。单个样片、测试次数、换人或切换会话都不会改变定位。

### 每次研究怎样开始和结束

- 开工或恢复时先读本版目标。用一句话交代要缩小哪个能力差距，先固定对照任务和验收依据。安排一件未参加调参的商品作为盲测，不能看过结果后再追认盲测。没有获准的盲测素材时记录缺口，继续在已授权范围内工作。
- 按同一参考片、同一商品资料和用户要求比较原版、本版及可得的基准输出。比较开头吸引力、卖点证明、商品真实性、操作连续性、音画与节奏、完整交付、人工干预次数、用时和实耗。可更换方法，记录理由和代价。无法取得基准结果时写明缺口。
- 只比较公开指南标为 `public_workflow`。双方官方实际输出按同题核对后才能记 `matched_outputs`，并给出原始依据。没有做本轮对照记 `not_run`。同一个生成服务的两套提示词不能代替官方服务对照。打包和测试均不自动确认达到或超过基准。
- 只解决当前商品时标为 `case`，保留回归样例。连续两次遇到同一类失败，应先提出可迁移假设，或把处理留在该品类分支。只有新变量和明确止损条件才值得再测。不要把部位、色值或单个镜号变成所有商品默认规则。
- 技术或方法改动标为 `method`，单独说明还缺哪些成片证据。申请 `transfer_review` 需有不同品类、独立输入和候选整片、未参与调整的盲测以及逐镜意见。技术初筛后仍要核对盲测资格、同条件改进、代价和退步。结论限定在实测范围内。发现其他品类退步时，收回通用结论，隔离例外或恢复原策略。
- 收尾将效果、未验证项、下一次最有区分度的测试和本阶段 GitHub 版本一并交代。只发布授权范围内的源码和脱敏结果。普通客户任务不触发额外对照、上传或付费。

## 对照范围

公开基准取自 Hypit 的[参考片复刻](https://hypit.ai/product/video-cloning/)、[电商工作流](https://hypit.ai/solutions/product-videos/)和[批量变体](https://hypit.ai/product/batch-video-generation/)。按任务比较以下环节。公开介绍描述目标能力，具体结果以实际输出为准。

| 环节 | 这版实际核过什么 | 还有什么要证明 |
| --- | --- | --- |
| 拆片 | 同片候选切点及疑似连续动作，保留前后帧复核 | 两边同时命中仍可能是快速运动。需继续查漏切、声音、字幕及叙事变化 |
| 改编和选材 | 逐镜绑定商品资料和原动作条件，缺部件或事实不明时停止提取该镜导引 | 结构依赖和改拍方案由看过素材的审阅者判断。还需跨品类未调参的完整验证 |
| 生成 | 过去的动作实验有单镜结果 | 同一服务的提示词对照不能代表两边独立生产。仍需分开核验人物、商品、动作、场景和生成成本 |
| 编排 | 本机 Hypit CLI 0.2.17 和本专家分别将相同视频片段及录音编排为两版 MP4 | 逐句排时依赖分好的录音，尚未覆盖自动逐词定位、动态字幕、混音和多层图形 |
| 修订与复用 | 替换一段，复用其余三段，复查新旧时间及实际文件 | 缺陌生品类、多语言、批量换款的质量和总成本对照 |

`public_workflow` 记录整条生产链的对照深度。同题两路分别导出，仍由同一创作者选材和编排。两路使用的图像素材与生成条件不同，只比较可观察的剪辑和改编差异。正式专家不依赖对照工具，未读取受限实现，未将内部素材、脚本工程或运行时打入源码预览。

## 制作契约

本参考把 `video-production-director` 0.2.6-dev 的已完成离线契约接入 Creative Expert。它只描述项目记录、局部编辑计划、Provider adapter、Pilot preflight 和 WorkBuddy readiness 的边界；不携带受限上游运行时、私有接口、Provider 凭据或真实任务资料。

机器可读摘要见同目录的 `director-contract.json`。使用顺序为：

1. 先建立项目、Brief、参考材料、时间线和素材权利记录；
2. 对可复用素材建立不可变组件版本，记录输入/输出引用和内容哈希；
3. 对局部修复建立父子版本计划，锁定商品保护和回滚引用；
4. 读取当前 Provider capability 快照，不能把 `external-unverified` 写成可用；
5. 只挑一个最高风险镜头做 Pilot preflight，冻结 request hash、预算和停止条件；
6. 先完成 offline 或 dry-run 证据，再由用户单独授权 live。

## 记录要求

每个可交付项目至少保留 `project`、`brief`、`reference`、`timeline`、`components`、`provider_snapshot`、`pilot_preflight`、`qa` 和 `provenance`。每个组件版本要有 `componentId`、`version`、`kind`、`semanticRole`、`owner`、`rights`、`inputHashes`、`providerSuitability`、`knownLimitations` 和 `provenance`。父子版本、请求和候选结果通过 SHA-256 引用，不用文件名或自然语言代替。

## Provider 边界

适配器合同要求 `getCapability`、`prepare`、`submit`、`getStatus`、`recover`、`download`、`cancel`、`normalizeResult`。本包只接入注入式、无副作用的 Lampstage adapter 语义；当前 capability 状态仍是 `external-unverified`，没有 live transport。未知状态、未知费用、未知产物和传输错误必须保留为 unknown 并分类记录，不得自动重投。

## 质量和停止条件

Pilot 不能绕过输入权利、预算、不可变父版本、回滚引用或停止条件。离线/dry-run 输出必须写明 `network=false`、`paid_service=false`、`acceptance=unverified`。出现 capability mismatch、缺素材、哈希不一致、预算超限、未知回执、商品保护无法锁定或宿主 readiness 缺项时停止新增生成，保留原请求身份和证据。

真实复刻需要另行完成 WorkBuddy 原生导入、连接器发现、宿主凭据状态、Provider live capability、单镜头 Pilot、下载解码、逐段/完整审核和用户接受；本参考不把这些步骤提前标记为完成。
