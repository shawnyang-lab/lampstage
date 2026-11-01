# B06：官方基础镜像的可追溯本机准备

03接续B05。01已接受最新业务stage的输入/局部编译范围。2026-10-26 00:04–00:06，主机curl对官方registry /v2/及确切node manifest端点均TLS成功、401正常匿名挑战；同期Docker daemon第二次pull仍HEAD EOF。不是凭据失败，也不是安全工具拒绝。需要区分主机与daemon路径，以完成用户已批准的正式构建验证。

本卡明确扩展基础镜像准备范围，取代旧准备卡仅一次docker pull的阶段限制：允许从同一Docker官方registry通过主机既有HTTPS能力取得官方公开OCI元数据/层，全部摘要核验后导入本机Docker缓存。不能改代理、系统网络/证书、关闭TLS、换镜像源、安装宿主工具或读取Docker登录凭据。无需任何用户Key/账号；匿名临时registry token只能内存使用，不输出/落盘/加入命令参数或日志。若工具自动审批拒绝则保留原因并停止，不换工具绕过。

先做有限只读诊断并记录实际命令/状态，禁止输出全docker inspect/环境/代理地址/配置。确认node:22-bookworm-slim仍缺失、无同名未知镜像覆盖；不用system prune、restart Docker或操作其他容器。最多一次已知daemon pull验证可引用01日志，不机械重试。

可用既有Python/Node标准库或已安装HTTP库，依据官方Registry V2/OCI/Docker load文档处理，不借第三方镜像站。只取docker.io/library/node:22-bookworm-slim，选择linux/amd64，保存原始公开index/manifest/config及sha256；媒体类型/平台/配置一致，层压缩摘要与解压diff_id均校验。所有网络用正常TLS；仅官方认证/registry及其实际HTTPS blob CDN重定向，跨域不转发Authorization，签名重定向URL不写日志。遇无法核定的host/媒体类型/摘要立即停并报告。

下载/归档只在新.codex-tmp/formal-image-prep/official-base-<唯一号>，保留来源host、不含秘密的时间/大小/摘要。不要把layer tar解包到宿主文件树；如需转换Docker archive，仅把已验层字节作为归档项，文件名由已验摘要产生，拒绝任何归档路径穿越。导入前确认完整摘要及configOS/arch，docker load只载本次精确归档，不改已有别名；导入后记录实际image ID/config digest与RepoTags，正式FROM所需tag若尚不存在可给这份已验官方image设置，不能覆盖别的image。

下载不代表镜像通过业务构建。这里只准备官方基础镜像，不运行其容器、不apt/npm、不build/compose/worker、不读取真实.env或生产数据、不push。网络或格式不支持时保留完整无秘密错误，不制造成功材料；可交精确阻塞，其他长任务继续。

新报告B06-official-base-image.md及本卡证据。03唯一写自有准备脚本/材料，不改业务、manifest、Dockerfile/compose/现有源码或全局配置。报告包括来源docs链接、官方多架构选择/摘要链、临时token未存储声明、实际导入或阻塞、剩余正式Linux构建步骤。主代理01核对后另派B07实际镜像验证。
