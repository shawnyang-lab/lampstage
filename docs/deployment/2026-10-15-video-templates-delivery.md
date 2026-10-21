# 私人模板与完整视频交付：生产发布完成

2026-10-15 23:22 CST 完成增量迁移及 web/worker 切换。主协调随后完成外部认证验收，并仅提交一次既有任务 assemble；23:25 只读核验确认正式成片完成。本部署会话未调用 assemble、render 或满意反馈。没有新增付费生成、清理历史媒体/镜像/备份、修改暂停或付费开关，也未扩容。

## 发布身份

| 项目 | 实际值 |
| --- | --- |
| 发布目录 | `/srv/lampstage/releases/20261015-video-templates-delivery-01`，权限700 |
| 新 web/worker 镜像 | `sha256:d51d9c28c375a68038debbeb1ff67ec2aa106e33cbc11e6ec481c9fda43c5aca` |
| 新 web 容器 | `92449a068ecbb47ab329d0c4943335c7cd68ab26f4c20355079d24fb9874d264` |
| 新 worker 容器 | `ca7f21b158c7b65a36707dce8f10bd0ad02a47266e8e641167a076e044bbd52b` |
| 迁移 | `20261015150000_video_templates_delivery`，15:22:04.399 UTC完成，未回滚 |
| 旧共同镜像 | `sha256:36cc8da8b0c9652bfe6dec2f87e36a01a9acaad7bba56d8e214ac1fec32e911f` |
| 旧镜像保留tag | `lampstage-web:rollback-20261015-video-templates-delivery-01` |
| 新镜像tag | `lampstage-web:release-20261015-video-templates-delivery-01` |
| 已验收manifest SHA256 | `700e6ad25dc405f79019b37a8246b056ce6cc8443d9d2ceaaf50d21745ecd9a6` |
| r2包 SHA256 | `c0d7b419b36612cbb64520dc2b07699cbca01ded79966505e24a1ddd541a2acf` |
| 包体 | 53,321字节，27文件：9更新、18新增 |

[精确文件清单](2026-10-15-video-templates-delivery.manifest.json) 保留验收时的冻结内容，其 `status` 是冻结时状态；本发布记录与[实际验收数据](2026-10-15-video-templates-delivery-verification.json)记录后续部署事实。没有修改冻结manifest或候选包。

## 备份、恢复与源码边界

15:14 UTC即时检查42项源码/依赖基线无漂移，无在途图片/视频任务、租约或未决许可。生产源文件严格按27项安装并验哈希，没有整仓覆盖；Expert、测试、临时目录、备份和凭据均未进入候选包。

已保存9个旧源文件的 `source.before.tar.gz`、18个新增路径清单、原镜像/容器信息、受限环境及runtime备份、迁移前记录、`rollback.yml` 和 `release.yml`。所有资料位于权限700的本次发布目录。旧镜像保留tag已核对仍指向原镜像。

数据库自定义格式备份95,334字节，SHA256：`341c55ab0fb598880fb9a18c0248cc9c58f2bb2af268a752f162fe090ff00164`。备份目录读取成功，随后在无网络/无外部端口的隔离PostgreSQL容器完整恢复成功，19张表行数逐项与源库一致（含13条VideoJob、4条VideoPermit、10条旧迁移）。只清理了本次临时恢复验证容器及其临时卷。

私有异地备份已上传至私有桶 `db-backups/20261015-video-templates-delivery-01/before.dump`；Head的长度/元数据校验值与重新下载的完整SHA256均一致。没有运行会清理历史备份的整套备份脚本，没有输出凭据或备份数据内容。

## 构建与容量

生产镜像构建15:18:50至15:20:23 UTC完成，exit0。构建期间旧web/worker继续运行；迁移前再次核对空闲状态，停妥旧worker后显式执行新版镜像的 `npm run db:migrate:deploy`，验证11条迁移全部完成，再切换两项应用服务。数据库容器未重建。

资源按1秒采样，共95个观测点；以下是**采样观测峰值**，不把离散测量描述为连续瞬时峰值。

| 指标 | 原始字节 / 百分比 | 约值 |
| --- | ---: | ---: |
| 构建开始已用 | 46,036,381,696 B | 42.87 GiB |
| 构建开始可用 | 14,552,817,664 B | 13.55 GiB |
| 构建最高已用 | 46,984,245,248 B | 43.76 GiB |
| 构建最低可用 | 13,604,954,112 B | 12.67 GiB |
| 构建最高df占用 | 78% | 未到80%提醒线 |
| 构建最低可用内存 | 1,139,789,824 B | 1.06 GiB |
| 23:25最终已用 | 46,984,994,816 B | 43.76 GiB |
| 23:25最终可用 | 13,604,204,544 B | 12.67 GiB |
| 23:25可用内存 | 2,741,772,288 B | 2.55 GiB |

本次构建观测的已用空间增加947,863,552字节（约0.883GiB）。未跨80%/8GiB提醒或90%/5GiB停止线。保留原有历史镜像和媒体，持续监控仍由主协调建立的6小时只读heartbeat负责。完整采样位于服务器 `build-resources.jsonl`，汇总为 `build-result.json`。

## 发布后的运行证据

- web/worker同用新镜像，23:25时均running、restart_count=0；扫描新worker日志未发现uncaught/unhandled/queue-error/heartbeat-failed标记。
- health返回200、ready，database与api_keys均ready；capabilities返回200并列出video.delivery/video.templates及新路由。
- 新worker ID为`video-d73b5811-54d2-403e-a530-49524b032b89`；23:25:14 CST心跳中image/video/sixref三项均ready。
- `VIDEO_WORKER_PAUSED=false`、`VIDEO_PAID_GENERATION_ENABLED=true`保持原值。
- 无租约；付费许可始终4条、全部released，未新增。模板/版本/反馈三表各0条，没有自动保存满意反馈或模板。
- 主协调报告15:22:46 UTC外部认证的get_job、usage、capabilities、templates、delivery、MCP列表及两个只读调用全部200，远程工具20个；其证据由主协调独立保存。

曾有一条部署后检查把目标任务固定为review/revision35/无租约，恰与主协调15:23:01 UTC提交的唯一assemble并发而中止断言。检查没有写入任务；查明授权操作后按实际completed状态完成以下核验，没有将这一状态变化误当成代码漂移，也没有重发assemble。

## 正式成片及原声

目标任务`cmv9iaeou003ops0jbjlbpmgc`已completed/assemble，revision39。正式成片SHA256：

`0bda5c94970ed371fe211c29e27b46c65ce18fe54a234dbe852c3716478d892d`

文件10,755,166字节；H.264、720×1280、489帧、`r_frame_rate=avg_frame_rate=30/1`、视频时长16.300000秒；AAC、44.1kHz、双声道、音轨时长16.300000秒。三个候选的审阅哈希均与冻结证据一致，全部复用了已有结果。

在生产FFmpeg上，从原片单独按交付策略编码一份AAC参考，分别将参考与正式成片音轨解码为44.1kHz双声道float32 PCM；两份5,750,784字节的PCM逐字节相同，SHA256均为`98ab84ae3bedec624ce67b67b4063a7425afc315ae57ec43c737acd4250486d2`。验证没有修改任务或用户媒体；本次专用临时音频参考已清理。

正式成片及三个官方候选的外部下载、完整音视频解码和用户交付由主协调完成；没有将解码检查称为正常速度的人工观看验收。技术校验不代替用户对动作、已知画面缺陷和满意度的判断。

## 回滚资料

沿用[发布前回滚步骤](2026-10-15-video-templates-delivery-preflight.md)。现有`rollback.yml`已经解析验证且指向仍保留的旧镜像；执行回滚前须再次检查在途任务并停妥worker。恢复9个旧源文件，仅按18个新增清单移除本次新增文件。普通应用回滚保留新增的可空列、模板/版本/反馈表和用户数据，不降级schema、不恢复旧数据库覆盖新写入。

本次统一验证：主协调video测试222通过、1个既有Windows取消信号语义跳过、0失败，最终Next构建通过；UI78通过及桌面/移动端模拟截图验收。合成修复的离线FFmpeg5.1/8.1证据见[专项记录](2026-10-15-sixref-assembly-pending.md)。
