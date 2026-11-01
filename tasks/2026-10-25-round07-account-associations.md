[实施卡：03已固定合同，01发送后执行]
# C06：账户流水的真实任务关联

04唯一写apps/web/components/account/AccountBilling.tsx及新增apps/web/scripts/tests/account-billing-associations.test.ts；如需纯投影helper可新增components/account/billing-transaction-view.ts，不改后端或共享billing合同。以03实际B03合同及01确认的SHA为依赖，不假造list任务中的billing_receipt。沿现有布局完成用户可理解的流水追踪，保留充值流程、加载/重试/401/会话epoch和使用量独立失败行为。

03在coordination-status.md确认上述外部形状固定，01实际复算apps/web/lib/billing/contract.ts SHA256=`ec249b8142cd94202c2164b090129d648b84d0c46e71c108c6781e6efaa8901a`。生成客户端已稳定，可开始本批；B03事务实现尚未最终接受，报告不得把接口消费测试当后台实账验收。

## 行为

1. 最近20条流水显示平台Token变动及后端已核验关联：video_call显示视频调用ID和request_id，video_job/image_job显示对应任务ID；refund行显示经后端验证的原扣款流水ID；recharge只显示有证据的订单号。ID采用可读、可折行文本，只有存在真实已支持页面路由时才添加链接，不把API下载链接当任务详情。
2. association.state=none表示无任务关联；unknown或旧响应缺association显示“关联待核对”，不从流水id/note/时间/金额猜测call/request。resolved但字段矛盾、非法kind、字符串过长/不符合本系统ID格式均回落中性状态，不把原始对象/错误正文渲染。只有video_call可显示call_id/request_id，不能从job_id复制出call_id。退款指针不能伪作退款已到账结论，流水金额本身是已有平台事实。
3. 正负数和0原样表达；无流水不代表没有任务、不代表供应商或宿主费用0。不要按任务数量估费用、把退款重复相加、展示本地预算为平台费用或把credits_unlimited推成管理员权限。保持现有账单账户类型显示语义，不扩权限。
4. AccountBilling当前usageNote中“实际费用仍需结合供应商账单核对”及英文对应改为客户适用说明：任务数量与Token流水分开展示，费用以平台记录为准。客户界面不出现供应商账户/单位/上游成本及内部实现细节。中英文同义，360px与桌面长ID均不溢出。

## 验证与交付

用实际组件离线fixture检查resolved三种任务、充值、none/unknown/旧缺字段、损坏关联、退款原扣款ID、长ID、0/负数、用量失败仍有账单、迟到401/切换会话不回填旧数据，以及中英文和窄屏。可沿C02已有React/esbuild/浏览器隔离方案，全部外部请求拦截，无Next启动/真实.env/账户/充值。不新增或猜测后端关联语义，遇合同不够先列清事实并报01。

运行新增定向测试、现有与本组件关联的会话/账单检查和S6隐藏检查；typecheck在03确认客户端生成稳定后执行，其他业务并行失败如实归属，不自行补B文件。保存基线/增量/实际日志/最终SHA，报告C06-billing-associations.md，证据.codex-tmp/round07-C。05复验后再接受；不改图片/视频生成入口或网站整体视觉，不部署或操作WorkBuddy。
