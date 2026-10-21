# 角色库与图片内容登记发布记录

**已于2026-10-16 09:40:25 CST上线并完成线上验收。** 角色库与模板库独立，旧图片按账户内原始文件SHA256登记共享内容；没有创建客户人物、模板或反馈，也没有提交生成、review或assemble。

## 实际发布与维护时间

- 发布标识：`20261016-character-library-01`；精确增量38文件，19更新、19新增、0删除。291项未改生产路径保留原哈希或已删除状态。
- 窗口外构建：09:31:45–09:33:19 CST，退出0；原web/worker在构建期间保持运行。
- 维护开始：**09:38:39.829 CST**；09:38:40公网503确认；先停旧web、再次确认无在途任务，再停旧worker。
- 迁移完成：09:39:15.262 CST。登记、对象和旧字段核对完成：09:39:31.845 CST。
- 新服务内部验收完成：09:40:08.744 CST；此时公网仍503。
- 恢复流量：**09:40:25.849 CST**。从启用维护操作至全部公开页面确认200共 **106.020秒**。
- 认证复核：首轮09:41:44；旧交付独立复查09:43:15通过。

## 镜像、源码和静态Logo

新web与worker共同使用镜像：`sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`。

新web容器：`1e81f33a30fc8c4ce5f08bab981a418734c2ed464168da96878d378955bcc797`；新worker：`cc903ebe432c892b06d3d6ebecce4cbbf50aaa28d13ac9878acd49c8850fc962`。两者运行、重启计数0。DB和edge容器ID不变；edge仅在窗口首尾切换Caddy内存配置，原挂载Caddyfile字节不变。`VIDEO_WORKER_PAUSED=false`、`VIDEO_PAID_GENERATION_ENABLED=true`保持原值。

两个镜像分别逐项核对327条应用路径（含已删除文件断言），0不匹配；全部38个增量文件与批准包相同。静态字标SVG通过生产文件、镜像与外网下载核对，SHA256保持 `09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。账户页现行JS包已包含角色库、角色素材接口和版本绑定字段。

批准包109641字节，SHA256 `133017f81845a9b782a6d719588eff11a91d5465d1c29e50fda3605c94d35334`；[冻结manifest](2026-10-16-character-library.manifest.json)保持批准时内容，没有用整仓覆盖生产。

## 备份、迁移与旧图登记

在503、两旧服务停止及空闲检查后生成一致性custom数据库备份：119101字节，SHA256 `2ff660bf16d820e59ac118e2bd951041cb4f7fa72ef2bdb8460687ab2367a0a3`。在无网络、无对外端口的独立PostgreSQL中完整恢复，22张表的行数逐项与冻结快照一致；私有异地备份通过认证HEAD和完整GET，字节数、元数据SHA、读回SHA三者相同。仅移除本次临时恢复验证容器与其临时卷，未清理历史媒体、备份或镜像。

新增迁移 `20261016010000_character_library` 已完成，12项迁移均finished且无rolled_back。使用同一个新镜像执行真实脚本 `apps/web/scripts/backfill-image-content.ts`：

| 阶段 | 扫描资产 | 账户内不同原图 | 新关联 | 新内容 | 未关联 | 失败 |
| --- | --- | --- | --- | --- | --- | --- |
| 首次dry-run | 19 | 18 | 0 | 0 | 19 | 0 |
| 显式apply | 19 | 18 | 19 | 18 | 0 | 0 |
| 二次dry-run | 19 | 18 | 0 | 0 | 0 | 0 |

每次读取15,099,997字节。三次报告整体摘要一致。apply的index_complete/complete为true；二次dry-run的index_complete为true，complete按只读模式契约为false。1条重复记录继续保留原ID、URL和商品字段。

旧UploadedAsset除新增关联列外的全部字段，以及15个VideoJob、2个GenerationJob、7个VideoPermit、模板/版本/反馈数据整体摘要前后相同；0跨账户关联。人物/版本/人物图/保存凭据/任务绑定/模板绑定均为0，角色库仍为空。

媒体对象前后按key、字节数、ETag、LastModified整体摘要核对一致：公开图片桶25对象、17,722,087字节；私有媒体106对象、268,863,689字节（排除数据库备份前缀）。登记路径没有对象PUT/COPY/DELETE；本次另新增一份上述私有数据库备份。

## 线上验收

- 新web内部健康与公开健康均ready；新worker心跳晚于此次切换开始，随后持续更新，image/video/sixref三项均ready，容器仍运行。
- 在解除503之前内部预检首页、账户页、开发者页、帮助页、健康及capabilities；随后公网全部200，外部独立检查也通过。解除503后的任何失败均配置为立即恢复503，本次未触发。
- 运行镜像工具定义26项；主协调通过既有账户连接独立认证验证MCP tools/list为26，包含新增人物工具；REST和MCP人物/素材只读调用均200。认证测试没有使用公共health代替。
- 人物库0、素材19且原图SHA均有效、模板列表0。当前新视频仍为review、3段0accepted、无output；没有接受失败候选或新增生成。
- 旧completed交付首轮并发探测遇到一次20秒network_or_timeout，无HTTP错误响应；保留首次失败记录。仅对此项独立复查一次，**200、436毫秒**，完整output/hash有效，3/3分段accepted，2份人物原图SHA有效，旧成片仍720×1280、30fps、489帧、16.3秒。没有据此推断超时根因，也未重启服务或修改任务。
- 09:44操作核对web/worker重启0，日志指定uncaught/unhandled/fatal/Prisma错误及心跳失败标记均0；这不是所有潜在错误均不存在的保证。任务和许可数未增加，租约0，7个许可均released。

## 资源实测

每秒采样，数值为**观察到的峰值/最低值**，不冒称连续监测的绝对峰值。构建记录包含开始、结束样本。

| 阶段 | 样本数 | 最高df占用 | 最少磁盘可用 | 最低MemAvailable |
| --- | --- | --- | --- | --- |
| 窗口外构建 | 96 | 81% | 10.80 GiB | 881 MiB |
| 维护窗口 | 106 | 81% | 10.75 GiB | 2058 MiB |

进入构建时已触发80%提醒；全程最高81%，未触及90%或低于5GiB停止线。09:44时可用磁盘 10.80 GiB、MemAvailable 2.62 GiB，无swap。没有扩容或清理历史资源。

## 回滚与证据

生产受限目录 `/srv/lampstage/releases/20261016-character-library-01` 保存19个旧源码的已核验归档、19个新增路径清单、受限配置备份、两个独立旧镜像标签、release/rollback配置、构建及维护资源记录、数据库备份/恢复/异地校验、三份登记报告及内部验收。未执行回滚。

- 旧web：`sha256:a81785c9bc2d151b2e14411b6f52a15e0cccecbc4740a4695f837acdcdb6e201`，标签 `lampstage-web:rollback-20261016-character-library-01-web`。
- 旧worker：`sha256:d51d9c28c375a68038debbeb1ff67ec2aa106e33cbc11e6ec481c9fda43c5aca`，标签 `lampstage-web:rollback-20261016-character-library-01-worker`。

回滚必须保留加法DDL、登记结果和历史对象；出现新的角色绑定任务/模板时，回滚脚本会阻止旧worker直接接管。不得以旧数据库覆盖现有写入。

本地聚合验收：[验证JSON](2026-10-16-character-library-verification.json)。原始只读认证回执位于 `.codex-tmp/coordinator-character-live-readonly.json` 和 `.codex-tmp/coordinator-prior-delivery-recheck.json`；保留首轮超时和成功复查。部署脚本及逐阶段收据在 `.codex-tmp/character-library-release-20261016/`。没有将凭证或签名媒体URL写入本报告或发布包。

另有[新视频输入诊断](2026-10-16-new-video-replication-diagnosis.md)：未发现旧素材直接复用证据，当前App说明要求场景首帧而本次三图缺少。通用提示词的停顿冲突已随本次修正；首帧与新成片视觉效果尚未通过新增生成验证。
