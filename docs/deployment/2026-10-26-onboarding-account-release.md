# 首次连接、Key管理、容量50与账户分区发布

北京时间2026-10-26 **21:42完成切换，21:46服务复核通过**。依据用户本轮明确“上线”授权及[发布任务](../../tasks/2026-10-26-release-onboarding-account.md)。主线程实际执行，未委托他人发送部署命令；旧文档中“其他agent不部署”的默认限制不覆盖本次直接授权。

## 已发布范围与身份

以B07已审正式源为基线，叠加24项最新批准网站文件（20替换、4新增）；未上传整个dirty工作树，未引入专家包、测试、受限vendor或生产配置。

|项目|实际记录|
|---|---|
|新正式输入manifest|`764c7ddf2b7b354d9722c7e36eb98453ec80ce90e16d281879add4d95419851c`|
|输入|357 source / 358 payload；361项归档含清单与标记|
|新镜像|`sha256:99739ae8a5b48fd74cd3de5f490d4c03f32aad6364aa1ce728fc78a1a97a2b3c`|
|tag|`lampstage-formal-release:onboarding-account-20261026-01`|
|实际完整构建|Ubuntu/Linux，exit0，45/45静态页，安装后358项校验通过|
|新服务project|`lampstage-release-20261026`，web/worker同一镜像|
|当前运行定义|服务器`/srv/lampstage/releases/20261026-onboarding-account-01/release.json`|
|配置|引用原`.env.prod`；缺失加密配置安全补至同目录`repeat-copy.env`，0600；值未输出/下载/写仓库|

原`db`和`edge`继续使用`tencent` project，原容器与2026-10-13启动时间均保持；新web/worker接入已有`tencent_lampstage`网络，worker使用既有持久视频工作卷。没有挂载旧执行器runtime目录。新服务使用正式工作目录和入口，未使用常规旧Dockerfile重新打包。

**运维入口已变：** 后续管理web/worker须显式用上述新project与release.json；不要直接在旧compose运行`up web worker`而启动旧服务/抢占网络别名。原两容器手动停止保留，不删除数据或恢复配置。旧基础compose文件本次未修改。

## 兼容迁移和备份

发布前确认运行态/queued任务、有效lease及未释放permit均0，review7不修改。数据库仅在服务器受限发布目录备份，完整`pg_restore --file=/dev/null`解码成功；这证明备份可解码，不冒充完整数据库恢复演练。

以下5份既有SQL的原SHA已审，执行DDL与各自`_prisma_migrations`台账在**同一个PostgreSQL事务**提交，exit0；未对全部目录执行migrate deploy：

1. `20261021140000_api_key_management`
2. `20261021150000_api_key_credit_ledger`
3. `20261022120000_video_account_pool`
4. `20261025150000_video_call_settlement`
5. `20261025170000_video_original_source`

补齐26列、2表及关联约束/索引。第5项还放宽source_asset_id的NOT NULL，不删除列/旧值；默认reference_video保持旧任务合法。无DELETE/TRUNCATE/历史UPDATE语句，旧Key不轮换，旧账本不做费用或归属回填，新增usage_count/credits_used从默认0初始化。无关Agent/DesktopAuth迁移明确排除。

执行器评审曾发现安全正则误杀合法外键ON DELETE/UPDATE及失败退出码问题；主线程在运行前修为语句级DDL白名单、失败非零退出及超时未知结果标记，5份固定SQL本地guard/hash验证通过，再实际执行。未因检查失败盲目重跑数据库事务。

## 真实验证结果

- 站外8条HTTP检查通过：health显示database/api_keys ready；引导、账户、developers/help均200；未登录私有API 401/no-store；公开capabilities可读取。
- 新镜像候选已先接现有DB探测：本人未登录接口401/no-store、公开页面200；真实服务器加密配置用非真实Key字符串验证加解密往返成功。未创建测试Key或读取真实Key原文。
- 现有连接Key的认证只读usage成功，connection_context合同与主体格式有效（主体未记录）。实测处理中0/50、草稿0/10、待审核7/占额0、需处理0。认证只读可能正常增加调用次数和审计记录。
- 新worker从13:41:51 UTC启动持续心跳；13:46:04 UTC复核新web/worker仍运行、无重启，db健康；未处理异常及Prisma错误检查计数0。任务仍为cancelled16/completed11/failed2/review7，未自动关闭或重新生成。
- 原服务构建窗口中worker已按原ID/image稳定恢复；最终发布时才停止旧web/worker并启用新服务。网站/数据库在构建期间保持运行；切换窗口约27秒内完成服务启动及22秒worker稳定观察，不将此27秒全称停机时间。

## 仍未完成

正式新视频后端的启用配置、输出尺寸、下载域、报价及账户池尚未齐备；worker心跳正常而video_ready=false，这是实际未开通状态。没有为了显示ready打开收费开关，没有真实图片/视频或成片验收。注册/登录、本人新建/重复复制和WorkBuddy原生三连接仍须用户验收。

固定锁依赖的已知安全问题和20条既有lint warning未在本次消除；新镜像构建成功不等于安全风险清零。没有新增依赖、commit/push或市场提交。为复刻目的触碰受限Hypit源码：否。

## 回退准备

原web镜像`sha256:402634e80927a36de70b25d7271d41a8ffcafcaddbf3481a634e062bc1efdeef`，原容器`f2400b5ab095`；原worker镜像`sha256:0c004dde53841abee1e577098f32c7cb8e2055d10f3cf4ae57fb15f177d0c890`，原容器`436bf51ddcfd`。两者停止但保留其原有环境、挂载和身份，避免将秘密复制进回退材料。

如需实际回退，应先停止新project的web/worker，再启动上述原容器，复核网络别名、health与原worker；保留已成功的兼容schema和加密配置，不删列/回滚历史账本。当前没有执行回退，也未模拟发布后业务写入的回退演练。

主证据位于`.codex-tmp/release-onboarding-account-20261026/`：source-freeze/build-inputs、image_check、migrate、probe_candidate、rollout、postflight、external-http、authenticated-readonly各实际结果；独立差异及SQL审查见[发布差异审查](../../tasks/reports/release-onboarding-account-20261026/发布差异审查.md)。原始构建/备份与运行定义保留服务器受限目录，未将含生产数据的备份打入交付包。
