[待验收]
# WorkBuddy 工单：新会话工具核验与变化复刻准备

本工单由用户复制转交 WorkBuddy。上一轮后端已上线，本轮只完成当前宿主会话核验及下一轮复刻准备，不新建供应商生成任务，不生成图片，不扩充或复用历史授权。

## 已确定的处理

- 保留本机私有专家 `0.12.1-vrd-dev.1`，保留备份，不回退、不分发、不修改发行标记。
- 用户先重启 WorkBuddy 一次（或重连其 `lampstage-customer-video` 连接器），然后新开对话并启用 Lampstage 创意专家；在该新专家对话中执行本工单。此处需要刷新的是宿主工具快照，无须重启生产服务。
- 后端生产为 `20261028-video-bounded-retry-01`，本轮不再部署、不操作生产开关。

## 1. 从本会话核验工具

先读仓库 `C:\Users\boss0\Desktop\05-项目文件夹\网站制作\lamp-saas-mvp\AGENTS.md` 与已安装专家的工作流。

检查**当前会话真实加载并可调用**的 `vrd_prepare_platform_video` schema：`delivery_policy` 是可选字段，唯一允许值为 `bounded_retry@1`，不在 required 中。安装路径单独启动的 stdio `tools/list` 可作辅助证据，不能替代本会话证据；如果宿主不提供当前 schema 的检查方式，如实标记未核实，不伪装成已刷新。若仍加载旧 schema，保留现状并报告当前可见字段，不手写 HTTP 或换旧工具绕过。

调用 `vrd_check_connection {}` 做已认证只读核验，检查 `lampstage-video-readiness@1` 与 reference_video 的实际 available/reasons。不要用公开 health/capabilities 代替认证，不创建探测视频验证 Key；凭据只使用原生安全配置。

## 2. 本轮参考与明确变化

新一轮选用**含原音轨的源文件**：

`C:\Users\boss0\Desktop\04-视频\激光+捏捏乐\主力+渠道\主力店\素材\file_1.mp4`

已核对源 SHA-256：`ace70b4497ed2e2e1c51e5cda2fdfc27bd0c591cd739791d018906984b2ba1fa`，2786410 字节。操作前重新核对；不一致时先报告。

为方便用户追溯，val01 **实际使用过的静音派生参考副本**位于：

`C:\Users\boss0\WorkBuddy\2026-10-28-06-44-49\validation-v1\project\inputs\reference.mp4`

该副本 SHA-256：`d011def11366241f5eb194d68f29e3c1d7c56f0a373b87ad3728011a7dd2a468`。仅用于解释旧测试来源，不把它称为未修改原片，也不覆盖。

下一轮保留：黑色手持激光笔、绿色光点、单手第一视角瞄准、轻微漂移/摇动、约 5 秒竖屏单镜头。产品具体事实以源片真实观察为准，不从文字补造。

下一轮改变：将日间车道/米白车库门环境，明显替换为**深色摄影棚、炭黑背景、哑光深色地面、左上柔光**；画面不得继续保留车库门板与日光车道。需规划与新环境一致的起态参考图；只换提示词不能当成已改变环境，不把原片改封装/转码作为生成结果。

## 3. 新建独立工程并准备

在本次 WorkBuddy 工作目录下建全新 `validation-v3` 工程，先检查目录及 `req-20261028-val03` 是否已存在。若有冲突，选择一个从未使用的新后缀并记录；本轮尚未提交，禁止因此改动任何已有请求。不得修改 validation-v1/v2、chain-01 或 tz 两项旧任务、旧预算及旧回执。

按实际宿主能力观察完整源片，记录源 SHA、观察范围、方法和证据，写明确的保留/改变清单及动作窗口。抽帧与解码只能证明相应观察，不宣称实时播放或听音；不能为填写 `no_audio_track` 删除音轨，不能虚填 normal_playback/heard。缺少真实播放/听音能力时，将相应审核保持待审，继续完成可独立进行的技术检查与草案，并指出具体缺项。

准备独立的 production-plan 草稿、动作/环境变化验收项、图片需求和提示词。运行适用的本地校验，如实保留未审状态；不自动签署语义审核。新环境参考图若需要生成，本轮只列素材需求与预算，不调用 OpenLux 生成。

下一轮计划选择 `delivery_policy: "bounded_retry@1"`：WD 客户端仅提交一次，平台在已确认的白名单瞬态失败后最多执行三次供应商尝试。queued/running/unknown/读取超时不授权重投。三次尝试名额属于下一轮独立授权需求，不代表本轮已经获得生成授权。

`vrd_prepare_platform_video` 要求完整已审计划、素材及已有明确 Token 预算；只有这些条件本来就满足且授权明确适用于本次项目时才做不创建任务的 preview。不能拿历史余额或新写“已批准”证据来通过门禁。当前没有本轮生成额度时，保留本地方案和待报价材料，报告预算/素材/审核缺口，不绕过工具直接调用接口。

## 4. 本轮交回

交回当前会话 schema 核验结果、认证只读就绪结果、新工程绝对路径、源片绝对路径与 SHA、保留/改变清单、待生成图片数量与用途、计划/审核状态、实际 preview 结果（若未执行明确原因），以及下一轮所需独立预算。区分“最多 3 次的授权需求”与“实际尝试 0 次”。

本轮没有任何图片/视频生成，也不允许在报告后自动继续生成。不要再要求用户选择是否保留新版、是否换参考片或是否修改环境；这些已在本工单确定。

## 执行记录

执行者：WorkBuddy（Lampstage 创意专家会话，2026-10-28 19:31–19:45 GMT+8）
结论：**宿主工具快照已刷新；本轮零生成、零提交、零预算消耗；方案已备，两个审核门未通过（按工单要求如实保留待审）。**

### 1. 本会话 schema 核验（本会话证据，非辅助证据）

在本会话直接加载 `vrd_prepare_platform_video` 的真实 schema，结论：

| 项 | 实际值 |
| --- | --- |
| `delivery_policy` 是否在 `required` | **否**（required 仅 `project, budget_root, request_id, segment_id, prompt, plan_origin, reference_assets, max_platform_credits`） |
| `delivery_policy` 允许值 | `enum: ["bounded_retry@1"]`，唯一值 |
| 结论 | **已是新 schema，宿主快照刷新成功**，无需重启或换工具 |

私有专家包 `lampstage-creative-expert` 版本仍为 `0.12.1-vrd-dev.1`（`CUSTOMER_PACKAGE.manifest.json`），
保留、未回退、未修改发行标记、未分发。

### 2. 已认证只读就绪核验

`vrd_check_connection {}` 实际返回：

```json
{"authenticated": true, "billing_unit": "Token", "private_library": "available",
 "video_readiness": {"contract_version": "lampstage-video-readiness@1",
  "checked_at": "2026-10-28T11:31:18.999Z",
  "reference_video": {"available": true, "reasons": []},
  "original_images": {"available": true, "reasons": []}}}
```

- `contract_version` = `lampstage-video-readiness@1` ✅
- `reference_video.available` = `true`，`reasons` 为空 ✅
- 未使用公开 health/capabilities 代替认证；未创建探测视频；未使用任何明文凭据。

### 3. 源片与旧副本核对

| 用途 | 路径 | SHA-256 | 字节 |
| --- | --- | --- | --- |
| 本轮源片（含原音轨） | `C:\Users\boss0\Desktop\04-视频\激光+捏捏乐\主力+渠道\主力店\素材\file_1.mp4` | `ace70b4497ed2e2e1c51e5cda2fdfc27bd0c591cd739791d018906984b2ba1fa` | 2786410 |
| 旧静音派生副本（仅追溯，未覆盖） | `C:\Users\boss0\WorkBuddy\2026-10-28-06-44-49\validation-v1\project\inputs\reference.mp4` | `d011def11366241f5eb194d68f29e3c1d7c56f0a373b87ad3728011a7dd2a468` | — |

两个哈希均与工单给值逐字符一致。工程内绑定副本 `inputs/reference.mp4` 初始化后 SHA 与源片相同。

### 4. 新工程

- 绝对路径：`C:\Users\boss0\WorkBuddy\2026-10-28-19-30-58\validation-v3\project`
- 工程 ID：`project-ab3f08ca8e9e46ec927eb50eb6e3f1c2`　修订 ID：`revision-75c925ef811749f4b6f48b3dec1f0aa1`
- 冲突检查：`validation-v3` 目录此前不存在；`req-20261028-val03` 在 `2026-10-28-06-44-49` 与当前工作目录全文检索均无命中 → **沿用 `req-20261028-val03`，未启用备用后缀**。
- 未触碰 validation-v1 / validation-v2 / chain-01 / tz 旧任务、旧预算、旧回执。

### 5. 观察范围、方法与证据

| 项 | 内容 |
| --- | --- |
| 方法 | 全流解码 + 按 0.5 s 抽 11 张解码静帧（0.0–5.0 s，帧号 0–300），逐张在宿主内目视 |
| 技术结果 | 视频 H.264 720×1280 60 fps 303 帧 5.050 s；音轨 AAC-LC 44.1 kHz 立体声 5.060 s；**全视频流+全音频流解码 passed** |
| 证据 | `evidence/inspection/report.json`、`evidence/inspection/frame_0001..0011.png`、`evidence/observation.json`、`evidence/audio-probe.json` |
| **未做（如实声明）** | 无实时播放面、无音频输出、未做光流分析；`visual_method` 记为 `decoded_frame_series`，`audio_result` 记为 `pending` |
| 音频 | 仅电平测量 mean −48.6 dB / max −25.6 dB；**未删音轨、未改音轨、不代填 `heard`** |

商品事实（只看得到的）：黑色圆柱体、脊纹尾段、冠形前环（齿状端）、前端往后约 1/3 处有金属夹、尾部编织挂绳、
单手自下握持、无脸无第二只手。未知项：品牌/型号、波长/功率、材质、可读刻字、音轨内容、帧间真实平滑度。

### 6. 保留 / 改变清单

保留（P0，K1–K9）：黑色圆柱激光笔本体、冠形前环、侧面金属夹、尾部编织挂绳、单手第一视角、绿色光点、
瞄准漂移动作、手持轻晃、约 5 s 9:16 单镜头连续。

改变（P0，C1–C5）：**炭黑无缝背景（无门板分格线/接缝）、哑光近黑地面、左上单一柔光、整体深色中性调、
无任何室外痕迹（车道/天空/草坪）**。

完整判据表见 `project/edit/change-spec.md`（含容忍区与"出现即退回"清单）。

时长口径修正（实测得出）：容器 5.06 s（含音轨）≠ 视频流 5.05 s。旧计划写 5.05 是因为用的是静音派生副本；
本轮继续写 5.05 会直接触发 `source_binding_mismatch`（已实际复现），故 `source_duration_s` 取 **5.06**，`guide_retime` = **0.988142**。

### 7. 待生成图片数量与用途

| 项 | 值 |
| --- | --- |
| 需要图片 | **1 张** `references/start_state_01.png`，role `start_state`，用途：深色摄影棚首帧起态 + 商品外观锚定 |
| 允许重画 | **≤2 次**（最多 3 张后停） |
| 本轮已生成 | **0 张** |
| 为何必须新做 | 旧计划起态图是源片第 0 帧（米白车库门）。继续用它等于"从车库门起态要求摄影棚背景"，只换提示词不算改变环境 |
| 为何不加产品细节裁切图 | 源片裁切必带米白门板与日光色，会把旧环境一起喂回；商品事实改由提示词文字锁定 |
| 图幅风险 | 图片接口当前只声明 `1_1`；竖屏不能靠省略比例保证，需按实际返回尺寸核对后本地裁切并重新哈希再绑定 |

详见 `project/edit/image-needs.md`。

### 8. 计划与审核状态

| 项 | 状态 |
| --- | --- |
| `edit/production-plan.json` | 草稿（`draft: true`），结构完整，两个门未过 |
| `prompts/seg01.txt` | 已写，SHA `2672c99c34fb94a06cf5af63cdb9b87cd40438aebd6b77c20ce3930c5bcb163d` |
| technical | **passed**（解码） |
| visual / audio / action / playback / environment_change / user_acceptance | **全部 pending**（未自动签署语义审核） |

本地校验实际输出（`validate_plan.py` 与 `expert_status.py` 一致）：

```json
{"ok": false,
 "errors": [
   {"code": "source_review_incomplete", "location": "source_review"},
   {"code": "reference_binding_mismatch", "location": "segments[0].references[0]"},
   {"code": "reference_identity", "location": "segments[0].references[0]"},
   {"code": "reference_hash", "location": "segments[0].references[0]"},
   {"code": "reference_review", "location": "segments[0].references[0]"}],
 "ready_for_review": [], "waiting_for_candidate": [],
 "generation_authorized": false, "legacy_read_only": false}
```

5 条错误全部对应两个已知阻塞（源片语义审核未完成；起态图未生成），**不是结构缺陷**：
源窗覆盖、动作覆盖、retime 比例、交付计划、项目身份、`guide_spec`、提示词绑定均无报错。
`cut_windows.py` 被前置门禁拒绝（`guide_binding_mismatch`），未产出动作 guide，`motion_asset_id` 仍为空。

### 9. preview 结果

**未执行 `vrd_prepare_platform_video`，实际 preview 次数 0。**
原因：工具要求"完整已审计划 + 已有素材 + 明确 Token 预算"三者本来就满足；当前 source_review 为 pending、
起态图未生成、预算根未创建，三条都不满足，且本轮没有授权覆盖本次项目的生成额度。
按工单要求未绕过工具直接调接口，也未用历史余额或自写"已批准"证据去凑门禁。

### 10. 下一轮所需独立预算（待报价，尚未授权）

| 项 | 需求 | 说明 |
| --- | --- | --- |
| 图片 | 1 张打底，重画上限 2 → 最多 **3 张** | 起态图；每张都占图片计数 |
| 视频段数 | **1 段**（seg01，5 s） | 单镜头 |
| 视频尝试名额（需求） | **≥3**（`bounded_retry@1` 一次请求原子预留 3 个） | 需本地预算显式 `max-video-attempts≥3` |
| **实际已尝试** | **0 次** | 区分："最多 3 次的授权需求" ≠ "已用 0 次" |
| Token 上限 | **待平台报价后写入** | 内测 `0Token` 标签不能证明免费，不能据以免报价 |
| 预算根 | **未创建**，也不复用 val01/val02 | 需下一轮新建独立预算根 |

### 11. 本轮明确未做

未生成图片、未生成视频、未上传素材、未创建预算、未提交平台任务、未改动历史任务与预算、
未把转码/改封装当生成结果、未要求用户重新决定保留新版/换参考片/改环境（工单已定）。

### 12. 需要用户拍板的两件事

1. **源片语义审核**：是否接受以"11 张静帧 + 音频电平测量"为限判定 visual/audio，还是要求先做一次真实播放与听音后
   再由你确认（当前无播放面/无音频输出，我不能自称看过听过）。
2. **成片声音**：最终 5 s 成片保留源片原音轨，还是静音交付？——工单未定，本轮未替你决定，也没删音轨。

### 13. 红线自查

- Hypit 源码：**未触碰**（本次未进入 `vendor/hypit/**`）。
- 未 commit / 未 push / 未部署 / 未操作生产开关；生产仍为 `20261028-video-bounded-retry-01`。
- 未读取、未打印、未复制任何密钥值。

### 14. 产出文件清单（均在 `validation-v3`）

`project/project.json`、`project/inputs/reference.mp4`、`project/evidence/{source-probe.json,observation.json,audio-probe.json,inspection/*}`、
`project/edit/{production-plan.json,segment-plan.json,action-matrix.json,change-spec.md,image-needs.md}`、
`project/prompts/seg01.txt`、`project/{BRIEF.md,ACTION-ANALYSIS.md,PROGRESS.md}`、`build_plan.py`。

---

## 执行记录补记（2026-10-28 19:41 用户答复后）

用户对第 12 节两个待拍板项作答：**「1. 接受」「2. 保留原音轨」**。已入档，未据此生成任何内容。

### D1 源片审核基础（接受）

- 决定：接受以「11 张解码静帧（0.00–5.00 s）+ 音频电平测量（mean −48.6 dB / max −25.6 dB）」为限判定源片。
- 入档：`project/edit/user-decisions.md` D1；计划内 `source_review.user_acceptance`（`accepted_limited_basis`，
  `not_claimed: ["real-time playback","audio listening"]`）；action-matrix `decisions`。
- **实测后果（必须如实说明）**：该接受**不解除**工具合同的门禁。实测
  `source_media()` → `container_duration=5.060000`、`has_audio=True`、
  `source_review_valid()` → **`False`**。因为该校验硬性要求 `visual_method == "normal_playback"`
  且（有音轨时）`audio_result == "heard"`。故 `validate_plan.py` 仍报同样 5 条错，
  `prepare()` 仍会抛 `source_review_incomplete`，仍不能 preview、不能提交。
- 结论：**D1 是"证据基础够用"的接受，不是"已播放/已听音"的替代**。要过门禁只有一条诚实路径：
  由真实看过听过的人（用户本人，或具备播放面与音频输出的宿主）完成一次播放与听音，
  以 `reviewer.kind = "human"` 记录其确认内容，之后 `visual_method` 才可写 `normal_playback`、
  `audio_result` 才可写 `heard`。

### D2 成片保留原音轨（已定，落地方案已就绪）

- 决定：成片保留源片原音轨，不使用生成片段自带音频，不静音。
- 落地：`assemble.py` 的 EDL 设 `"audio": {"mode": "source_copy", "source": "inputs/reference.mp4"}`
  （`-c:a copy` 原样挂载并裁到视频长度；合同规定生成片段音频一律丢弃）。
- 验收：`qa_media.py --reference inputs/reference.mp4` 的 `audio_verdict` 必须为
  `packet_copy_full` / `packet_copy_trimmed`；出现 `not_packet_copy` 即判定"没保留原音轨"。
  新增 A1–A5 五项写入 `edit/change-spec.md` C 节与 `edit/action-matrix.json` 的 `audio_checks`。
- 如实披露的副作用：源音轨 5.060 s → 输出 5.000 s，尾部约 60 ms 被裁；视频按 0.9881 慢放而音轨不变速，
  两者长度差约 1.2%。**音轨内容仍未听、未做描述**；若含语音/音乐节拍，这 1.2% 漂移需在交付审核单独确认。

### 补记后的状态

- 图片 0 张、视频 0 次、提交 0 次、预算根未创建——**补记未触发任何生成**（工单 §4 禁止报告后自动继续生成）。
- 本地校验：仍 `ok:false`，错误仍是同样 5 条，未增未减（说明两条决定被正确记为"记录层"而非"通过层"）。
- 下一轮预算不变：起态图 1 张（重画≤2，最多 3 张）、1 段 5 s、视频尝试名额需求 ≥3、实际尝试 0 次、Token 待报价。

