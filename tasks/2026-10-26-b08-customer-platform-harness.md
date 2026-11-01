[执行中]
# B08：客户适配器的隔离平台联调夹具

03在B06报告交付后执行；B06 CDN TLS阻塞保留，不再重试镜像、不改网络。为长任务客户专家与平台离线联调准备一套可复用的本机夹具，避免后续仅用手写FakeServer JSON证明跨语言合同。只写.codex-tmp/customer-platform-harness和报告B08-customer-platform-harness.md，平台源码/已有测试/配置和S/E均不修改。

使用01已接受的D09-R2固定源（.codex-tmp/round08-review/D09-R2，367项manifest）及匹配18项生成Prisma客户端依赖；先检查真实闭包，只允许既有第三方依赖，缺第一方文件时报告01核SHA补到新的harness/source，不从移动源静默兜底。现有测试helper可只读复制并记录SHA；不导入受限旧执行器/vendor。无需重跑原B04/D09宽套件。

在127.0.0.1随机端口提供明确有限的HTTP路由供后续Python客户适配器测试。尽可能直接调用真实usage、preview/create/read/find/reconcile/output路由与服务、公开投影、账本；若路由宿主边界必须适配，明确哪些真实实现、哪些synthetic，不用手写回执代替真实callView/projectVideoReceipt。上传可用明确测试适配，但素材要真实合成PNG/MP4、真实SHA/解码/归属校验；本地storage和上游生成transport使用严格fake、外网请求拒绝，不读取真实R2或供应商配置。

仅用已安装PostgreSQL二进制新建一次性合成库、既有DDL/迁移内容；不连接既有DATABASE_URL，不在日志或命令输出中暴露连接串/测试密钥。注入合成标准账户A及另一账户B、同主体两Key、固定Token额度、合成资产/worker就绪记录。尽量保留真实API-key认证及usage的connection_context；若无法则清楚标auth synthetic而不能称真实连接。仅在夹具进程设置离线假供应商与对应就绪/启用字段，真实生成依然不可能发出。Node/Python子进程最小环境，禁止加载.env、个人配置或真实Key。

提供受控父进程启动/停止与fixture控制的程序API或stdio控制通道，不开放可远程操控的测试管理HTTP端点。后续父进程可设置一次受理后断连/处理中/完成/退款/账户切换等合成场景，所有变化落到本次隔离库。一次调用从实际合同解析/预检、受理事务、原ID恢复、真实ledger/receipt到本地合成输出形成记录，fake上游调用计数明确。先用Node自检参考v1/原创v2各一条、重复原ID不重复扣款、跨账户拒绝、回执/实际输出SHA一致以及进程关闭。不要在客户适配尚未完成时声称Python/WorkBuddy联调通过。

最终交可供02/01调用的启动接口、端点与合成账号注入方式（秘密不写报告）、状态控制方式、输出计数/源码SHA/实际自检日志、当前不支持的边界、清理方法。结束关闭本次监听及PG进程；仅清理验证在自有唯一目录内的临时数据，不动他人进程、镜像或文件。无需宿主新安装、Docker/Next开发服务器、生产或付费操作。若真实依赖无法在现有条件闭合，交具体差距与最小适配，不自行改业务接口。

## 01核定的固定闭包补充

03首轮发现D09-R2未包含usage路由。01已直接读实际路由，并核当前源与已验B05 stage内字节相同。允许仅从`.codex-tmp/round08-B05/context-02/formal-input/apps/web/app/api/v1/account/usage/route.ts`复制此一文件到harness/source，SHA为92977dfc4b2d3ff5dd9c8bb650b0fd42ce1c009181f9910636950e9cd52c4743；B05 manifest SHA仍fde69e9fa46ee97fe3471371fcf7fa0be0f8ef8f232471939b566b16fcde8742。保留D09-R2原清单不变，在harness补充清单登记来源；不以此授权其他移动源兜底。connection-context及其余依赖优先用D09-R2既有固定项，仍缺则精确列出。

## 01交付前完整性补充：真实上传入口

01已读当前api/guard/server/selftest。预置素材可以覆盖平台合同，但后续Python工具必须上传它实际生成的guide/图片；不能只返回预置ID导致真实文件SHA与平台记录不一致。因此交付夹具还须提供 `/api/v1/assets` 与 `/api/v1/video-assets` multipart入口。优先直接复用真实路由，仍只写本夹具；不改业务源。

01已全文读两路由并复核B05固定stage与当前源一致，允许从该固定stage追加复制：

- `apps/web/app/api/v1/assets/route.ts`，SHA `0f1c9c622a1e03b13dfe55b089b67bb192691ab9d78303ae4b7f3f7d3689f30e`。
- `apps/web/app/api/v1/video-assets/route.ts`，SHA `136fdc2ff81cc82c12727e9c8bddbb93437ec911554b3ec5a87e9951709d4118`。

其余依赖仅用D09-R2已固定source；image-content和image-upload-http在D09-R2 manifest中，如当前harness闭包未选可按原SHA增补。继续登记来源并保持既有选入文件字节不变。临时Request/loopback适配明确为测试边界，真实鉴权、上传解析/解码、SHA、归属、存储和后续preview应复用固定实现；若出现表外真实缺项再精确报01。

父进程API可有限扩充formData/body选项或由withCredential受控内存callback执行multipart请求，不输出测试Key。增加最少实际上传检查：不同本地PNG及实际guide MP4上传→响应SHA等于发送字节→对应新ID可用于实际preview，跨账户拒绝继续成立。保留本轮既有业务/生命周期成功证据；最终报告明确是loopback HTTP及fake上游，不宣称TLS/生产上传/宿主已验。
