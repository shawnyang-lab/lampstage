[已派：01接受阶段1并用D19已验构建器生成唯一私审ZIP]

## 01固定输入（2026-10-26）

- 输出目录：`.codex-tmp/customer-expert-assembly/v1/builds/lampstage-creative-expert-0.12.1-vrd-dev.1-538601cfe40f9f87/`。
- ZIP：该目录`lampstage-creative-expert-0.12.1-vrd-dev.1.zip`，204786字节，SHA `79feeafaf1106207a8c05e17e5a479ecdacef8adbacde13c921b4e78f7981f98`。
- `FILES.sha256.json` SHA `c6d462084c970563e947aeed464311844e8af87e55fdc7507885bb5f3cfbb815`；`build-report.json` SHA `924542a2be2a5275bfed63c8ec13c3c536e93ef19eb2903fcc8a202a75e45e80`。
- 输入manifest：`workbuddy-expert/integration/customer-vrd-0.12.1-dev.1/manifest.json`，SHA `538601cfe40f9f875e06db27dd0a87cac96e4497e8d55983e1def1d8b3ed03a1`；同目录source-provenance SHA `b128616ed22601a59d9f35647091984e55bd8e34db5dda33a2a8796dc08dc66e`。
- builder SHA `1bd391ea79810a98363ac7a28f42e71536ed34d85358f952fb852fc4e351c02e`，C07-R2/D19已限定接受。
- 作者报告`tasks/reports/coordination-20261025/A02d-2-stage1-customer-expert-assembly.md`，SHA `7dae7fad8046ac3a50b4be056dbd8ed4437180debc92bd109498be9d9f2517a9`；证据索引`.codex-tmp/customer-expert-assembly/v1/evidence-manifest.json` SHA `6e0f8ba434d8c0ce36fd6dff1bd1b7ff7a2b607b1ef53391dc2b34d59f2c460c`。
- 01独立身份核对：`.codex-tmp/customer-expert-preflight/main-stage1-audit.json`。当前53 payload均pending，仅private_review/non_distributable，不能转为商业分发批准。

# D18：唯一客户私审包独立复验

执行者仅审01随后指定的唯一ZIP、输入manifest、来源证据及构建报告；未填SHA之前不运行包。新证据写`.codex-tmp/round14-D18`，报告`tasks/reports/coordination-20261025/D18-customer-package-review.md`。不改E/S/staging/构建器/旧ZIP/作者证据，不安装宿主依赖、不访问生产/真实凭据、不付费、不操作WorkBuddy、不commit/push。

## 精确工件与来源

- 实际复算ZIP、输入manifest、文件清单、构建报告SHA；ZIP路径严格位于唯一专家顶层目录，无重复/越界/大小写冲突/链接条目。每个payload字节与清单一一相符，除明确生成的CUSTOMER_PACKAGE.manifest.json外不增漏。
- version/name与plugin、文件名、manifest一致；用途private_review、non_distributable=true、distribution_authorized=false，pending来源保持pending。逐项核来源记录存在且摘要一致，尤其core由旧实现抽取的来源链不能被新名字抹去。来源证据侧挂，不应不加选择装入客户负载。
- 确认原3JS、本次保留2商品技能与新PNG/SVG字节对照已接受静态映射；不覆盖旧0.12.0发布，不捆绑未知Node/Python/FFmpeg/Pillow二进制。旧头像、研究入口、tests、个人配置、临时素材、fixture/bootstrap不混入包。合法许可通知不得为零命中而删。

## 入口及可达依赖

- plugin声明的agent/6 skills/头像/.mcp.json全部真实可达；Markdown本地链接与文档引用的命令脚本实际在包中。新增五工作流没有draft_pending_integration/计划占位或引用未打包研究文档。
- 3连接分别核：保留远程图片/人物的真实能力边界；local upload仍为--local-upload-only，原3JS不回退；客户视频stdio精确入口、相邻Python及完整27py闭包。没有未知宿主过滤配置、新环境字段或个人配置搜索。
- 在新独占解包目录执行静态导入图和实际隔离imports，不从移动S或宿主研究目录补依赖；对条件/动态/CLI数据文件和外部命令做具体核查，不拿AST无命中当全部可达性证明。Pillow可选、FFmpeg/ffprobe外置条件明确。
- 实际Node→包内Python标准stdio初始化、14工具、严格schema/读写属性、无Key固定错误、EOF退出，stdout不混诊断/秘密。不得将解包测试说成WorkBuddy发现/原生表单实测。

## 工作流真实性与回归

- 核作者在最终staging/包路径执行的参考与原创实际FakeServer完整本地链证据：调用模块必须来自本候选，合成媒体真实SHA/解码、审核/EDL/交付及旧回执修补均对应v2或之后明确批准的源。只需独立补包路径/声明/导入或证据不足的边界，不机械重跑已接受广套件。
- 预算授权CLI真实命令可达，明确本地授权文件SHA与customer/platform_credits，未授权拒绝，没有第15工具或继承研究预算。文档MCP参数与实际schema一致，同片库宿主材料/补查/新子版本步骤可执行，不把库命中称模型已重分析。
- 新视频只用客户单次工具；历史整片创建/prepare/render/assemble不得做新工作或失败回退。远程可能仍发现旧名称，不能虚称旧工具不存在。旧ID恢复按已支持范围处理，不自动新POST。
- 部分退款已知形状不支持，unknown/unavailable/stale保持待核；fresh duplicate中断补结算语义与D17固定v2一致。视觉/音频/版权/账号/模型质量与合成门禁分开，未发生真实调用或商业接受。
- 图片2K、1–6参考/1–4输出、人物版本及本地上传保留能力的必要回归证据实际对应3JS；远程未验证上线不得从本地脚本推出。

报告每个实证缺陷的固定工件、最小输入/实际输出与副作用；区分产品缺陷、测试runner错误和未证实疑点。若没有可操作缺陷，写限定包接受建议与剩余宿主/生产/来源限制，不能顺便批准分发或宣布整项长任务完成。01负责最终接受及填手动交接表。
