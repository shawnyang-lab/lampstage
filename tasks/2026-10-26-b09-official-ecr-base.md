[执行中：新官方分发入口已核定；不重试原Docker CDN]
# B09：同一官方Node镜像的ECR Public入口

## 01精确CloudFront主机核定与004续派

003在config首次HTTPS307到`d5l0dvt14r5h8.cloudfront.net`时按边界停止，未跟随。01用agent-reach/Exa定位后直接正常TLS读取[AWS官方EKS Anywhere域名说明](https://anywhere.eks.amazonaws.com/docs/getting-started/vsphere/domains/)，确认该精确主机标注“for EKS Anywhere package ECR container images”，同页`d2glxqk2uabbnd.cloudfront.net`标注“for EKS Anywhere and EKS Distro ECR container images”。实际读取摘要记录在`.codex-tmp/formal-image-prep/ecr-cloudfront-official-hosts-20261026.json`；不是仅凭cloudfront后缀放行。

现允许在全新`official-ecr-20261026-004`按原归档范围续验，仅扩展上述两个精确HTTPS跳转主机；来自已核public.ecr.aws的受验证跳转才能跟随，不接受任意地址/端口/userinfo/降级，不转发registry Authorization，不保存签名URL。任何其他host仍先停报。最终每字节必须匹配同一config/5层已核摘要；网络/TLS/限流失败仍不反复重试。此为官方依据补齐后的新批，不改003原停止证据，不执行Docker/load/tag/build。交新`B09-archive-R-official-ecr-base.md`。

## 01主机离线归档阶段（2026-10-26续派）

官方manifest已经B09-R核同一摘要；本机daemon启动失败且正常停止亦失败，当前未授权进一步强杀/改socket。按本卡第3项“daemon仍失败而宿主HTTPS可取”的已授权备用路径，现派official_base_resume仅在新`.codex-tmp/formal-image-prep/official-ecr-20261026-003`执行主机下载与无tag归档准备，不依赖daemon，也不load/tag/inspect缓存/启动容器。

只下载同一config及5层，沿已核官方ECR匿名流程和正常TLS；每个对象一次有界获取，网络失败/未知跳转/限流即保留证据停止，不改代理/证书、不重试原Docker CDN。临时token/签名URL保持内存、不输出、不落盘，跨host不转发Authorization。完整核manifest与config的SHA/size、config linux/amd64与rootfs5个DiffID、每层压缩SHA/size与解压DiffID；不把layer tar解压到主机目录，仅生成数据文件及最终无tag镜像归档。生成文件限本新根，不读用户Docker凭据或真实环境。

交新报告`B09-archive-official-ecr-base.md`及可复算清单，准确标“离线归档已校验/或下载阻塞，未导入daemon”。基础镜像缓存的Image ID/alias和B07仍须后续引擎就绪、01明确派发后验证。旧002/原B06/B09/UI诊断证据不改，本续派不授权修Docker运行态。

## 2026-10-26午间有界续验

01在reachability-20261026-noon/result.json保存新的同摘要无认证HEAD结果：curl退出0、HTTP401、TLS验证结果0；此前握手失败条件变化。已派原生official_base_resume（实际fork_turns=none、gpt-6-astra/high）按本卡原范围在新official-ecr-20261026-002核同一摘要并尝试准备。旧B06/B09证据不可修改；仅本新目录及新报告B09-R-official-ecr-base.md可写。再次失败即留证停止，不循环重试。基础镜像成功仍须01核验后另派B07，不能自行业务build或运行容器。

01在B06后找到并核读[Docker官方说明](https://www.docker.com/blog/news-from-aws-reinvent-docker-official-images-on-amazon-ecr-public/)：Docker会将Official Images同步至ECR Public的docker命名空间。[AWS当前图库](https://gallery.ecr.aws/docker/)列出Docker Verified Account及docker/library/node；[AWS官方pull文档](https://docs.aws.amazon.com/AmazonECR/latest/public/docker-pull-ecr-image.html)支持匿名及digest拉取。2026-10-26约01:27，01对 `https://public.ecr.aws/v2/docker/library/node/manifests/sha256:ea11b74b986d520137cdef9a5346e447a00f275ecc4abc0055b7151226231e09` 做无认证HEAD，curl -q正常TLS后返回401，退出0。只证明新入口TLS可达，不证明目标摘要存在或blob可取。

本卡明确扩展此前B06“仅registry-1.docker.io”的阶段限制，只新增Docker官方发布的 `public.ecr.aws/docker/library/node`；不是未知镜像站，不改变生产FROM、daemon registry mirror/代理/证书。原Docker CDN失败路径不重试。03唯一操作本批新证据目录/脚本及精确基础镜像缓存，不改业务、B05/B08固定材料或全局配置。

## 范围

1. 新建 `.codex-tmp/formal-image-prep/official-ecr-<唯一号>`。先匿名取公开manifest并核与B06已验linux/amd64 manifest完全一致：SHA `ea11b74b986d520137cdef9a5346e447a00f275ecc4abc0055b7151226231e09`，config预期SHA `58a96d9752cfedf3c4fcfcbe2dabbad725c147f7003caa9f7899a3f414ada3fc`。目标不存在时可有限读取22-bookworm-slim标签元数据判断同步状态，但不同摘要先报告01，不换版本继续。
2. 只用公开匿名认证流程；临时Bearer/token仅在进程内存，不输出/日志/命令参数/落盘。禁止读用户Docker凭据或个人配置。新脚本可复用已验B06格式校验思想/只读辅助，但不修改旧B06材料。实际跳转仅正常HTTPS官方AWS/ECR服务；跨域不转发Authorization，签名URL不输出，未识别host先核官方依据再继续。
3. 同一manifest确认后，允许一次daemon精确digest pull。使用本批新空Docker配置和显式当前本机Linux引擎端点，避免读取用户注册表登录凭据；只允许读取格式化context端点/daemonOS等非秘密字段以核同一引擎，不打印完整config/inspect/env。若daemon仍失败而宿主HTTPS可取，可按B06标准完整下载该同一config/5层、压缩SHA和解压DiffID核验，再生成无tag安全archive及load。禁止为了绕过自动审批拒绝更换工具；普通EOF/网络错误与审批拒绝分别记录。
4. 导入/拉取后核Image ID=config SHA、linux/amd64、RootFS DiffIDs与已验config一致。确认node:22-bookworm-slim尚不存在或已是同一image后才设置所需本地别名；不覆盖未知镜像，不删除其他缓存/容器、不重启Docker。Docker正常pull自身校验与手动逐层SHA证据要分开说明，不能伪造手动下载记录。
5. 这里只准备基础镜像。禁止运行容器、apt/npm/build/compose/worker、安装宿主依赖、改生产、迁移、真实生成/付费、push或读取真实.env。成功仍需01接受后另派B07构建/启动验证。

交 `tasks/reports/coordination-20261025/B09-official-ecr-base.md`，含官方来源链、精确digest相同证据、有限网络日志、实际缓存状态、临时token未保存、错误及余项。若blob依旧失败或限流则保留阻塞，不反复重试，不要求用户提供凭据。此入口是基于新官方证据的不同路径，B06历史失败原样保留。
