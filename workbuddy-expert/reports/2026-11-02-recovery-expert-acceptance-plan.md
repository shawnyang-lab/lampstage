# 三条旧视频恢复后的专家验收方法

- 准备时间：2026-11-02T15:44:56.404822+08:00（Asia/Shanghai）。
- 状态：方法、原项目绑定基线及交接清单已准备；实际文件恢复和专家审片尚未完成。
- 唯一生产执行者：网站负责人。专家不查询 RH、不创建/重投视频、不执行 reconcile、不改生产或本地账本。
- 范围：仅新增本报告及白名单 JSON，未修改专家运行实现、网站目录或原项目记录；未提交。
- Hypit 受限源码用于复刻目的触碰：否。

## 当前事实与补齐证据

网站发布记录 `output-acceptance-20261102/docs/deployment/2026-11-02-output-acceptance-release.md`（位于主工作区 `.codex-tmp/`）确认 2026-11-02 15:12 已发布 `20261102-output-acceptance-01`：目标 6 秒接受 5–7 秒含边界，有效竖屏、完整解码；这不等于三条历史视频已恢复。

最新只读快照 `.codex-tmp/output-acceptance-evidence-20261102/recovery-readonly.json`（observed_at=`2026-11-02T07:09:52.511Z`）已补齐 r3 第三方 ID。三条各有 6.583333 秒、832×1440、`fullDecodeVerified=true` 的历史竖屏候选；所有检查的平台存储位置均 404。历史技术证据符合新规则，但不能代替现在可读的文件。此前报告 r3 的“未知”限于当时证据集，本报告按新快照补齐，不覆盖旧记录。

| 请求 | LampStage ID | RunningHub ID | 原竖屏 SHA256 | 大小 |
|---|---|---|---|
| kids-cloth-20261101-seg1-r1 | `vc_8334606bb417dc3370e515413c7b4520ec15318577927406e455b7e912e774b3` | `2116818159154712577` | `503846d0081c5b7a5a2b91cb436cd706e01e80b8fd5d73fa3214e7da9dae642d` | 6784707 B |
| kids-cloth-20261101-seg1-r2 | `vc_413a55146d55737f67b2f533e0009e904ab0e1375252fb5418ae7ba8ce1abcd4` | `2116843077879693313` | `10b641741cffc33cc19ee13f5308b9a2aa1f295841b38ce8fc68a73ab413c35f` | 6588445 B |
| kids-cloth-20261101-seg1-r3 | `vc_fa7ce8012386f7c4226e33027396df840bdd1dc2af28791d2b00a5fb5f5b9e06` | `2117123519786741761` | `e93ba2c4885eb4a370b05f9b04e02a943f3b518222268972ad07d513dd7a1c3e` | 6222790 B |

三条均为 **seg-1 的不同尝试候选**，不是三个顺次镜头；恢复后也须独立审核与选择，不能全部塞进一条成片。原 seg-2 两候选保持不变。平台旧账单 `no_charge/charged=0/refunded=0`，不称“自动退款”；RunningHub 实际费用仍未知。

## 给网站负责人的最小交接清单

仅通过受控本地文件和白名单报告交接，不发送密钥、Cookie、授权头、原始供应商响应或签名 URL。

| 交接项 | 必须能核对的证据 |
|---|---|
| 原任务身份 | 同一个 request_id / LampStage ID / RH taskId；保留历史 revision、失败及恢复记录，不创建新供应商任务。 |
| 找回的原字节 | 受控本地文件路径、原 SHA256/大小、原 taskId 来源和找回时间；r1/r2/r3 与上表逐一匹配。 |
| 补边或派生成片 | 参考模式可能补边，派生 SHA 可以不同；同时保留原片 SHA、派生片 SHA、输入输出关系、处理参数和处理版本，不能把哈希不同一律误报为错片。禁止重新生成补齐文件。 |
| 平台恢复结果 | 网站负责人提供原任务当前状态/revision、输出文件哈希、存储回读结果、交付可读性和实际恢复审计。原片找回、平台入库、客户可下载要分别记录。 |
| 账单和调用次数 | 恢复前后费用和调用次数的安全对照；不得追扣、重投或用平台0推算供应商成本。 |
| 发布范围 | 输出 ±1秒与竖屏的生产版本；诊断UI实际访问结果；连续5–15秒生成请求范围单独由网站负责人核实/发布。 |

没有原文件，状态就是“待取回”；只有原文件而无任务绑定，状态是“待核源”；未拿到平台恢复证据，不宣称任务已恢复。

## 专家验收顺序与预期结果

1. **核原项目绑定**。原项目是 `workbuddy-expert/projects/kids-clothing-trad-20261101/`，项目ID `project-486df5dfb4d6494ca1c69be391d8c903`，版本ID `revision-36eae35114dc4ec09135de33fb994398`，段ID `seg-1`。本轮三条 request 的 body 规范化 SHA、项目/版本、当前 plan context 及各7个输入 SHA 均一致。恢复后以这些基线逐条核对，不能改 request_id、prompt、参考图顺序、起始帧或 guide 来“适配恢复”。
2. **核计划上下文**。调用现有 `validate_plan.request_matches_plan`，不要把整个 JSON 文件的原始 SHA 与 `plan_context_sha256` 直接比较：后者按语义字段规范化，二者本来可能不同。若之后有合法计划变更，应报告“旧候选需重新审核”，不改旧哈希或换项目伪装通过。
3. **核文件来源与字节**。找回原片应匹配上表 SHA/大小；若交接的是补边成片，则核原片→派生成片完整来源链。没有来源链或 SHA 不符就停止验收并报网站负责人，不能猜测是哪条任务。
4. **测当前文件**。对实际原片/派生成片运行下方只读 hash、ffprobe、ffmpeg；目标6秒的输出在 `[5,7]` 内（边界包含），有效显示竖屏，文件有效且全片可解码才技术通过；精确像素、比例或24/30fps不额外作为拒收条件。旋转/非方像素按网站已发布显示几何合同处理；保留文件与资源安全检查。
5. **核专家本地投影**。只读运行 expert_status。网站已恢复不意味着本地缓存自动更新；若本地请求仍 failed，报告“服务端已恢复/专家本地同步待办”，保留原快照，不能手改请求或账本，也不能自行运行 recover/download 强制同步。需要同步时先由统筹安排具有明确范围的单一执行者。
6. **实际审片再选用**。逐条播放，看儿童身份、商品款式/盘扣/印花/帽子、妈妈衣袖/手腕、袜子、动作覆盖、画面文字和音轨，关联真实候选 SHA、当前 plan context 和 `vrd-segment-review@2`。真实观察能力或审核证据不足就保持待审；技术通过不能代写接受记录。选择一条 seg-1 候选后再与原 seg-2 候选比较接续，其他候选保留为备选。
7. **完整交付单独验收**。只有后续实际完成 EDL、剪辑、技术/画面/动作/播放/音频审核，才对真实 final 路径运行 delivery_status。`label=qualified_delivery` 仅代表本地交付门禁通过；用户接受另由真实 human 记录，不能把HTTP200、completed、下载、解码或命令exit0写成已经交付成功。

## 可以直接使用的只读命令

前提：网站负责人已交接真实文件的本地路径；不要把远程 URL、签名 URL 或 RH 链接填到这些命令里。`<实际文件绝对路径>` 与 `<实际成片相对路径>` 必须替换为交接文件，不是虚构占位产物。

```powershell
$projectRoot = "C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp/workbuddy-expert/projects/kids-clothing-trad-20261101"
$expertScripts = "C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp/workbuddy-expert/lampstage-creative-expert/scripts/vrd-customer"
python -B "$expertScripts/expert_status.py" --project "$projectRoot"

Get-FileHash -Algorithm SHA256 -LiteralPath "<实际文件绝对路径>"
ffprobe -v error -count_frames -show_entries "format=duration:stream=codec_type,codec_name,width,height,duration,avg_frame_rate,nb_frames,nb_read_frames,sample_aspect_ratio,display_aspect_ratio:stream_tags=rotate:stream_side_data=rotation" -of json "<实际文件绝对路径>"
ffmpeg -nostdin -v error -xerror -i "<实际文件绝对路径>" -f null -

# 仅有真实整片且完整QA后再执行；该脚本exit0不代表qualified_delivery。
python -B "$expertScripts/delivery_status.py" --project "$projectRoot" --video "<实际成片相对路径>"
```

本轮已实际执行 expert_status：exit0、ok=true、generation_authorized=false；seg-1=`diagnose_failed_call`、seg-2=`review_plan_change`。这是本地原状态，不是恢复完成，也不构成修改计划或新生成的指令。当前没有可验收的 seg-1 本地视频或整片，因此未执行恢复后文件解码、语义审片或整片门禁。

## 本轮禁止拿来当“只读”的现有工具

| 工具 | 已核实的本地/远端副作用 |
|---|---|
| vrd_recover_video（即使 reconcile=false） | GET后追加jobs、覆盖本地request；有效终态收据可能追加cost和结算本地预算。 |
| vrd_recover_video reconcile=true | 另外可能POST原任务reconcile；仍由网站负责人掌控恢复。 |
| vrd_download_video | 先走recover，随后写candidates与assets，不能用于本轮无账本写入验收。 |
| vrd_call_record / vrd_budget_status | 前者会创建/写项目锁并读取预算；后者读取预算。这里不需要读取真实预算授权。 |
| qa_media / assemble | 会写QA/素材账本或成片；本轮只准备验收，不直接执行。 |

以上没有更改专家工具；只避免把有副作用的调用混入当前只读工作。相关依据：`lampstage_customer_calls.py` 的 `_record/_settle_platform/recover`、`lampstage_call_core.py` 的 `inspect/download`，`vrd_records.py` 的项目锁；精确行号可随未来版本变化。

## 实际保护与分工

本轮对原项目计划、请求、prompts、records及seg-2候选的 SHA 建立前后保护清单；完整白名单结果见同名 JSON。除本报告和JSON外，保护文件未改。没有执行网站构建/发布/迁移、生产任务恢复、供应商查询或生成、重试及费用操作。

- 保护文件数：21，前后SHA一致：true。
- 网站只读快照SHA256：`c9c21357a513f04fa46563c45393e926a5e20035d3b4b934ac088da7edea435a`。
- 独立源码副作用审查实际子代理：`gpt-6-sol` / `medium` / `fork_turns=none`，只读源码，不调用宿主或供应商、不改共享文件。

下一步：网站负责人完成RH原结果取回及平台恢复后，把上面的最小白名单证据交统筹；专家按原项目绑定→当前字节/解码→语义审核→整片门禁顺序验收。诊断UI发布和5–15秒生产范围由网站负责人核实，本报告不替其宣布上线。
