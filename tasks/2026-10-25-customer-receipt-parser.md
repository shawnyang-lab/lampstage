[原生独立子任务：仅两项新增纯模块；交付后01复核再转02]
# 客户平台费用回执的纯解析与版本合并

新增S/scripts/customer_receipt.py及scripts/tests/test_customer_receipt.py，S=C:/Users/boss0/.codex/skills/video-replica-director。其他文件全部只读。02正改expert_status/test_expert_status，不得覆盖或调整其基线，完成后01明确转交才可接入customer adapter。只实现纯函数，不读写项目/预算/凭据、不网络、不注册MCP、不改平台或新客户入口。

输入合同以固定F=R/.codex-tmp/round06-review/B03-B02b-R-r2的lib/video-calls/settlement.ts、public-projection.ts及contract.ts为准；R=C:/Users/boss0/Desktop/05-项目文件夹/网站制作/lamp-saas-mvp。当前平台有B04并发，禁止消费移动版本。单位内部platform_credits、展示Token。Python标准库，无安装。

提供ReceiptError(code)安全异常、parse_receipt(expected_call_id, response_call_id, receipt_status, receipt)、merge_receipt(previous, current)。具体返回TypedDict或普通白名单字典均可，文档/测试说明精确合同。parse验证两个call ID相等且vc_+64小写hex；receipt_status仅available/unavailable，unavailable仅接受receipt=null并返回可判别缺失，available必须完整有效。第一条receipt ID由已认证平台投射，客户端只能验证格式/后续同ID，不伪造从公开account_subject反算真实owner ID；调用者仍须验证完整响应身份。pbr_、video_call_consume_、video_call_refund_按真实格式核。

revision正安全整数且符合平台Prisma Int范围，bool拒绝；unit固定；observed_at只作观察时间不参与费用版本事实，按实际ISO格式核查并可规范化。数值均有限非负安全整数，bool/float/字符串/NaN/Infinity拒绝，net=charged-refunded。charged标准模式正扣款/refunded0/净额相等/debit ID存在/refund ID空；refunded标准模式已全退/净额0/扣退ID存在；no_charge内测模式全0且流水ID空；unknown金额三项及流水ID均null，billing_mode可null或两合法模式。不得补缺字段为0、推算缺失版本或接受任意原始对象/诊断文本。

返回只保留客户白名单事实，未知额外字段不得带进结果；未知必要枚举拒绝。输入对象不得修改。parse不保存账号/URL/原始响应，不进行费用结算，不赋予生成授权。

merge维护当前最新有效receipt及last_known费用事实，返回明确changed/duplicate/stale/unavailable（或等价枚举）和白名单新快照。相同call必须同receipt ID；同revision仅observed_at变化是duplicate且不应要求预算写入，同revision事实冲突报receipt_revision_conflict。旧revision不覆盖当前；更高unknown更新当前待核对并保留已知历史，不将它当0、不返回释放预算指令。之后known必须与已有冻结charged及合法退款单调相容；退款不倒退、免扣不能变收费、known不能靠更高版本改原扣款金额。没有历史known时允许合法首次known。previous/current结构若损坏必须拒绝，不信调用者手写带known的自证状态；内部模块纯函数不冒称防本机恶意篡改签名。

测试至少正数扣/全退/免扣/unknown/缺失、重复时间、旧版、同版冲突、跨call/receipt、known→unknown→known、退款倒退/扣款改变、全部缺字段/坏枚举/错误数值/净额错/ID格式、不可变输入及白名单输出。与真实F构造的公开合同fixture对齐；测试可合成，不编造真实费用。保留明确失败红灯和绿灯，本模块无既有回归无需跑全Skill。

报告COORD-customer-receipt-parser.md，仅写R/.codex-tmp/customer-receipt-parser/证据；记录两文件SHA、实际测试和限制。原生子任务按实际spawn参数报告，不以自述作模型证明。完成停止，01审阅并可能接管修补后再交02，不能自行改calls/test_budget/transport。
