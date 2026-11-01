# C09：开发者与帮助文案对齐已验客户合同

04在C08只读来源报告落盘后接续。01已发现当前两页仍只描述motion参考v1、仍写账户流水关联待开发，且开发者示例优先旧output_url/billing别名。B04本地合同及B03/C06已限定接受，需要准确对齐；不借文案更新声称生产/WorkBuddy/原创Skill已启用。

只修改apps/web/app/developers/page.tsx与help/page.tsx的中文/英文内容，保留组件结构、样式、设计、账户代码和API。相应结果写C09-current-customer-docs.md及.codex-tmp/round09-C。不要为字符串改动新增镜像实现式单测；使用有限现有隐藏检查/实际双语渲染和排版检查。不要重复账户状态16组或平台宽回归；必要全应用typecheck/原文件lint可跑，范围外失败照实记录。

合同依据：固定B04-r3中的original-contract、service/public-projection/public-status、HTTP preview/create/get和B03 settlement；现C06账单组件仅显示服务器已核关联，不提供未经实现跳转。读精确实际字段，不能把设计规格或旧v1别名当权威新合同。

开发者说明分清参考v1（原motion+1–6图/4、5、6、8秒）与原创v2（input_contract/mode/恰好3张内容不同有序图/5、6、8秒、无motion）。preview不含request/max/review，原创返回实图SHA及frozen_input_digest；创建另含request_id/max_credits/review_binding，字段与B04-1一致，提醒平台仅校验绑定、不代替语义审稿。用户只需理解输入模式/预算/原ID恢复；canonical属性顺序等细节只放开发者必要说明，不塞帮助主流程。不要凭空加API下载链接或写成十个客户本地工具已发布。

已确认调用使用video-call@2安全execution/next_action、output generated_clip/pending_local_review与billing_receipt稳定事实；缺回执不可用，unknown不记0，旧别名仅兼容读取不充当新结算依据。相同request重放不新扣，变更冲突，unknown/404不自动换ID重投。费用关联可展示已核任务/调用/原扣款，缺失未知保留中性，非自动跳转/历史补账。预检仅用当前条件，capabilities/健康匿名成功不验Key；认证必须只读账户，密钥仅原生表单。

帮助页说明平台已有三图原创输入的本地实现，但生产是否可用以实际能力/认证预检为准；专家商品事实→创意脚本→整片与跨会话复用当前仍在集成验收，不能一句“只给产品即可成片”提前宣称完成。默认关闭、未经真实部署验证的现状明确一次即可，不在每段重复警告。MCP远端与本地客户桥分开，现客户十工具还未整合/宿主发现，保持已确认交接范围。

两页不披露内部供应商名称/单位/账户/费用或原始诊断，不引导聊天输入Key，不做真实联网或付费调用。新文案取代已过时“账户关联仍待实现”，但不得改历史报告。C08源清单只读完成后独立保护，不在本批扩展专家源/安装/发布。
