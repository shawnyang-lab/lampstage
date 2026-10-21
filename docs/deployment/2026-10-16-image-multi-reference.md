# 图片多参考修复发布记录

**已于2026-10-16 13:11:26.611 CST完成web切换及首轮验收。** 本次发布有序参考输入契约：应用最多6张参考、最多4张输出，两个模型均使用1:1比例；能力声明明确区分应用上限与尚未实测的上游多图接受能力。

## 实际时间与版本

| 项目 | 实际结果 |
| --- | --- |
| 发布标识 | `20261016-image-multi-reference-01` |
| 构建 | 13:09:16.163–13:10:46.478 CST，退出0，期间四个服务保持运行 |
| web切换开始 | **13:11:22.305 CST** |
| 容器重建完成 | **13:11:23.606 CST** |
| 首轮验收完成 | **13:11:26.611 CST** |
| 切换操作至首轮验收 | **4.306秒**，不是连续测量的不可用时长 |
| 新web镜像 | `sha256:b005929dfad6bcadb70421f192016d82738de800e9949f7993f52f349bd45824` |
| 本轮web回滚基线 | `sha256:3c53d4a76e31cc4e1fbd6ce41568db67de18365ff670dc86284d4fa2aaf96cfe`，即刚上线的header/session版本 |

只执行指定web的 `up -d --no-deps --no-build --force-recreate web`。新web容器为 `4e665525d9920f23d8146860349a72483b4f4fabd7ae82cecbfeb48ee97a3674`，运行、重启0。

worker保持镜像 `sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`、容器 `cc903ebe432c892b06d3d6ebecce4cbbf50aaa28d13ac9878acd49c8850fc962`、重启0；DB/edge身份、镜像和重启计数均不变。环境、runtime、compose及Caddy配置摘要前后一致。

## 精确包、备份与保护

包58,888字节，SHA256 `068f47d31acf1f3585aba6e01aaa818c424ea1afbc6d44b5dd1b1df61b85ccf7`；[冻结manifest](2026-10-16-image-multi-reference.manifest.json) SHA256 `e5cb732d8d8b2eb53cc9e3095c2c7f75fae8694c2fcdca5715a2e4a528e15d4f`。主协调已独立核对14常规成员：13批准应用文件加manifest；11更新、2新增、0删除。冻结manifest的准备状态保留原样，之后的正式批准另存receipt。

以header/session生产基线叠加13文件，保留320路径，生产333项源码断言全部匹配；候选镜像与运行中web各331项应用路径全部匹配。header/session 7路径、角色库和静态Logo保留。Logo经源码、镜像和公网核对，SHA256仍为 `09258dbb86c662c45eeb9a1ea43c852784f94de696588df81369e0c17bc0c067`。

11个旧源码在写入前已打包并逐成员验哈希。源码通过同目录临时文件、fsync及原子替换安装；构建失败时只接受before/after哈希并恢复本轮文件。隔离验证覆盖11文件部分安装恢复、未知漂移拒绝、图片/视频/许可在途拒绝和资源停止线。操作脚本只读审查使用实际 `gpt-6-sol / medium`，未发现确定性阻塞；共享provider与旧worker兼容审查使用实际 `gpt-6-astra / high`。

## 线上验收与任务状态

- 构建前及紧邻构建、切换前均确认GenerationJob无在途、视频租约0、许可均released且无排队/执行中视频。
- 首页、账户、开发者、帮助、积分页均200；health ready；capabilities 200。图片能力为6参考、4输出、`1_1`，双模型为 `nano_banana_21`、`image_25`，每个模型标记 `application_policy`；参考有序、输出数独立，验证边界为 `offline_only`。
- 匿名 `/api/me`、人物/素材API、两种任务查询接口均401；任务查询使用固定无业务身份的探测路径，没有读取或刷新客户任务。`/api/me` 保持 `private, no-store`。
- 13:11:47复核：worker心跳13:11:30，晚于切换开始，年龄16秒，image/video/sixref均ready。视频仍15项（attention 3、cancelled 6、completed 2、review 4），图片2项completed，角色2、素材19，租约0、许可7项released，与构建前计数相同。
- 从切换开始，web/worker日志指定uncaughtException、unhandledRejection、PrismaClientKnownRequestError、fatal标记均0。此处仅记录这些指定标记。
- 主协调13:12:20独立外部检查5/5通过：公开图片契约及offline边界、匿名图片POST401、`/api/me` 401与private/no-store、账户页10个脚本的session事件与me请求、Logo原SHA。原件为 `.codex-tmp/coordinator-multi-image-live.json`，已纳入聚合证据。主协调已接受后端生产验收。

本轮没有创建生成任务、调用付费上游、创建或更新账户/session/API-key、迁移、回填、回滚业务数据、变更客户任务或清理历史资源；数据库检查均为READ ONLY事务中的SELECT。匿名图片POST仅验证401拒绝，没有进入生成流程。未执行回滚。

## 资源与验收边界

构建记录92个样本（含起止）：最高磁盘85%，最低可用9,626,550,272字节（约8.96 GiB），最低MemAvailable 1,516,118,016字节（约1.41 GiB）。未触及90%或可用低于5 GiB停止线，无swap。13:11:47可用约8.97 GiB，MemAvailable约2.60 GiB。

主协调已接受59项focused测试、真实隔离PostgreSQL假上游端到端测试、typecheck和完整build，独立代码审查无P1/P2。真实数据库测试覆盖四图顺序、Nano两输出扣2、GPT四个image[]、无效输入无副作用及全失败退款。**这些测试不证明OpenLux别名实际接受四图或六图；线上能力接口也明确披露未实测。** 本轮按要求没有进行付费生成或创建认证会话。

本轮回滚只允许恢复11旧文件、精确移除2新增文件并将web切回3c53 header/session基线，保持worker及业务数据。受限生产目录 `/srv/lampstage/releases/20261016-image-multi-reference-01` 保存源码备份、包、批准清单、构建/切换记录、资源原始样本和回滚配置；本地证据位于 `.codex-tmp/image-multi-reference-release-20261016/`。

[候选清单与哈希](2026-10-16-image-multi-reference-release-candidate.md) · [初始只读预检](2026-10-16-image-multi-reference-readonly-preflight.md) · [聚合验证JSON](2026-10-16-image-multi-reference-verification.json)。记录未包含凭证、Cookie、session ID或账户身份值。
