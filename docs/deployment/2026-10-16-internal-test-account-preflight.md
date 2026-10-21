# 内部测试账号只读预检

采集时间：2026-10-16 17:14:00（Asia/Shanghai）。范围为账号与任务统计、现网发布基线、运行位置和磁盘空间。所有数据库查询使用 READ ONLY 事务；未改余额、角色、任务状态、配置或源码，未接受候选、创建任务、付款或清理数据。

## 目标账号

`<OWNER_EMAIL>` 精确匹配 1 个账号；忽略大小写后仍只匹配 1 个。当前角色 `USER`，余额 **5 Token**。本次没有启用无限额度或免扣模式。报告不含用户 ID、凭据、任务内容或媒体地址。

| 项目 | 数量或分布 |
| --- | --- |
| 图片任务 | 7，全部 completed |
| 图片输出记录 | 13 |
| 视频任务 | 19 |
| 视频状态 | draft 1、review 7、attention 3、completed 2、cancelled 6 |
| 其他非终态活动视频任务 | 0 |
| 视频资源记录 | 7 |
| 账本记录 | 8：grant 1、consume 7 |
| 充值订单 | 0 |
| 视频 permit | 10，全部 released；当前 unknown 0、未释放 0、历史 unknown_at 非空 0 |
| 视频 lease | owner/until 任一非空 0；未到期 lease 0 |

全站图片/视频状态分布与上述目标账号分布一致；全站未释放 permit、unknown permit 和 lease 也均为 0。`draft`、`review`、`attention` 均单独列示，不归入正在执行的任务。

## 发布基线

- web 镜像：`sha256:da61d4e55c7421322c6920b76421629da6d4f01159d23a3adb97ce392f34dc11`。
- worker 镜像：`sha256:b0a8df43e710109f2f52ec63057a1cf41d48c0853948c8a4c0fd4501ce561643`。
- web、worker、db、edge 的容器 ID、镜像、running 状态、重启计数均与上一轮账户配置发布一致，重启计数均为 0。
- `.env.prod` SHA256：`23c02978ce380b15e7b1c86c82190f6905c92d90fe29fded5ab304da5248ff13`，符合上一轮基线；其他受保护配置哈希未变。
- 主机源码 346 项、运行 web 镜像源码 344 项校验，差异均为 0。
- 充值开关仍精确为 `false`。

业务记录较上一轮增加了一个图片任务和一个草稿视频；这属于正常业务数据变化，不代表发布基线漂移。后续发布应以发布前新采集的任务状态为准。

## 主站、数据库与媒体位置

| 内容 | 当前配置与运行证据 |
| --- | --- |
| 主站 `lampstage.com` | DNS 指向当前腾讯云主机；Caddy 和 Next.js web 在该主机 Docker 容器运行 |
| 数据库 | web 连接同机 `db` 服务，PostgreSQL 使用本机 Docker 持久卷 |
| 数据库大小 | 11,181,079 字节，约 10.66 MiB |
| 图片对象存储 | 腾讯云 COS，广州 `ap-guangzhou` |
| 私有视频对象存储 | 腾讯云 COS，广州 `ap-guangzhou`；worker 与 web 后端配置一致 |
| worker 视频临时工作文件 | 本机 Docker 持久卷 `/srv/lampstage/video-work` |
| 主机磁盘 | 使用率 86%，可用 8,579,350,528 字节，约 7.99 GiB |

代码虽然沿用 `R2_*` 环境变量名称，实际使用通用 S3 接口；当前生产 endpoint 识别为腾讯 COS。图片和视频媒体由存储适配器写入对象存储，数据库保存记录和元数据。此处没有读取 Vercel 项目或告警，也没有查询 COS 总占用量，不能把主机剩余空间视为 COS 余量。

原始脱敏采集结果：[预检 JSON](../../.codex-tmp/internal-test-account-preflight-20261016/result.json)。存储代码映射由只读子代理复核，实际 spawn 参数为 `gpt-6-luna` / `low` / `fork_turns=none`；生产采集和最终判断由主代理完成。
