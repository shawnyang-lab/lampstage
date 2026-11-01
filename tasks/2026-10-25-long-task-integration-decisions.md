[设计中]
# 长任务接线决策：账号归属、原创输入和费用关联

01基于当前实际代码核对，供L2精确实施卡使用；本文件不授权修改schema/迁移或下列新端点。round04文件范围保持。

## 1. 同片跨会话的可信账号归属

当前GET /api/v1/account/usage只返回usage/billing；本地account_summary只返回authenticated/billing_unit等，没有稳定主体。不能把本地任填owner字符串或API Key哈希当账户身份，也不能把“已认证=true”作为跨会话私有库归属证明。

建议在已有受保护读取增量返回connection_context：合同版本、服务范围内稳定的不透明account_subject；由服务端基于已鉴权user生成，不接受客户端指定。相同账户换Key仍相同subject，不同账户不同。保持公开供应商隐藏，不返回邮箱、Key、密钥引用或内部管理员权限。仅subject摘要用于本地namespace，不持久化Key。

客户适配器只从已确认的Lampstage origin、当前原生凭据认证成功响应建立短生命周期owner上下文；401/切换连接/退出立即清除缓存和索引句柄。每次新宿主会话重新认证后才允许跨会话库操作。模拟测试用明确测试构造器，产品工具参数不允许客户自行注入trusted标志或subject。相同OS账号能改本地文件，不能承诺本地隔离替代服务器鉴权；资产上传/下载/任务和费用仍逐请求验证user归属。

精确后续文件候选：03 apps/web/app/api/v1/account/usage/route.ts及专用投影helper/测试；02 lampstage_customer_calls.py/customer_mcp.py/analysis_store接线。01确认响应字段后才各自实现，避免自造不兼容合同。

## 2. 原创视频需要明确的数据分支

已取得[公开输入核对](reports/coordination-20261025/COORD-original-video-capability.md)。当前VideoJob.source_asset_id为必填，关联VideoAsset；acceptVideoCall始终填call.motion.asset_id，直接服务也强制motion。不允许为了原创模式填假源片、空视频或借用别人的素材。

03下一批需提出两种范围比较并推荐最小安全实现：

- 在VideoJob上使参考视频关联可空，新增明确原创模式/版本；所有历史参考读路径显式区分，旧记录/外键不变，原创没有source。梳理实际33处source字段使用，避免把可空改动扩成不相关重构。
- 独立原创调用持久化模型，复用中性任务/预算/恢复组件；评估重复队列和计费状态机成本，不能只为规避nullable制造第二套未经审查执行系统。

建议优先评估可空参考关联，但最终精确schema/迁移、生成客户端、测试DDL和回滚条件必须另立SPEC，由03唯一写入。现有数据库或生产执行迁移依然禁止；如获准的本地源码批次需要，仅生成迁移SQL/使用新临时库验证，不偷偷应用到环境DATABASE_URL。没有专项卡前保持现有schema。

API既有motion输入向后兼容；原创有显式模式/合同版本和已审prompt/有序图像，不将原始内部script对象发给供应商。任务身份、quote配置、就绪摘要、账号可用能力、审阅/费用依据包含模式，防相同request跨模式重用。仍使用一次提交意图/原ID恢复和私有结果核验，不引入自动重投。

## 3. 费用关联应在有限查询内可证明

现有videoCallLedgerId是SHA(user,callId)，不可从账本ID还原call；related_job_id外键指GenerationJob，不能塞VideoJob。仅最近20条流水没有足够信息逆推出所有调用，不能全库JSON扫描、只读note猜关联或永远返回unknown却宣布费用闭环完成。

后续专项SPEC应合并考虑类型化调用-账本关联及稳定结算事实版本；不改已有金额/定价/退款算法、不补造历史0流水。新关联与扣/退事实同事务保存，读取先owner过滤后关联；历史能核验才补，不能确定保留unknown。内部供应商actual/estimated/unknown另外按管理员权限，不与客户Token共用响应。

B02b可先独立实现安全状态动作、统一输出及调用内Token回执，C据此展示当前调用；完整账户流水关联需要上述明确存储方案，不能在无迁移批次悄悄实现临时索引。

## 4. 来源和构建不靠重新命名解决

现有41pending由05分类证据；可定位的真实制作记录、允许的公开合同、第三方组成和发行通知逐项核对。需外部作者/权利说明的集中提交01，继续其它独立开发。正式镜像不携带受限上游包或旧可执行制作链；允许的我方历史读取/类型投影清单精确化，Next静态导入导致的打包不能以“运行时不可达”跳过。

本文件记录真实结构约束及下一批设计问题，不表示已实现账号上下文、原创接口、账本表或正式镜像。
