[01限定本机准备范围；不等于最终业务构建已通过]
# 正式Linux验证的隔离依赖准备

用户持续长任务要求正式构建核验。01已启动现有Docker Desktop，只读确认server29.1.3、Linux x86_64，本地缺node:22-bookworm-slim。本批明确允许准备该官方基础镜像，记录解析digest；不安装/升级宿主软件、现有项目依赖、WorkBuddy或生产环境。此前批次未审定时的“不得安装”继续约束那些执行卡，本批仅补足隔离镜像材料范围。

当前动作仅docker pull node:22-bookworm-slim，写新`.codex-tmp/formal-image-prep`日志和状态，不启业务容器、不挂载主目录/真实.env/密钥/Docker socket、不运行compose/worker、不改lock/tag版本、不push/prune或删除其他镜像。下载失败如实留证，不换不明镜像源或关闭TLS。

待B04/R2最终代码、正式policy/stage及D10工具验收完成，01另定唯一新构建tag/精确上下文才允许Dockerfile.formal内的apt和npm ci。依赖源限定官方基础镜像、Debian公开源、现有lock列明的npm公开包与Prisma官方引擎，不传npm token/build secrets，不访问供应商生成服务。所有安装只在本批镜像层，不改宿主node_modules或工具版本。

实际联网准备与后续无外网启动/行为验证分别记录，不再假定缺缓存机器能完成全程离线构建。若要离线复核，使用已记录镜像/安装缓存；任何未执行的构建、每层检查、Next产物或启动项仍标未验。不得将工具绿灯、基础镜像下载成功或模拟片段写成正式产品通过。

## 实际准备结果

本次官方docker pull退出1，Docker Hub registry HEAD请求EOF，证据base-pull.log/base-pull-result.json。随后的只读诊断仅输出代理是否配置（HTTP/HTTPS均configured，不读取或输出代理地址/密码）；宿主未认证curl HEAD同一官方/v2/端点也在TLS握手失败。没有关闭TLS、改代理/镜像源或换工具搬运镜像，没有安装依赖/创建业务容器。当前不能声称已取得基础镜像，后续实际Linux构建等待网络材料条件；其余源码/离线开发与复验继续。

2026-10-26 00:04（Asia/Shanghai），01再次对同一官方/v2/端点作一次无认证HEAD诊断，TLS成功且返回401与公开registry认证挑战，curl退出0。此状态变化与先前TLS失败不同，不是Key有效性验证；没有改代理/配置/证书。01据此允许再尝试一次同官方node:22-bookworm-slim拉取，使用新retry-02日志，不覆盖首次失败、不改来源。仅基础镜像准备范围；业务Docker构建仍须下一张精确上下文卡。
