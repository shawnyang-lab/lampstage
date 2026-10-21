# 图片多参考输入

**已于2026-10-16 13:11:26 CST上线，13:12:20主协调外部复核通过。** 60项后端测试（含真实隔离数据库）、类型检查、完整生产构建及独立代码复核通过。Expert 0.8.0 已打包并核验，需用户重新导入；未改动已安装缓存。

## 行为

图片 API 的 `reference_assets` 现在接收 1–6 张有序参考图。每项明确 `asset_id`、`role`、`label`；人物库图片可固定 `character_version_id` 与 `image_index`。例如妈妈、宝宝、产品、场景分别占四个位置，模型会在每次输出请求中收到完整四图，不需要先拼成一张。

`image_count` 独立表示输出张数（1–4）。显式多参考请求必须提供它和 `custom_prompt`，不能混用旧 `asset_id`/`uploaded_asset_id` 或灯具模板参数。旧单图、产品档案和模板流程保留；旧 GPT 档案路径仍仅使用商品参考。现阶段两模型的输出比例仍只开放 `1_1`。

新提示词按 Image 1、Image 2 等逐张列出用途，不默认把第一张当作商品，也不自动加入灯具与房间约束。API Key 入口、网页登录入口、远端 MCP 与本地桥接使用一致的输入含义。

## 数据与调用

创建任务和扣费前，逐一验证图片归属、受控原图地址、实际可解码字节、内容哈希和人物版本对应关系。重复素材或不同素材 ID 指向相同文件都明确拒绝。随后持有账号锁再次核对归属和归档状态，再创建任务并扣费。传给模型的是已验证的字节快照，后续不再重新读取参考 URL。

现有 `GenerationJob.metadata` 保存有序清单、原图 SHA-256、人物版本、输入数量及输出数量，无需数据库迁移。任务查询返回这份清单，过滤私有存储地址和字节。数据库的旧单素材字段只作为兼容关联，不决定新列表中的商品角色。

Nano 使用有序 `inlineData`。GPT 单图继续使用 `image`；多图使用兼容协议的重复 `image[]` 文件字段。每次请求只尝试一种编码，不自动重试、降级为首图或换模型。

六张是本应用上限，不是已核实的上游极限。OpenLux 公开通用编辑文档描述图片数组，GPT 多图实现采用标准兼容格式；这些别名的四图、六图实际接收效果尚未付费实测。此前记录仅实测过 Nano 两图和 GPT 一图。协议依据和限制见[上游研究记录](../research/2026-10-16-multi-image-provider-contract.md)。本轮未创建付费生成请求。

## 验证记录

- 51 项图片请求、MCP、人物绑定和原视频/模板工具回归通过，其中包含四份不同输入的真实字节顺序与 multipart 字段检查。
- 8 项视频开关、取消与发送前授权闸门回归通过，确保共享 provider 的旧视频路径不受影响。
- `npm run typecheck` 与完整 `npm run build` 通过。构建仅有已有组件的 React ref/img 提示，无新增编译错误。
- 原生 `review_multi_image_contract` 只读复核未发现新增 P1/P2。既有部分输出成功时的计费语义未在本次调整。
- `RUN_IMAGE_DATABASE_TESTS=1 npx tsx --test scripts/tests/image-references-postgres.test.ts` 通过。隔离 PostgreSQL 中验证实际 Nano 四图×两输出、扣2额度、完整快照；真实 v1 POST/GET 验证 GPT 四个 `image[]` 文件及匿名401/跨账号404；所有不合法参考均无任务、扣费或上游调用副作用；全部上游失败时恰好请求两次并全额退款。使用临时文件、测试账号和假 HTTP，不访问生产或外部网关。
- Expert 0.8 桥接早期70项回归通过；最终图片专项7项通过，主协调独立重跑同样7/7通过。单图与多图工具都强制明确提示词和输出数；对照远端schema完全一致。提交后断线或服务端错误只发送一次，不自动重复付费请求。
- [Expert 0.8.0 安装包](../../workbuddy-expert/releases/lampstage-creative-expert-0.8.0.zip) 共22文件、90921字节，SHA-256 `f6dbe162b9adc1c17b1ed2f274609a9ea1b59d62c3c99ac5d629495e59187ee9`。主协调独立核对CRC、成员集合及每个文件与已测试源码完全相同，凭据占位配置与0.7一致；未写入用户安装缓存。

原生委派实际参数：`implement_multi_image_provider`、`implement_multi_image_mcp`、`test_multi_image_pipeline`、`review_multi_image_contract` 均为 `gpt-6-sol`、`medium`、`fork_turns=none`。主协调负责契约、数据库校验、生成管道、HTTP 路由、最终复核和发布接受；子代理分别拥有独立文件范围或只读权限。

## 发布候选

主协调已批准 `.codex-tmp/multi-image-approved-source.json` 中13路径（11更新、2新增），以已上线的顶栏版本为基线保留320路径，共333项源码断言。冻结包为 `.codex-tmp/image-multi-reference-release-20261016/20261016-image-multi-reference-01.tar.gz`，58888字节，SHA-256 `068f47d31acf1f3585aba6e01aaa818c424ea1afbc6d44b5dd1b1df61b85ccf7`。主协调独立检查全部14个归档成员（13文件和manifest）与批准清单一致，并确认顶栏7路径、Logo、旧worker和数据库配置保留。

生产构建13:09:16开始、13:10:46成功；web于13:11:22.305开始切换，13:11:23.606完成重建，13:11:26.611通过首轮验收。当前web镜像为 `sha256:b005929dfad6bcadb70421f192016d82738de800e9949f7993f52f349bd45824`，worker仍为原b0a8镜像和同一容器、重启数0；数据库及入口容器不变。生产333项源码、运行镜像331项文件核对均无偏差。构建和切换前均无在途图片、活跃视频租约或许可；已有任务、素材和人物数量未变化，未回滚或创建业务数据。

主协调13:12:20的独立外部5项检查通过：图片能力目录正确公开6参考/4输出/1:1/双模型及未付费实测边界；匿名图片请求401；会话接口保持private/no-store；账户页10个实际脚本仍包含会话读取与更新逻辑；Logo哈希不变。证据为 `.codex-tmp/coordinator-multi-image-live.json`。线上验证为匿名访问；真实带认证的POST/GET与扣费流程由上述隔离数据库测试验证，未创建生产账号、密钥或付费任务。
