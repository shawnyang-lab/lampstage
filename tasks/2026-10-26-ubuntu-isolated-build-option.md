# 现有WSL Ubuntu内的独立构建方案（未授权安装、未执行）

用途：完成B07已固定正式上下文的Linux镜像构建/逐层/installed验收，后续再按独立启动范围核web/worker。不把Windows Docker Desktop修复设为前置，不操作生产或WorkBuddy。

## 已做的只读准备

- 现有Ubuntu WSL2可运行，Ubuntu 26.04 LTS、x86_64；普通用户uid=1000，systemd运行。
- 原生apt-get/systemctl存在；未安装Linux Docker/containerd/runc，未发现原生Node/FFmpeg/psql；PATH中npm/docker来自Windows，不能用作独立Linux构建能力。
- Windows C盘约176 GiB空闲；Ubuntu虚拟磁盘显示更大空间，不能误当真实宿主可用容量。
- 官方Ubuntu已有索引的apt模拟：docker.io及依赖为新增安装，无升级/删除；不安装推荐包。补查docker-buildx，以满足Docker 29的BuildKit构建，不用未知第三方脚本。
- apt仅模拟，未下载/安装、未sudo、未改服务/网络。已有WSL提示localhost代理未映射；尚未验证官方下载连通性，不改代理或TLS来绕过。

## 用户可以审阅的具体变更

建议允许在这台电脑**已有的Ubuntu子系统**安装Ubuntu官方docker.io、docker-buildx及必要依赖。它是独立Linux容器引擎，不使用故障中的Windows Docker Desktop后端。可能新增Linux后台服务及其容器网络规则，消耗下载流量、磁盘和构建时CPU/内存；测试结束停止本批服务/容器，不自动卸载共享依赖或全局清理。无需购买云服务器，不调用付费生成，但无法预先承诺网络可达、精确下载量或构建成功。

执行前重新核apt计划及实际包来源；拒绝意外升级/删除。明确原生/usr/bin/docker和本Linux socket，禁止回落到Windows转发CLI。不得修改Desktop设置、删除旧socket、恢复出厂或重启Windows。若安装要求凭据，由原生系统输入处理，不索取聊天密码。

安装范围只提供引擎和构建器。应用npm/Prisma/FFmpeg依赖仍只安装在B07镜像层，不污染Ubuntu业务目录。载入已核无tag官方Node归档，核config/架构/层，现有tag冲突不得覆盖。只使用B07固定353源/354 payload上下文及唯一新tag；原包/冻结源不改。

后续真实web/worker验证需单独明确一次性测试数据库来源、网络/数据范围，再实际执行；此批准不授权生产部署、任何已有数据库迁移、真实Key或付费任务。正式目标完成仍以实际构建、逐层和启动证据为准。

## 为什么需要用户确认

原长任务明确“不安装升级依赖”；此前例外只批准**隔离镜像层内**的依赖安装。向现有Ubuntu系统安装容器引擎属于新的系统变更，不在该例外内，因此先提供具体方案再询问。未获同意前不安装。
