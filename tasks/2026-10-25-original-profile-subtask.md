[实施卡：01独立分配原创纯profile模块]
# B04前置：原创三图公开输入映射

为并行推进而不碰03当前账本及出口文件，01将两个全新独立文件交原生子任务：apps/web/lib/video/direct/original-profile.ts、apps/web/scripts/tests/video-original-profile.test.ts。其他业务/配置/合同/schema/构建文件均只读。03后续B04接入时由01转交，不并行覆盖。交付报告B04-0-original-profile.md，证据.codex-tmp/original-profile-prep。

只依据01已取证的官方匿名公开结构：.codex-tmp/longtask-coord/original-public-2084192196529582081.json及COORD-original-video-capability.md。已有production-profile.ts及runninghub-v2-protocol.ts是我方适配结构参考；禁止读取media_tools适配实现/受限上游/vendor代码。无外部网络、凭据、生成、安装、环境文件或真实worker/DB。

## 纯函数合同

导出ORIGINAL_APP_ID=2084192196529582081、ORIGINAL_MAPPING_VERSION独立v1、ORIGINAL_MAPPING_SOURCE官方URL、ORIGINAL_SCHEMA_EVIDENCE取证sourceDigest及ORIGINAL_ASPECT_RATIO=9:16、冻结ORIGINAL_BINDINGS共8项：image1/2/3对应4/19/20.image，aspectRatio/durationSeconds/height/width对应6.aspect_ratio/duration_seconds/height/width，prompt对应7.prompt。没有VIDEO、sourceSeconds或其他可由调用者指定的node/app。

originalApplication(accountId)返回既有RunningHubV2Application同形对象；originalConfiguration(accountId,width,height)按现协议配置摘要规则产生backend/application/mapping/configuration身份并冻结明确尺寸字段，不修改现协议计算算法。账号标识、维度和输入须运行时严格验证，不把null/bool/NaN/Infinity/对象强转成字符串。

originalValues({references,prompt,duration,width,height})只接受恰好三项非空不同上传引用字符串，5/6/8秒，非空有界prompt，尺寸32步进、32..4096、竖屏9:16在现输出验证容差范围内。重复上传引用应拒绝；真实图片内容SHA是否不同由B04资产层验证，纯profile不谎称已读图片。所有值映射为明确字符串，顺序不换；不可传回任意对象字段。固定aspectRatio，不支持auto/0尺寸或音频推导时长。

matchingOriginalPublishedSchema(value)校验实际读取的匿名/认证响应节点结构，名称、数量、nodeId+fieldName唯一及类型均精确对应8项；三IMAGE+prompt STRING、比例LIST确含9:16，duration FLOAT范围覆盖5/6/8且step兼容，尺寸INT范围覆盖产品允许尺寸且step32兼容。若现通用协议响应使用fieldData字符串/对象，按该明确结构解析；证据JSON的typeData是01脱敏提取字段，不得假装它是认证原响应。测试可据取证结构构造合成原fieldData。缺字段/不匹配/不支持的格式返回false，不宽泛接受任意200响应。不校验字段默认示例图值，也不保存它们。

校验器只判断给定schema匹配，不能证明认证成功、账号权益、输出节点、真实尺寸、真实费用或商业许可；application不自动启用、选择账户或提交任务。本批不增加环境变量、不改capabilities。

## 验证

用现有tsx/node test，只运行新测试，无真实联网/环境读取。覆盖精确8绑定/不可变、无motion、稳定摘要/账号变化、每个已知字段类型/缺失/重复/额外节点/错误LIST与数值范围/step/畸形JSON、允许duration/尺寸边界与非法值、重复三图引用/不变序/输入对象不被修改。至少一个实际模拟raw schema正例和两个字段组合负例，不能只比生成对象常量。

保存本卡新文件SHA、实际测试输出、独立来源规则和未验项。不要安装或执行全仓回归，不改03文件；有重大不确定性先报告给01定位，不盲目重试或扩展实现。报告完成后停止，01审阅并转交03，是否进入正式policy另由最终构建审定。
