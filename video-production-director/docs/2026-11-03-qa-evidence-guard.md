# [待验收] QA 与晋升证据门禁修复

**当前交付为修订2**：专项30/30、全量76/76，最新补丁/哈希/日志在[revision-2](qa-evidence-guard-20261103/revision-2/verification.json)。下文第一轮67项与旧补丁仅为历史过程，已由末尾修订2节取代。

日期：2026-11-03；来源：统筹工单 tasks/2026-11-03-motion-evidence-guard.md A项。

所有者：视频生产 Skill 主研发，thread 01a18f42-adff-7a71-b42e-d8a29a47ef60。
隔离工作区：C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp-qa-guard；分支 codex/qa-evidence-guard-20261103；基线 6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c。创建后 git status --short 为空。

允许文件：scripts/review/qa.py、scripts/review/delivery.py、scripts/media/delivery.py、必要共用QA辅助文件、schemas/qa.schema.json、相关新增/兼容夹具测试、本目录文档/HANDOFF。只做离线实现，不改共享工作区或manifest、不改原项目/媒体/接受状态、不调用平台/供应商、不新增依赖、不付费/部署/commit/push；不触碰Hypit受限源码。

## 提前确定的验收标准

- 六层明确pass且每层证据绑定实际产物SHA、版本、审阅者、带时区时间、实际证据引用；动作含事件ID及正时长区间。
- fail/rejected/unknown/pending/skipped/缺失/非法状态、错误SHA、缺审阅信息、探针错误、仅非空文件均不能误晋升；参数和外传pass数组不得绕过。
- 历史acceptance别名、数组只做保守读取，不将无证据pass升级；冲突信息阻断。
- 新负例先在旧实现失败，再修复；合法合成证据正例、完整离线套件及compileall通过，保留实际日志。
- 共享候选8文件前后SHA一致，不把隔离副本整目录拷回。

接单回报：已实际成功发送统筹，返回目标threadId且isError=false。

## 实际交付

- 共用 `scripts/review/evidence.py`：明确状态、保守历史映射、所有重复/别名冲突参与门禁；六层pass逐层校验产物/版本/SHA/审阅者/含时区时间/非空本地证据；动作事件及正区间，听音/播放专门检查。
- `scripts/review/qa.py`：非空对象不再自动通过；探针错误技术fail，不宣称全解码；内容无证据unknown；规范六层对象输出，与schema一致。
- `scripts/media/delivery.py`：重新核当前文件SHA及探针，六层不可缺、必须明确pass；required_layers/allow_unknown不允许减弱；用户拒收阻断；保留独立版本绑定。
- `scripts/review/delivery.py`：直接调用同一个promotion_issues，不能以全pass数组覆盖实际失败，写出前复核复制字节SHA。直接入口新增显式version参数；历史无version调用会阻断。
- `schemas/qa.schema.json`：v2规范输出，与实际QA输出共同验证。JSON Schema不能验证本地文件/真实SHA或证明证据真实性，仍须运行时门禁。
- 新增21项行为测试和合成夹具。未改CLI源码：原CLI直接调用media.delivery，另加CLI拒收回归证明无法绕过。
- 契约说明 `docs/QA-EVIDENCE-CONTRACT.md` 与本目录HANDOFF已更新。未改SKILL.md、manifest或安装包。

## 验证与自检记录

工作目录均为隔离工作区的video-production-director；Python实际版本见verification.json。命令/原始输出/子进程退出码保存在[日志目录](qa-evidence-guard-20261103/verification.json)。

| 阶段 | 实际命令/结果 |
|---|---|
| 原基线 | 原10个测试模块运行，46项通过，退出0；baseline.log |
| 首批新增负例及正例 | python -B -m unittest tests.unit.test_qa_evidence_guard -v：11项，25个断言失败（含subTest），退出1；red.log。证明旧错误路径可达，不是导入错误 |
| 边界自检 | 扩到17项时发现子check fail被遮盖、畸形checks导致ValueError、stale probe hash未被独立文件哈希阻断；2失败/1错误，退出1；red-additional.log。修复后17通过 |
| 历史兼容检查 | 全量63项原2项旧契约不再成立，1失败/1错误，退出1；compat-before-fixture-update.log |
| 契约自检 | 缺technical证据及历史数组序列化残留layer字段暴露2失败，退出1；red-contract.log；修复后通过 |
| Schema自检 | 安装环境已有jsonschema（未安装依赖），查出unknown technical.version=null和额外旧字段不符合规范，1失败/1错误，退出1；red-schema.log；修复后通过 |
| 最终专项 | python -B -m unittest tests.unit.test_qa_evidence_guard -v：21项通过/0跳过，退出0；targeted.log |
| 最终完整 | python -B -m unittest discover -s tests -p test_*.py -v：67项通过/0跳过，退出0；full.log |
| 编译 | python -m compileall -q scripts tests：30个scripts模块、13个tests模块，退出0；compileall.log |
| CLI/文档 | python -B -m scripts.cli --help退出0；qa.schema.json解析/现有Draft202012Validator规范/正例/unknown输出/缺事件负例均验证；git diff --check退出0（Git只提示CRLF归一化） |
| 共享保护 | 8/8保护文件前后SHA完全一致；before/after.json已保存；未拷回共享区 |

原46项数量未减少；21项新测试使总数67。两处旧测试保留测试方法及行为目的：accepted正例保留kind/resultStatus断言，补版本/六层完整证据和明确mock媒体探针；placeholder改断言技术失败、其他内容unknown，层名规范为userAcceptance。没有删断言或为了通过放宽门禁。提取共用合成夹具时曾遗漏NAMES定义造成一次NameError，已补齐；最终日志为完整重跑实测结果。

## 差异、哈希与集成边界

`qa-evidence-guard-20261103/implementation.patch` 是基于6b4c2f4的实现/测试/schema/契约/HANDOFF精确文本diff，含新增文件；`payload-sha256.json`列出交付文件原始SHA；patch已在干净基线执行git apply --check检查。原共享HANDOFF/manifest已有独立改动，HANDOFF差异仅供选择性合并，绝不整目录覆盖或盲套共享文件。保护清单覆盖网站五运行文件、两测试及Skill manifest，前后不变。

本报告与原始日志单独交付，避免把补丁/报告哈希自引用。无commit；基线HEAD不变。共享8文件保护只证明列出文件未变，不宣称清理了整个共享工作区。

## 限制及未做

仅离线软件门禁候选，未复制回共享区、未安装部署、未commit/push、未调用平台/Provider、未prepare/upload/submit/生成/付费，未新增依赖。未改timeline因果、平台时长或其他目录实现。Hypit受限源码触碰：否。没有读取预算授权正文/env/凭据/私密memory，没有修改旧媒体/计划/正式接受；旧三候选继续内容拒收与技术completed。

程序只验证格式、路径存在和当前产物绑定，不鉴定审阅者或证据真实性，不执行视频理解/完整解码/人审。文件需调用方冻结，当前无并发文件锁；本机实测Python版本不等于已实测所有>=3.10版本。独立真实Pilot/实际动作修复/商业验收仍未通过。

交付回报：已通过send_message_to_thread实际成功发送统筹01a18812-e080-7762-af86-076dbd40a3ff，返回目标threadId、isError=false；待统筹验收，未自行标已完成。

冻结补丁SHA256：`6bab4711d045f5ee53c670499ed1fc823da723c4e3388d81b27ac9c78b16c9b0`；11个payload文件SHA见payload-sha256.json。patch-check.log退出0；验证清单含实际Python版本、工作区、基线与日志写入时间。

## 修订2接单（统筹独立复核后暂不验收）

上一版67/67仅为当时覆盖，不证明重复JSON键及动作超片长已覆盖。所有者/隔离树/分支/基线/禁止边界不变。已核原payload原始SHA未变，保存revision-2/previous-payload-sha256.json；另记录本轮共享8文件起始SHA。

本轮只补两项：JSON文件入口在对象键折叠前拒绝任意同名键（CLI复用）；动作事件范围绑定当前有限正视频时长，允许end=duration，超片长或无有效时长保持unknown并阻断。先red，再修复和专项/完整suite/compileall；不做timeline语义推理，不拷共享区、commit/push/部署/生成。原payload和日志保留，修订2单独冻结。接单回报已成功发送统筹，isError=false。

### 修订2实现与冻结前验证

- JSON文件入口的_load使用object_pairs_hook，在任何对象键折叠前拒绝重复；任意深度/任意名称/相同值/转义等价键均拒绝。错误仅固定文本，不回显键或值。promotion_issues(path)、promote_candidate(path)和CLI共用，拒绝时无Result写入。Mapping输入无法识别上游已经折叠丢失的项，此边界已明确。
- action证据校验得到本次媒体实际probe时长，要求有限正数且0 <= start < end <= duration；end=duration允许。无有效片长或越界区间变unknown并阻断；probe非有限/非正时长也不能技术pass。NaN/Infinity事件仍不能pass，包括默认Python JSON解析器允许解析的非标准数字。未混入timeline因果或动作语义判断。
- schema未新增报告字段，补充有限数值及动态片长上界必须由运行时校验的说明；契约/HANDOFF同步。
- 先red：新增8项后29项专项共15个断言失败，退出1，见revision-2/red.log；均为实际行为断言，无导入错误。正边界与已有非有限事件防护本来可通过，未伪称全部新增项都失败。
- 再修复/补文件非有限值回归：最终专项30/30、全量76/76、0跳过，均退出0；compileall scripts tests退出0（30+13模块）。原46项仍保留，上一版67项加本轮9项成为76项。实际命令/开始结束时间/Python版本及日志在revision-2/verification.json及targeted.log/full.log/compileall.log；现有jsonschema正负校验也包含在套件中，无新依赖。
- git diff --check退出0（仅CRLF归一化提示）；本轮共享8/8前后SHA一致，见revision-2/shared-protection-before.json与after.json。仅原隔离树修改，其他授权边界不变。

冻结前回报：已先保存报告再成功发送统筹，返回目标threadId且isError=false；发送后才生成下述修订2补丁。上一版patch/payload仅历史，不能继续以旧67项或旧补丁作为本次验收证据。

### 修订2冻结交付（当前有效）

- 全量基线补丁：[revision-2/implementation.patch](qa-evidence-guard-20261103/revision-2/implementation.patch)，SHA256 `2cb4cd0c03bc3cb699f9ec6179b2ce590856487d32c4eddc1706e69c141897d7`，仍以6b4c2f4为基线，11个payload文件。
- 相对第一版的增量审阅补丁：[revision-2/update-from-v1.patch](qa-evidence-guard-20261103/revision-2/update-from-v1.patch)，SHA256 `3cef7b5dde61f6e1230640de999b307ab1965fd86498a85b61111566ed9a6e72`；只改7个原有payload文件，清单见changed-from-v1.json，没有新增运行文件。
- 全量补丁在干净HEAD文件基线git apply --check退出0；增量补丁在重建第一版候选后git apply --check退出0；日志分别为patch-check.log/incremental-patch-check.log。payload-sha256.json为本版11文件及两patch的原始字节SHA。
- 第一版原始patch和payload保留不覆盖；previous-payload-sha256.json证明本轮开始前已核前一冻结状态。报告/日志另存evidence-sha256.json，避免自身/patch自引用。
- 当前分支仍codex/qa-evidence-guard-20261103，HEAD6b4c2f4eaaa76449a13da6c749cd6f07bfc66b6c未变；未拷共享区、commit/push/部署/生成，未改manifest/旧项目/accepted或其他目录。

修订2交付回报：已通过send_message_to_thread实际成功发送统筹01a18812-e080-7762-af86-076dbd40a3ff，返回目标threadId且isError=false；待统筹独立复核，不自行标已完成。
