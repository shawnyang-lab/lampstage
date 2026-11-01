[待验收]

最终04已按本卡执行并由01接受，精确结果见[最终实证](reports/coordination-20261025/B10-final-runtime-acceptance-20261026.md)。下方保留逐阶段授权及历史规格，不把早期pending当当前状态。

# B10：候选镜像隔离启动验收

01批准限定执行，依据用户允许未上线网站直接测试及原长任务正式运行证据要求。依赖B07第二次完整构建、逐层检查和installed校验通过；未通过不运行候选Web/worker。

只使用B07实际精确镜像ID和服务器既有postgres:16-alpine精确镜像ID。不拉新镜像、不装宿主依赖。建立唯一internal Docker网络、无published ports、无宿主挂载、无Docker socket；新Postgres数据使用一次性tmpfs，显式新库及测试用户、仅此隔离网络内trust，不沿用任何真实DATABASE_URL或凭据。用固定候选schema对新库db push --skip-generate，无现有库迁移。所有容器无自动重启，CPU/内存/pids上限。创建对象加本批标签并按记录的精确ID回收。

先单独启动候选Web，检查首页、开发者/帮助、health、capabilities及匿名受保护入口拒绝；健康数据库ready仅证明新合成库连通，不证明真实Key。新文案合同标记、视频关闭状态分别核对。然后停止候选Web释放资源，再启动正式worker入口，VIDEO_WORKER_PAUSED=true、VIDEO_PAID_GENERATION_ENABLED=false且无供应商Key，在新库验证正式前缀心跳、至少20秒更新且video_ready=false、无VideoJob/VideoPermit；优雅停止后核本批心跳清除。顺序运行保证原worker恢复后内存不重叠堆积。

不创建付费或试用生成，不调用供应商；internal网络隔绝外网。保留退出码、有限安全日志、实际image/container/network ID和资源限制，所有本批容器及网络结束时清理，原web/worker/db/edge不变。若失败，先诊断，不跳过门禁或改为旧执行器。该证据仅为无付费配置的启动/关闭行为，不声称真实生成可用或已经部署。


## 原规格第5节必需负例补充

沿用 tasks/2026-10-25-formal-build-verification-spec.md 的正式入口要求，B10加入实际镜像中start和video:worker两个npm入口，各测缺失/invalid/legacy-test/legacy-test+NODE_ENV=test共8例。Dockerfile已有formal，缺失例显式清空。所有负例network=none/无发布端口，用仅记录net connect/listen的临时preload观察真实npm入口；必须非0退出、无网络连接/监听尝试、无残留TCPsocket。测试不替代源码/图的导入前顺序证明。另真实启动无DB Web，health必须503/degraded、数据库unavailable，不能伪报ready。均只使用本批容器临时层，不改候选镜像。

有DB worker还启用原本的原创mode选择但不开生成，核参考/原创两个正式前缀的心跳和至少20秒更新、ready均false及优雅停止后全清。迁移前核current_database为新测试库且public表数0。停止前须running，退出只接受0/143，拒绝OOM/137/异常1；日志写盘失败不阻止回收。create返回超时按预留精确名称+owner label+image复查登记，只处理本批对象。


## 01调度补充：断网入口先行

已真实接受精确03构建/installed及依赖树，层审目前只因Prisma生成缓存归类待证而暂停。01允许将B10拆为两个唯一目录/前缀：entrypoints阶段仅network=none的8个模式负例及无DB Web降级，可与静态归档审查并行；不新建网络/数据库、不加载真实配置或凭据。database阶段仍须完整层审通过后才运行，使用另一新目录/前缀，避免重复已通过负例。所有结果按实际阶段分别验收，不能用先行阶段顶替完整B10。


## 已观测npm停止语义

entrypoints首轮8负例和无DB503均通过，但测试控制器过窄的0/143退出预期将npm收到SIGTERM映射的exit1判为失败。真实容器日志明确npm error signal SIGTERM，非OOM/非137，停止命令exit0。01限定接受exit1仅当停止前已确认running、收到本次SIGTERM的明确npm日志且30秒内已终结；任意exit1仍拒绝。保留原轮failed证据，八个已通过负例不重跑；另设degraded唯一目录只复验无DB和这一停止语义。worker仍必须在同样停止后删除两条自身心跳，不用npm退出码替代业务清理。


## 04最终同镜像复验

最终候选为context-03/e40e1303…db3e4，image index452befff29e0bab160d1aa6c99f0a2408841f26d13d4c7e3072fad9a9c3abbd2；03旧镜像B10心跳残留不能接受，单独诊断green也不替代最终。04接受完整层检查和installed/依赖后，用唯一`/var/tmp/lampstage-b10-runtime-20261026-03-final`与同前缀运行all：8明确模式拒绝、无DB503、有DB6GET、双mode20秒心跳、视频付费关闭、停止后heartbeat_count=0、新DB优雅停止与精确对象回收。新增实际隔离元数据、internal属性/tmpfs目标校验，确保不是仅看命令参数。最终使用正常npm入口，无overlay修改或测试transport注入。

## 最终执行记录（2026-10-26）

实际最终证据及身份、恢复/回收、失败保留、已知限制见上述最终报告。候选未部署，53来源仍pending，真实宿主及付费效果未验，依赖安全告警保留。未触碰Hypit受限源码，未安装宿主依赖或修改真实数据库。无需用户追加批准本轮已授权测试。
