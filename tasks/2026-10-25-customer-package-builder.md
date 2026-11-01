[实施卡：01发送后04执行；仅独立构建工具]
# C07：客户专家候选的显式清单构建器

C06源码已冻结，01另行独立复验。04现在可实施不与02/03冲突的纯本地构建工具，服务长任务L4。新增workbuddy-expert/build_vrd_customer.py、validation/test_vrd_customer_build.py、integration/vrd-customer-manifest.schema.json、integration/README-vrd-customer-build.md；不修改现有package_expert.py/validate_expert_release.py、E源目录、旧releases/ZIP、Skill或平台。不得实际构建当前客户候选，当前合同/来源尚未全部冻结。用合成临时文件验证工具可用。

## 工具合同

CLI显式--manifest、--source-root、--output-dir，清单含schema=lampstage-customer-package@1、固定plugin name/version、purpose=private_review|customer_distribution、files列表。每项source/target相对路径、source_sha256、target_sha256、origin_type(first_party|third_party|generated)、provenance_references、clearance(approved|pending|excluded)。只支持字节原样复制，实际转换由后续02明确写目标源文件后重新记SHA，不用构建期隐藏替换字符串。所有源/目标必须与清单哈希一致；source与target摘要在本版应相等。

仅精确allowlist复制，禁止rglob自动入包。拒绝重复源/目标、大小写碰撞、绝对路径/..穿越、Windows设备名/ADS、symlink/reparse出界或非普通文件，拒绝env/凭据文件/缓存/旧研究provider及受限vendor路径。保留合法THIRD_PARTY_NOTICES，不做简单品牌词删除。输出根不得位于源根之内，不覆盖任何已有目标；确定的临时目录必须在指定输出根内，原子发布结果。失败不留下看似完整候选，既有输出字节不变，不清理其他目录。

打包ZIP顶层目录必须等于name。清单必须覆盖真实.codebuddy-plugin/plugin.json、.mcp.json以及其中实际静态引用的本地agent/skill/connector脚本/头像；核对name/version，外链不是本地资源。只做可证明的声明/静态入口核对，动态依赖不猜；为后续导入图审查留明确additional_review_required字段。不执行包内任何脚本、不启动网络、不要求凭据。只允许既有占位凭据声明，不回显配置正文；若检测到疑似实际Authorization/token值，固定错误阻断，不打印值。

customer_distribution要求全部included条目clearance=approved且有具体provenance_references；pending/excluded均拒绝。private_review允许pending但不允许excluded，生成明确non_distributable=true、pending路径及原因清单；不能把它当商用放行。工具只能核清单和证据文件存在/摘要，不能自动证明版权或审批者权利，不以任意填approved替代01后续审阅。provenance_references用清单内可解析相对记录路径和sha256；不把个人全路径/秘密带进包。审核资料仅写旁置build-report，不默认塞进专家负载。

输出唯一新目录，包含ZIP、FILES.sha256.json、build-report.json及zip.sha256；报告记录输入清单哈希、每项来源/目标字节摘要、机械门禁结果、purpose/non_distributable和未验证项。ZIP只包含files的目标及独立固定必要manifest，不带构建机配置。版本由输入明确提供，不自动猜最新版本或覆盖0.12.0。

## 验证

实际标准库unittest：最小合法private_review合成包、approved分发包、pending分发拒绝、excluded拒绝、哈希错/缺文件/重复/路径穿越/大小写冲突/已有输出/漏connector资源/元数据版本不符；ZIP条目、内容、哈希、禁止自动打包未列额外文件。可用平台链接能力时验证真实symlink/junction，不可用则明确skip。构建器使用同一次已核读取字节入ZIP，防止校验后重新读变化源；以可控读边界见证验证。不得读取真实.env、Key或候选脚本执行。禁止依赖安装、真实服务、WorkBuddy、commit/push。

报告C07-customer-package-builder.md和.codex-tmp/customer-package-builder证据，精确四文件基线/增量/测试/哈希。如实际plugin声明字段不清，仅只读E的非秘密结构和既有验证器定位，报01最小接口决策，不扩展整包重写。完成工具交付后停止，实际专家合流/来源批准与新版本候选另卡由01安排。
