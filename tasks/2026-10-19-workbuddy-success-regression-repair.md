[执行中]
# 对照成功全过程修复WorkBuddy视频复刻并复测

用户本轮明确要求读取原项目video-review-v002、cost-ledger-v002、process-log，对比成功案例全过程，找原因、尽快修复复测。此前夜间停止重抽规则针对旧未改输入路线；本轮授权有证据的修复和新的独立回归请求，旧unknown及原失败记录仍不可修改/冒充恢复。

## 范围与实施顺序

1. 读取两条成功流程的实操记录、清单、实际输入及失败三文件。成功基准为20261018_original_method_sixref与OpenLux阶段图方案；Expert0.11.4商品细节REJECT不算完整成功。
2. P0修复参考role/label未成为single_call模型可见Picture编号语义的问题：客户端显式编译图序/角色/时态，preview与create一致，保留用户原prompt并展示有效出站请求/摘要。普通图仍是软约束，绝不改称硬首尾锁。
3. 保存新的0.1.6冻结包、离线测试、最小安装/重连，在原WorkBuddy会话核实际新契约。旧冻结包/凭据/意图不改，不接触安全规则。
4. 先受控回归成功B2真实两袖段（保原商品），核图区分起态/未来侧别/身份、真实双袖动作源窗和时间预算；明确为回归控制片，不能冒充本次粉花商品成片。使用独立request_id、max_credits0，保存准确有效body/hash，完整取回/全帧+正常播放验收，费用逐笔记。
5. 再按同一已修流程验证粉花商品的兼容双袖动作；新的独立穿裤动作须有真实对应参考或明确新动作方案，不再用连体衣摆位源片冒充穿裤证据。单段通过才后段/并行，不无限重抽。

## 验证与边界

新测试先RED证明真实出站用途语义缺失，再GREEN。运行客户端/包相关测试、typecheck；若改视频后端则必跑video:test。安装只更新我方公开allowlist，不读/复制个人连接凭据。所有真实新调用留平台/供应商/宿主分账；费用unknown不填0。媒体输入、局部采用、对照新片和最终粉花任务各自独立来源。

不读受限Hypit实现/私有缓存/已拒目录，不改schema/migrate或生产设置，不commit/push。仅本地专家公开代码及发布工件更新，必要的已有应用原生重连/回归在用户授权范围内。未内容验收不称完成。

## 执行记录

### R14服务端只读核对与新尝试关口（实际2026-10-19T04:48:55Z）

现有公开部署文档记载的SSH认证通道可用。仅用BEGIN READ ONLY/statement_timeout5秒，限定唯一R14基图及所属账户，完整GenerationJob查uploaded_asset_id或metadata参考包含，asset_exists1、matching_jobs[]；不读密钥/环境/私有缓存、不写生产数据。现网image-jobs route与image-references hash精确匹配本地，generation.ts全文件不同，实际核现网片段仍为prepare/catch→transaction→jobcreate→charge。保存r14-readonly-server-audit.json。独立image_edit_contract_audit（原实际spawn gpt-6-sol/medium/fork none）审核查询与现网片段，认为足以作R14未受理/扣费的运行判断、停止等待；原客户端unknown/hash保持不变，审计结论另列，不声称捕获了历史原始错误体。R15两参考当前读取成功不等于这项对账。

允许0.1.7真实加载后，以明确链接此服务器审计的一次新独立R17复测（同两refs/原prompt/image25/n1，旧body不改，新ASCII请求ID仅识别新尝试），不冒充恢复R14。新图到后停统筹图审，无新视频授权，失败不能自动再抽。该授权基于用户尽快修复复测和本轮受理前诊断，非unknown未核时换键绕过去重。没有后端或生产路由变更。用于复刻目的触碰Hypit源码：否。

### 本轮新增422诊断修复范围（2026-10-19）

R13动作链基本通过但粉襟边/侧系带不符商品；R14唯一校正图POST返回422/unknown，原body及意图保留不重投。本地服务端reference_image_unavailable在读取参考失败、job/charge前返回422；客户端漏白名单且图片4xx全unknown，丢失安全固定码。允许最小修复本地专家api-tools错误白名单与**仅有明确前受理契约的image 422 reference_image_unavailable**拒绝分类，先RED后GREEN，保持未列码422/5xx/网络/冲突未知和相同ID不重复POST。不能据本地代码断言线上具体原因、图片入口要求基图正方形或原unknown未受理。主代理负责冻结新版本/离线独审及必要正常安装，旧0.1.6工件不可变。

优先用已有免费视频preview对已知motion和单个图片ref作服务器读取兼容检查，明确它不是图片生成preview，不能证明旧图片是否已落地。当前不新增后端/生产路由、不重试R14/改旧body/换键恢复、不改schema/凭据/安全设置。任何后续真实图片/视频须具体修正方案及统筹门，所有费用及不足继续留证。用于复刻目的触碰Hypit源码：否。

实际只读子代理success_case_compare，spawn model=gpt-6-astra、reasoning_effort=high、fork_turns=none，核实两条成功全六图路线和B2图序/源动作。修复子代理reference_semantics_fix，spawn model=gpt-6-sol、reasoning_effort=medium、fork_turns=none，独占api-tools及其测试；主代理负责修复选择、文档/发布、WorkBuddy UI与内容验收。用于复刻目的触碰Hypit源码：否。
# R14错误与R15读取诊断

实际观察：2026-10-19T04:42:49Z。R14唯一图片 PINK3-FRONT-DETAIL-G2-1019 返回HTTP422/api_request_failed、unknown，没有job ID或输出。原意图与body SHA14d774a4c5a68dcbc869d6cfc00bdc1b56fe047aa067ebcfa2f6b48eb639dc1d不改不重投。

本地我方image-jobs→generation→image-references路径，`reference_image_unavailable`为参考读取异常时唯一422，发生在job事务/扣费前；本地上传成功只证明写入。实际线上版本与丢失的422错误体未核，不能据此倒改R14未知、写未受理或费用0。R14本地intent/output/account查询不是服务端对账。WorkBuddy的正方形输入假设缺乏证据：capability1:1是输出比例。保留假设历史并撤销其结论，不裁图重传。

根因中的确定工程缺陷：客户端固定安全码白名单漏`reference_image_unavailable`，图片失败全部unknown，导致可操作诊断被隐藏。实际spawn image_422_diagnostic_fix：gpt-6-sol/medium/fork none，仅api-tools.mjs与测试；RED4项中2项按预期失败，GREEN4/4、API37/37、语法及web typecheck通过。独立image_edit_contract_audit（实际spawn gpt-6-sol/medium/fork none）只读审查无缺陷，未冒称重跑测试。

实现仅图片HTTP422+此固定码记rejected；未列422、503、网络和request_id_conflict仍unknown，原unknown及hash保留，任何旧ID不再POST，视频分支和自由文本屏蔽保持。主代理更新0.1.7插件/运行契约/发行版本、README、制作技能与记录模板，明确输出比例、读取诊断和历史受理对账之别。旧0.1.6冻结包不动。

主代理实际Node三套52/52通过；Python包9/9通过（最初unittest discover因点号文件名跑0项，已按脚本直接运行获得真实9项）。Python构包和validate均成功，14文件精确source/manifest匹配。0.1.7 ZIP SHA82eab45efd36733398b725c7ae2a3acc73e2596dc9cb4b7b4d483ca8d6aa1a56。没有后端改动，未运行会读取受限vendor实现的video:test；无依赖/schema/生产变动。用于复刻目的触碰Hypit源码：否。

04:41:21Z正常UI经全文核验一次发送R15，原会话已执行；现有契约实核0.1.6。仅两个已有trial_preview_video当前读取测试，各一次、已知motion+单参考先商品再新基图，没有create。商品control界面已回成功SHA符合，第二结果等待公开文件/最终回执。视频读30秒与图片20秒不同，不能代替旧POST对账。原会话正常开工不重复派发。

原生R14终答未显示最终宿主值，故unknown（之前7.16是中间累计）；R15当前11.62也为中间累计，不入最终账。平台/供应商R14均unknown。没有新图片或视频产出/授权，R13仍因商品失败而不得交付。

# R17图审及R18单段复测

实际R17恢复门：05:06:00.897Z原会话expert_version/tool_contract_version均0.1.7，认证只读成功。R17唯一图片cmveskudu00mko40wswz05byu/outputcmvesljk800mmo40wog9pb565，created05:06:30.739Z/updated05:07:03.371Z，image25/n1，两有序refs/SHA完全正确。主代理认证get_job复核；1254平方PNG/2109893bytes，SHAb19948298398fec35742f03a5847838476692979943aeb480776f458adf28643。quote1/charged0、退款未提供unknown、供应商unknown。R17最终宿主20.37于05:11后正常UI实见（Space-Bunny），单位/正式金额unknown。

主代理view原输出+实物，独立pink_stage_v003_independent_review（原spawn gpt-6-astra/high/fork none）也实际view：宽粉前襟边、侧系带去掉，暖白细碎花/绿茎、胸花/粉领袖口、两成人手、两件套可接受。方形重新构图/手势比例重构，扣位未全露，不能当精确末帧、完整扣位证明或像素锁成功。仅接受为未来服装外观/襟边细节；R13视频仍商品拒绝。

R17预计算14d774a4...639dc1d与实际1825584a33a224000299a992c61eb402ef3895ed4194685e325b0ca8c378b743不同。主代理独立Node复算4种实际序列化变体：**仅删末LF**就命中后者。api-tools cleanPrompt直接return value且0.1.7未改，WB写成“0.1.7规范化”是错误归因；应记实际调用/宿主传递少末LF、正文相同，原记录/预测hash与实际参数分列，不改专家或重生成。R18正式指令包含纠正，不假称升级改变hash口径。

R18公开supervisor-r18-one-b2-product-retest.md已准备并于05:14:21Z正常UI全文核验一次送达，观察原会话开工。首次type_text激活失败未输入，重新选唯一窗口/激活/观察空稿，正常重试一次成功，未读剪贴板/cache。只PINK3-B2-VID-C2-1019一次6秒/max0：START→未来RIGHT局部→未来LEFT局部→R17仅服装细节→baby身份→实物商品，六槽固定；省掉无露脸段不需要的妈妈肖像，仍保原中国妈妈照护手，后续露脸段不换人物。motion仍原source_B[36,156)/4秒120帧/原SHA，不改用有错误粉边的R13，也不裁其尾0.58秒。

针对修正：明确本色斜襟到下摆、无侧带，实际粉领袖/胸花/分体裤不变；原两袖顺序、前襟搭合、下腹整理/下摆托余量必须完整。R17图不导入方形机位/已穿双袖开场。preview保存有效编译body/hash，create原prompt不二次编译，一POST，回执hash对账。结束下载、probe真实帧/PTS，全帧+关键原尺寸、常速/音轨单独实审后交统筹；无新图片/其它段/并行授权。当前尚无新video ID或内容通过事实。失败不自动抽奖。

