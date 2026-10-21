# 图片多参考修复：冻结候选

**本文件保留冻结候选时的清单与哈希。该固定包后续已获批准，并于13:11:26完成上线验收，见[实际发布记录](2026-10-16-image-multi-reference.md)。** 唯一批准源为 `.codex-tmp/multi-image-approved-source.json`；没有引入dirty工作树中的其他文件。

| 文件 | 字节数 | SHA256 |
| --- | --- | --- |
| `20261016-image-multi-reference-01.tar.gz` | 58,888 | `068f47d31acf1f3585aba6e01aaa818c424ea1afbc6d44b5dd1b1df61b85ccf7` |
| `manifest.json` | 44,118 | `e5cb732d8d8b2eb53cc9e3095c2c7f75fae8694c2fcdca5715a2e4a528e15d4f` |
| 批准源清单 | 1,896 | `f42a42a5c93d646b857e8e970503d5e66e533581376e93e836049b7a5f662499` |

包路径：`.codex-tmp/image-multi-reference-release-20261016/20261016-image-multi-reference-01.tar.gz`。

manifest路径：`.codex-tmp/image-multi-reference-release-20261016/manifest.json`；[文档副本](2026-10-16-image-multi-reference.manifest.json)字节一致。

## 已完成的包核验

- tar严格14成员：13个批准应用路径加manifest；11更新、2新增、0删除，无其他文件。
- 每个成员的路径、字节数、SHA256均核对，13个目标哈希逐项匹配唯一批准清单；冻结结束时也与工作文件一致。
- 基于生产 `20261016-header-session-01` 的331项基线：保留320项，更新后合计333项断言。生产11个旧文件before哈希来自12:56只读核验，2个新增路径当时确认不存在。
- 刚上线的header/session 7路径及静态Logo均保留。人物库、schema、依赖、环境配置、worker代码不在增量包中。
- 固定当前web旧镜像 `sha256:3c53d4a76e31cc4e1fbd6ce41568db67de18365ff670dc86284d4fa2aaf96cfe` 为发布基线；worker保持 `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`、容器 `cc903ebe432c892b06d3d6ebecce4cbbf50aaa28d13ac9878acd49c8850fc962`、重启计数0。

核验明细：[包验证JSON](2026-10-16-image-multi-reference-package-verification.json)。本地payload副本和冻结脚本保存在上述候选目录。

## 接受证据与后续边界

主协调确认59项focused测试、真实隔离PostgreSQL假上游端到端测试、typecheck与完整build通过，独立代码审查无P1/P2。端到端覆盖Nano四图×两输出及扣2额度、真实v1 POST/GET的GPT四个image[]、匿名/越权拒绝、不合法引用无任务/扣费/上游副作用，以及全失败恰2次调用并全额退款。详见[实现记录](../implementation/2026-10-16-multi-image-references.md)。

worker兼容只读审查支持仅更新web；保持worker不动。生产构建前及切换前均须重新确认没有在途GenerationJob，视频租约为空不能替代图片检查。资源停止线仍为磁盘使用率达到90%或可用低于5 GiB。

应用6图上限与真实上游能力分开记录；OpenLux别名的四图/六图实际接收效果未通过付费生成验证。本轮不为发布验证发起生成请求。旧图片非标准MIME的条件性风险见[只读预检](2026-10-16-image-multi-reference-readonly-preflight.md)。

主协调已独立核验并明确放行，执行过程未更改本包。未来若源文件变更，须重新冻结核对，不沿用本包的批准。
