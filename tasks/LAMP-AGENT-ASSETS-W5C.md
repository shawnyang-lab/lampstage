# ASSETS-W5C — 独立图片素材上传服务与有界 multipart

状态：**待统筹验收，已完成并冻结**；最终纯43/43、真实PG12/12、局部strict typecheck退出0，独占PG时段已释放。唯一实施负责人：原图片聊天 `01a144e5-aa97-7cd0-aa6a-fdf67533f32c`。目标是为工作台后续上传入口准备可注入、可隔离验证的完整服务；本批不挂载页面、生产POST或修改旧上传行为。

## 1. 精确授权范围与并行门槛

- 仅新增 `apps/web/lib/agent-assets/**`、`apps/web/scripts/tests/agent-assets-*.test.ts`，维护本任务与 `.codex-tmp/commerce-agent/image/w5c/**`。可以只读导入冻结的纯校验/DTO/存储key函数和类型；禁止运行时导入会默认使用全局DB/env/storage的旧上传模块。
- 全部旧文件冻结：`lib/assets/image-content.ts`、`image-upload-http.ts`、`lib/storage.ts`、`lib/jobs/**`（含旧local/S3 store）、core/session/read/model/ledger/app、routes、工作台、账户/网页/Expert/视频、schema/migrations/client/helper/package/lock。`/api/agent/assets`本批仍只有现有GET；不添加POST，不改app dispatcher/32KiB JSON桥接、不注册生产依赖。
- 初始阶段MODEL-W5B原内核独占schema/client生成与隔离PG，图片侧仅可实施、纯测试及准备PG文件；随后统筹在CONTROL38明确释放本批独占隔离PG与现有generated client局部类型检查，最终已按该授权串行完成。全过程不得generate、改schema或并发跑DB；纯验证与真实PG记录分开。
- 禁止读取真实凭据/env值、使用真实对象存储或外部网络、真实模型生成、既有业务库写入、worker/部署/commit/push。只用已安装Sharp等依赖。最终冻结后由统筹协调全局检查及真实DB验收。

## 2. 兼容事实与公开契约

Agent只读资产来自已有 `ImageContent` + `UploadedAsset.image_content_id`，要求同owner、规范SHA/MIME/尺寸/5MiB以内、可验证的uploads路径。公开 `AssetDTO` 为 `{id,mime,width,height,createdAt,contentPath}`，contentPath固定 `/api/agent/assets/{id}/content`；不返回对象地址、storage key、本地路径、文件名或用户自填metadata。角色/标签/人物版本留给后续run创建，上传不自动推断人物或商品角色。

旧 `uploadImageContent` 有默认全局DB/IO且在DB事务内写对象，旧multipart缺少本批所需的完整停止/字段约束，不直接作为新服务运行时依赖。可依据已验收字段和算法独立实现有界检验，不复制上游外部代码，也不提取/修改旧公共文件。

新工厂/服务必须显式注入同一个Prisma client、不可覆盖上传存储端口和显式storage配置；导入/构造无IO，无env或生产client回退。服务只接收可信session ActorContext及图片bytes/停止信号；owner不能来自multipart/query/文件名。要求 `agent.assets.upload` 权限。未来认证装配负责创建ActorContext，本批只用显式fixture验证。

返回 `{asset: AssetDTO, reused: boolean}`；成功统一200，reused仅表示同owner的资产复用，不泄漏其他用户是否存在同图。相同owner相同原bytes稳定复用一条有效资产，不要求新的Idempotency-Key；本批明确以内容身份恢复POST丢失响应。不同bytes必为不同内容身份，不按文件名合并。旧资料不迁移/回填/修改。

## 3. 图片与请求边界

1. 原始图片1..5MiB；仅静态JPEG/PNG/WebP，真实解码得到MIME/格式/宽高，最大40,000,000像素，拒绝动画、多页、截断及解码warning。不能只信声明MIME/扩展名/metadata；实际完成有界解码。原bytes不转码、不裁切、不改EXIF，SHA-256按原bytes计算。Sharp操作完成后才继续；中止/超时不可把尚在进行的解码Promise当已清理。
2. 文件声明MIME须为JPEG/PNG/WebP（可将image/jpg规范为image/jpeg）且与检测值一致；文件名只用于平台multipart解析，绝不进入DB路径/日志/DTO。零字节、SVG/GIF/AVIF、伪造格式和超像素固定错误。
3. 提供独立 `createAgentAssetUploadHandler`，只处理其明确POST契约、拒绝query；依赖authenticate/permissions、可信固定origin、可选service。先认证、严格Origin匹配和权限，再读取任何body/图片/存储。不能以请求Host/Origin动态决定可信origin，也不接受Bearer key构造session。未配置service对已认证同源请求固定503；无用户401、跨源403。
4. 请求只允许 `multipart/form-data` 的标准boundary，严格一个名为 `file` 的File字段；重复file、多文件、字符串file、未知字段一律拒绝。总body实际流字节上限 `5MiB + 64KiB`，Content-Length只可提前拒绝、不能代替逐chunk计数。先有界收集再用平台formData解析，禁止无上限request.formData或忽略chunked实际长度。
5. 读流有显式总deadline/AbortSignal，必须取消reader、等待其实际pending read结束并释放锁；到期停止无限慢body的读取。注入stream/store的取消与底层操作必须按端口契约最终settle；对取消后永不settle的任意自定义底层不承诺同时保证绝对返回时限和真实drain，禁止race假报完成。大小/内容类型/字段错误分别映射固定400/413/415，中止499、超时504、不可用503、内容冲突409等固定白名单错误；不回显raw异常/body/filename。每响应 `Cache-Control: private, no-store`，不重定向。
6. 处理器自身不信URL参数作为owner，不返回额外调试字段；GET或未知method只能固定405且无上传副作用。不得为了测试放宽现有app JSON桥接或生成路由。

## 4. 存储与注册流程

1. 新上传存储端口显式接收规范key、bytes、检测MIME、signal/deadline；必须完整原子不可覆盖发布，存在同bytes/MIME才可幂等，不同内容冲突。不得把key当URL fetch。canonical新key限定 `uploads/{validatedOwner}/{sha256}.{jpg|png|webp}`，owner限制安全标识，location由明确storage配置生成并用冻结 `originalImageKey` 验证，不能从请求接收任意URL/路径。
2. 本批提供新的真实本地实现 `createLocalAgentUploadStore`（名称可等价）仅支持uploads读写，root必须显式绝对路径且由部署方独占。默认不指向public/cwd、不创建全局root、不读取env。写canonical原图key，读取允许合法同目录历史原图key以支持旧内容复用；拒绝路径穿越、反斜线/编码/设备名、symlink/junction及越界路径。最终对象不可变；先同目录独占临时文件完整写入/fsync/关闭，再原子不可覆盖发布，读回验证真实bytes/格式。
3. 使用BigIntStats比较文件身份；文件增长按真实累计byte上限检查。不能以“先判断不存在再writeFile”或覆盖rename实现不可变性。关闭句柄并只清理自己创建且身份匹配的临时文件，绝不递归删除对象根、既有文件或完整canonical对象。声明Node路径API不能防御有root写权者并发目录替换的边界，不能假称容器级隔离。
4. 读/写/解码必须有界并响应停止；到期后停新动作，实际等待本次Promise/文件句柄结束与安全清理再返回。禁止Promise.race超时后把在途写入遗留给后台。中止若发生在原子发布之后，完整未绑定对象可保留，不作为成功资产；它可能被另一并发上传复用，不按“失败回滚”删除最终对象。
5. 数据库事务外完成图片检验、不可覆盖写入及读取验证；事务内仅User行锁→ImageContent→UploadedAsset写入与CAS检查，禁止外部IO/存储/解码/任意用户callback。已有 `ImageContent(user_id,sha256)` 唯一约束用于账户内内容身份；新服务在User锁内稳定复用同owner、同content、image_url与content.storage_url一致的最早有效资产或创建一条，不能按全站SHA跨账户复用。“有效”至少满足冻结checkedAsset规则，稳定顺序为created_at再id。
6. 已有同owner同SHA的ImageContent可能来自旧上传/登记路径：先在事务外验证该行的安全location、完整metadata及实际对象bytes/hash/真实格式，再在锁内核对同一内容行及其不可变字段仍与被验证快照一致。不得在事务内补对象读取；如果并发首次注册使内容行从无到有或改变，退回事务外有界重读/核验（最多3轮）或返回固定可重试冲突。不能改旧content.storage_url、已有asset metadata或盲目信任存在即安全，也不能因路径不是新canonical就复制/改写旧数据。
7. 新内容在发布和读回成功后才在事务内创建ImageContent及关联UploadedAsset；这两者必须原子，数据库失败不留下半条可见资产。若发布成功但事务未提交/进程中断，允许不可变孤儿对象；同bytes重试验证并复用，不产生重复资产。DB已提交但HTTP响应丢失后，重试返回原asset，不重复对象/资产；reused可变为true。
8. 新UploadedAsset只写既有必需字段和真实宽高/格式/content引用，file_type沿旧格式写扩展名（JPEG为jpg、其他png/webp），ImageContent.mime写标准image/jpeg、image/png或image/webp。background_type固定unknown、quality_warning=null，不给未经验证的背景识别结论，不调用额外模型。不同owner同bytes必须独立content/asset/location，跨owner读取仍由既有read service返回404/零存储读取。
9. 每个写事务在开始、拿User锁之后和最后提交前检查signal/deadline，最多沿用15s maxWait+15s timeout；等待实际事务结束，不能放弃等待后继续写库。最后检查后已进入commit不能承诺可撤回；未知响应由内容重放收敛。只读公开结果复用现有AssetDTO验证，不把私有行直接返回。

## 5. 本批验证与交付

- **现可执行的纯验证**：真实小PNG/JPEG/WebP与错格式/截断/动画/像素边界；multipart正确/重复/未知字段、实际流超限/无Content-Length/中途abort/慢body、认证和Origin先于读取、权限/未装配503、固定错误无敏感回显；新local store真实临时目录不可覆盖/并发同bytes/不同bytes冲突/临时文件清理/路径与链接拒绝/中止后实际句柄关闭。完全不启动PG，不用生产public目录。
- **统筹释放后才执行真实PG**：原helper新建隔离PG与完整migration链，不generate；双client同owner同bytes并发只一content/一有效asset（无既存fixture时），账户隔离；真实storage发布→DB注册→冻结AgentReadService list/content→冻结SessionCompiler现有素材解析（仅离线planner，不生成）贯通，bytes与SHA相符。
- 覆盖已有合法非canonical历史原图路径复用、同SHA不同metadata/污染对象拒绝、发布后DB失败/停止、事务提交后响应丢失重试、在User锁等待时abort导致真实事务回滚、late storage操作清理。使用锁屏障建立竞争，不以固定sleep猜测。数据库/临时root资源在所有实际操作结束后关闭删除，报告清理证据。
- 不在本批启动浏览器/原W4C demo/旧worker，不修改现有生产routes或工作台。后续UI上传及app装配将单独列SPEC；本批handler仅作为可注入函数测试，不声称网站现已能上传。
- 交付精确接口与幂等/中止边界、纯测试与PG分开的命令/通过失败跳过/退出码、实际本地store清理证据，以及本批源码/测试SHA冻结清单。若PG时段未释放，明确仅纯实现待DB，不宣称完成。最终冻结后等统筹验收，不自动推进下一批。

## 6. 纯阶段历史记录（2026-10-17，CONTROL38放行前）

此节保留放行前的纯验证事实。随后统筹已明确放行独占PG与现有client局部类型检查；真实运行结果将另记，不追溯改写本节的未执行事实。

- 新增9个 `lib/agent-assets/*.ts` 文件及5个专项测试文件，其中PG测试仅编写，未执行。图片真实检验、有界固定容量multipart收集、注入式HTTP、immutable uploads本地store和稳定注册服务已实现；没有生产POST/UI/dispatcher装配，没有默认全局db/env/storage依赖。
- 主代理在最终源码后串行执行4个纯测试文件：**43/43通过、0失败/取消/跳过，退出0，duration1860.3434ms**。control4、HTTP12、image16、store11。实际日志 `.codex-tmp/commerce-agent/image/w5c/pure-tests.log`；纯阶段说明与准确命令见 `pure-stage.md`。
- 真实小JPEG/PNG/WebP、原bytes SHA、MIME声明/伪造格式、截断、APNG/动画WebP/MPO/拼接JPEG、progressive JPEG、40M元数据边界、调用方Buffer变异与真实Sharp metadata等待期间中止已覆盖。40M用例仅检验超限header的早期拒绝，不声称完成40M图片全量decode测试。已配置 `failOn:warning` 与warning事件拒绝；本机未找到稳定触发真实Sharp warning事件的夹具，不把普通损坏样本冒称该分支已实测。
- multipart逐chunk按真实byte计数，上限5MiB+64KiB，收集改为一个固定容量Buffer，避免零/一字节chunk数量造成保留对象开销。认证/固定Origin/权限/未配置503先于读取，严格单file File、标准boundary、公开DTO白名单和固定错误均已实测；慢流/abort及取消失败都等待真实pending read/cancel settle后释放reader。
- 本地store真实临时root覆盖同bytes并发、不同bytes/MIME冲突、合法历史原图读取、路径/device/junction拒绝、真实部分写入后停止、发布前lstat在途停止不启动link、已在途原子发布完成后保留完整对象并重试复用，以及close失败固定503。最终本批 `lamp-agent-assets-*` 临时目录遗留0；见 `pure-cleanup.json`。没有启动PG，因此不声称其他专项PG进程/目录为0。
- 独立规格复核和质量复核无未关闭P1/P2。质量发现的2处存储停止/关闭错误传播P2已真实RED复现后修复，另2处PG预备用例失败收尾P2已静态修复复核；后者未以运行测试冒充通过。实际子代理参数与审查边界见 `pure-stage.md`、`reviews.json`。
- 稳定注册事务仅完成实现和静态审查；准备了真实PG父测试+11子用例，包括8路双client内容重放、owner隔离、冻结read/compiler、历史排序、污染对象/meta、确定性CAS无→有与3轮耗尽、DB失败回滚、提交后HTTP丢失恢复、late store drain和真实User锁等待abort。**真实PG、完整migration贯通及所有类型检查均未运行**，必须等统筹另行明确放行；当前不能声称一content/一asset并发或事务回滚已真实验收。
- 纯阶段日志与清理记录保留；CONTROL38在阶段SHA清单生成前放行，最终将以全批清单冻结。独立重算旧W4C49项、W4A24项、W4B14项均0差异。未读业务凭据/业务env、未generate、未访问外部网络/真实对象存储/既有DB、未运行浏览器/worker、未commit/push/deploy、未读取或复制Hypit上游源码。

## 7. 最终交付记录（2026-10-17，待统筹验收）

- CONTROL38放行后只使用原helper新建隔离PG，实际应用完整migration链（含已冻结W5B sidecar表）。真实local store→新注册服务→冻结AgentReadService list/content→冻结SessionCompiler离线素材解析贯通，原bytes/SHA相符；未生成图片或创建run/job/消费。
- 最终纯测试 **43/43，0失败/取消/跳过，退出0，1844.1951ms**（control4、HTTP12、image16、store11）；日志 `final-pure-tests.log`。真实PG **12/12，0失败/取消/跳过，退出0，11321.8829ms**（父测试+11子用例）；日志 `postgres-tests.log`。合计 **55/55**，不把历史RED计为最终失败，也没有跳过PG后报通过。
- 已实际覆盖双client八路同owner/bytes竞争只1content/有效asset与原ID恢复；不同bytes不同身份；不同owner独立location和read越权404/零对象读取；合法历史非canonical同值location原位复用、created_at/id排序；污染metadata/object/非法location拒绝；确定性无→有重验与3轮耗尽409；旧快照变化CAS；发布后DB失败原子回滚、完整孤儿可重试；提交后HTTP丢回执503与同bytes收敛；late store返回实际等待；pg_stat_activity确认User锁等待后abort并真实回滚。
- 新增范围strict typecheck使用现有generated client最终退出0，日志 `scoped-types.log`；没有运行全局typecheck，没有generate。最初3处仅新文件类型推断/测试重载问题已修复，随后局部检查和最终测试通过。
- 全部实际工作结束后先释放门、await在途、await全部DB断连，再验证并删除本次独占root，最后由原helper停止PG。最终实查asset临时root=0、隔离PG目录=0、postgres进程=0；记录 `final-cleanup.json`。不再占用PG时段。
- 质量复核发现5处P2均已修复并复核关闭（2存储、2PG测试收尾、1纯store并发测试收尾），无未关闭P1/P2。最后仅纯store测试的allSettled收尾变化未触及PG源码/测试，已重新跑43纯测试及局部tsc；PG结果仍对应当前业务源码及PG测试。
- 主代理重算旧清单：W4C49、W4A24、W4B14、W5B11、既有generated client27文件均0差异，见 `prior-freezes.json`。本批9源文件+5测试、任务/文档/日志/清理证据SHA-256清单为 `freeze-manifest.json`，逐项复算为 `freeze-verification.json`。完整交付说明 `delivery.md`；历史纯阶段记录保留并明确标注CONTROL38之前，不代替最终结论。
- 已冻结并等待统筹实际抽查及联合全局typecheck；未挂载生产POST/上传UI/app依赖，未修改旧schema/migrations/helper/package/业务代码，不自动推进下一批。真实Sharp warning夹具、Node root并发替换和commit未知边界均按交付文档如实说明。
