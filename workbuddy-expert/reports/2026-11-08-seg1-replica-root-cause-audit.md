# seg-1 复刻失败根因审计

日期：2026-11-08（Asia/Shanghai）
范围：本地只读对照，不调用 customer/provider，不生成、不重试、不上传、不扣费，不碰 seg-2。
结论：主因是 `EXPERT_PLAN_OR_PROMPT_OMISSION`，并伴随动作执行保真度不足。人物结果还受到本次旧身份绑定契约影响。

## 实际读取文件与 SHA-256

| 文件 | SHA-256 |
|---|---|
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\inputs\reference.mp4` | `031af9a662abaa50d3e3c5fd27f9ed3f248dc164f0abd0f9441c64b02b20566f` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\inputs\guides\revision-02b33c16f36e47b8923f04b41d465315\guide_seg-1.mp4` | `5f79563a4761bcd7b20e5a53a3c5eac826f563ae120ea6e1347dc51efcf3200c` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\prompts\seg-1.txt` | `dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\prompts\seg-1-v2.txt` | `272b46630b7e514845568a42e75239d8577d2d6a0f9106f681b264d5edb681b6` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\edit\production-plan.json` | `8e0a5995c1e20bf5314861e67c9e41e2537321a86fc6135e4c89eb47c5791629` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\edit\segment-plan.json` | `140c53d37944e8020b707151d75fb0851c155e6353e20ee90d8289b91a2adb3f` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\edit\action-matrix.json` | `ee98fc690c0212bfe4c01eba93fe48d18681babd8b8b8552624644cfd6c4c600` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\records\plan_reviews.jsonl` | `403dd018f5c2cb45f6d4dc415476f2c218d52298d23e2ff8b9d4ad4cf9713be2` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\requests\lampstage\kids-source-visible-20261103-seg-1-v1.json` | `0e4d7ba116991625dfa68cbafed2e40bb2020f03b9c9d15610b5f650852b5e25` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\workbuddy-expert\projects\kids-clothing-source-visible-test-20261103\candidates\seg-1\kids-source-visible-20261103-seg-1-v1_b47de5229ed9.mp4` | `b47de5229ed94e8f41536f7263d2f0ec7aaf631d03b5a35837825cd021f563a4` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\restored-video-human-review-20261103\guide-contact-sheet.jpg` | `4defb602f65585e65c92bc45747cd3a7066f5d812182dae0b0ebed0cdd734a79` |
| `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp-next\.codex-tmp\seg1-output-contact-sheet.jpg` | `e325ebabe507b8254862e24b9e0b7009a704481b448f29383dd597be0202036` |

## 参考动作清单

源片 10.750884 秒，guide_seg-1 为 6.000 秒。guide contact sheet 与本地动作表共同显示本段可见事件如下：

1. E01 在 0.000–1.467 秒，成人从右侧提起白红连体衣，移到婴儿躯干上方，并保留快速构图转移。
2. E02 在 1.467–1.967 秒，衣物短暂盖身后切到开襟扶臂构图。
3. E03 在 1.967–3.333 秒，第一侧扶臂/理袖，切第一组红袖口与小手近景。
4. E04 在 3.333–4.733 秒，另一侧扶臂/理袖，切第二组红袖口与小手近景。顺序和空间位置与 E03 区分。
5. E05 在 4.733–5.533 秒，双手向中间整理前襟和下方布边。
6. E06-S1 在 5.533–6.000 秒，胸前红条近景，手指落在中间红条附近，动作跨到 seg-2。

源片接触胸前红条的画面能确认手部关注和接触区域，但单凭这段画面不能把“已完成扣合”当作无歧义事实。原 Prompt 却明确排除了 fastening process，因此实际请求没有把扣合动作交给模型执行。

## 本次实际请求、计划和 Prompt

请求 `kids-source-visible-20261103-seg-1-v1` 的 `plan_sha256` 是 `b50b436b9edd7107622c59d1b6e1ef367c831040c02f75eeb1479bfbe482d135`，请求体 Prompt SHA 是 `dc2d072cbab74f8223d29443dfc3e5ab01c6d89d3e2c76dd6f225af414b9dd0d`。请求实际使用的是 `prompts/seg-1.txt`，不是后来创建的 `seg-1-v2.txt`。

旧 Prompt 的动作表述是：

- E03 只有第一组 `arm/sleeve handling` 和第一组红袖口近景
- E04 只有另一组 `arm` 支持、`sleeve adjusted` 和第二组红袖口近景
- 没有要求“手臂穿入袖筒直到手露出袖口”
- 明确写着 `The presence of three bars describes garment appearance; their fastening process is not an added action.`
- 没有扣扣子或 middle bar closure 的动作要求

因此旧请求的 Prompt 没有完整表达用户这次要求的两个穿袖动作和扣扣子动作。

`prompts/seg-1-v2.txt` 才新增：

- `FIRST SLEEVE`，要求第一只手臂穿入并从袖口露出
- `SECOND SLEEVE - MANDATORY, SEPARATE, IN ORDER`
- `BUTTON GESTURE - MANDATORY`，要求手指实际接触 middle red frog-button bar
- 移除儿童身份参考图绑定，改为 AI 自主选择并全程固定一个婴儿身份

v2 计划审核事件 `plan-review-20261108-seg-1-v2-baby-identity-and-button-gesture` 在 `2026-11-08T22:39:18+08:00` 通过，晚于本次请求创建时间 `2026-11-08T15:07:49+08:00` 和实际输出，因此不能作为本次输出的输入证据。旧计划审核事件 `plan-review-20261103-seg-1-audio-scope-v1` 通过，但没有拦截上述动作遗漏。

## 输出技术证据

输出 SHA 为 `b47de5229ed94e8f41536f7263d2f0ec7aaf631d03b5a35837825cd021f563a4`，实测 4,035,546 bytes，720×1280，24fps，158 帧，6.583333 秒，含音频。用户反馈确认没有画面伪影，竖屏和商品正确，交付审核不通过。

输出 contact sheet 显示它保留了衣物提起、盖身/开襟、袖口近景、前襟整理和胸前近景的整体结构，但没有让“第二次穿袖”成为清晰、独立、完整的动作，也没有执行旧 Prompt 未要求的扣合动作。人物外观按旧 Prompt 绑定了 supplied target child references，用户因此判定人物不符合本次目标。该人物结果不属于第三方素材映射错误，属于旧身份契约与用户后续要求不一致。

## 逐项差异表

| 项目 | 参考/计划要求 | 实际输出与用户反馈 | 判断 |
|---|---|---|---|
| 婴儿人物 | 旧 Prompt 要求只使用 supplied target child references | 人物与参考图小朋友基本相似，用户判定不正确 | 旧身份契约导致目标不符。不是本次素材错绑 |
| 商品 | 白色连体衣、红袖、红条和印花保持一致 | 用户判定正确，未更换产品 | 通过 |
| 第一穿袖动作 | 旧 Prompt 要求 first arm/sleeve handling，但未写穿入并露手 | 输出有袖口/手部镜头，但用户认为动作不完整 | Prompt 约束不足，执行也未补足 |
| 第二穿袖动作 | E04 要求另一侧 sleeve adjusted 和第二袖口近景，但没有完整穿入动作 | 用户判定第二个穿袖动作缺失或被合并 | 计划表达不够具体，模型执行保真度不足 |
| 扣扣子 | 旧 Prompt 明确不把 fastening process 作为动作 | 输出无扣合动作，用户判定缺失 | 明确的 Prompt 排除，主根因 |
| 顺序和切镜 | C01–C06 与 E01–E06-S1 | 大体保留了分段和部分切镜，但动作验收不通过 | 不能由技术完成状态代替动作通过 |
| 画幅/时长 | 9:16、6 秒 | 竖屏，实测 6.583333 秒，用户记为 6 秒 | 通过技术容差 |
| 音频 | source-or-silence 政策 | 用户记录为原视频背景音 | 记录，不作为本轮失败主因 |
| 伪影 | 视觉检查 | 用户未发现画面伪影 | 通过 |

## 根因分类

### 主分类

`EXPERT_PLAN_OR_PROMPT_OMISSION`

证据是实际请求使用的 v1 Prompt 明确写了 fastening process 不属于新增动作，且 E03/E04 使用 handling/adjusted 级别的描述，没有明确要求两次独立穿袖、手露出袖口和中间扣合。计划审核在动作完整性上没有阻断请求。

### 次分类

`MODEL_EXECUTION_FIDELITY_LIMIT`

对于第二次穿袖，v1 Prompt 至少写了 other arm、second cuff 和不同空间位置。即使按旧 Prompt 解释，输出仍未达到用户要求的两个独立、完整穿袖动作，因此存在模型把短时多切动作合并或弱化的执行保真度限制。

### 条件性分类

`SOURCE_ACTION_AMBIGUITY`

参考 guide 的胸前画面可以确认手部接触和关注 middle bar 区域，但不能单独证明一个完整扣合事件。这个歧义只能解释为什么计划需要显式写清 closure gesture，不能覆盖 Prompt 已主动排除 fastening 的事实。

### 不采用

`EXPERT_REFERENCE_MAPPING_ERROR` 不是本次主因。实际请求的 child reference 绑定与 v1 Prompt 一致，问题在于旧身份契约与用户后来要求“婴儿人物由 AI 定”不一致。

## 对专家技能的改进建议

1. 在 plan review 中加入动作完整性门槛。每个用户要求的动作必须同时写清对象、动作动词、完成端点、持续时间和对应 cut/event ID，禁止用“handling”“adjusted”“整理”替代穿入、露出、扣合等可验收动作。
2. 将“商品外观里的三条红条”与“实际扣合动作”分离。只要用户要求扣合，就必须单列 closure event，不能用外观描述代替动作。
3. 提交前冻结并核对 request 使用的 `plan_sha256`、Prompt SHA 和最终 plan review revision。v2 审核发生在旧请求之后，说明当前存在审核版本与实际请求版本脱节。
4. 对两个袖子建立互斥的双事件验收。第一袖和第二袖必须有独立空间位置、独立切点和独立手露出端点，输出审片逐项打勾，任一缺失就停止交付。
5. 对人物身份采用明确模式选择。若用户要求 AI 自主定人物，request 不应绑定 child identity assets，guide 中的婴儿只提供姿态、服装和床面布局，Prompt 需要写单一固定 AI 婴儿身份。
6. 保留模型执行限制的记录。Prompt 已明确、参考动作也清晰而输出仍缺失时，归入 `MODEL_EXECUTION_FIDELITY_LIMIT`，不要继续用同一表达自动重试。
