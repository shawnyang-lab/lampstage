# 视频草稿生命周期发布记录

2026-10-15 **17:59:28（Asia/Shanghai，09:59:28 UTC）已完成 web 与 worker 切换**。账户页任务管理、独立草稿/进行中容量、符合条件的草稿取消与 24 小时自动过期、HTTP MCP 三个管理工具均已部署。

## 发布内容与边界

本次精确覆盖 29 个文件：27 个后端文件（含 10 个测试/夹具文件）及 2 个经 UI 验收的文件。逐文件新旧 SHA256 见 [发布清单](2026-10-15-video-draft-lifecycle.manifest.json)。完整实现及 UI/Expert 验收见 [实施记录](../implementation/2026-10-15-video-draft-lifecycle.md)。

- 每账号同时最多 10 个草稿，另有最多 10 个进行中任务。completed、failed、cancelled 均不占名额；未知状态保守计入进行中。
- 草稿创建时刻加 86,400 秒可进入自动过期处理。只软取消能证明从未开始的草稿：原始数据、初始阶段、revision、两项租约和全部历史许可均检查；保留参数和取消审计。
- 创建、准备、取消、过期通过同一用户行锁协调；拒绝准入不会回滚本次已完成的过期处理。取消草稿仅释放草稿名额。
- worker 启动时和每 60 秒执行最多 50 条的扫描，游标越过受保护的旧记录，避免重叠执行；维护暂停仍生效。创建/准备提供过期处理补充，读取列表不修改任务。
- 无数据库迁移、依赖更新、运行配置修改、媒体删除、新计费或输入字符契约调整。供应商账号并发保持 3。

## 镜像与备份

| 项目 | 实际值 |
| --- | --- |
| 新 web / worker 镜像 | `sha256:36cc8da8b0c9652bfe6dec2f87e36a01a9acaad7bba56d8e214ac1fec32e911f` |
| 原 web 镜像 | `sha256:2aed19ba7ac42c021ebbde0473de0da00b22b55f8cb5cfecafc858a26e1fb1b5` |
| 原 worker 镜像 | `sha256:f098d00b77122bb5add39bc0dae3d2f97cb4eb7465a6db05901f4588130836be` |
| 新 web 容器 | `a29992fb7e9cc046d1b0a7ddf2911f2e738da4568ff65bde84cc39967fc16072` |
| 新 worker 容器 | `d23692d7d5802569045f6e425ccba673cdcca7d8f45bce98b86d56fdd053e5c6` |
| 代码包 | 53,887 字节，29 个成员 |
| 代码包 SHA256 | `0e6676bc056353a8207a7e217e39316d440011297fbbcbf4c8c39af23e1c2009` |
| 服务器源码基线 HEAD | `d1200f16d35816ef2e5a5eef42f221d1586898c4` |

服务器备份目录为 `/srv/lampstage/releases/20261015-video-draft-lifecycle-01`，权限 700。保存了 12 个原有文件的 `source.before.tar.gz`、17 个新增文件的 `new-files.json`、完整 manifest、原镜像信息、构建/切换记录及 `rollback.yml`。回滚 Compose 已实际解析验证；两份旧镜像均有专用保留 tag。

发布前 18 项后端基线哈希全部相符。另检查本地 296 个应用文件：白名单外的 41 项现有文件差异仅为换行符；5 个本地图库素材与 1 个既有测试未加入发布。服务器保留原有其他内容。新镜像内 29 个文件均与 manifest 逐字节一致。

已上线的 API-key DELETE 修复保持原哈希：`fe031bef3868a8e3bd1caacce27648c4e347d042536ddb5fccb1c36a3014ae5d`。运行环境文件前后哈希一致；web、worker 的 `VIDEO_WORKER_PAUSED=false`、`VIDEO_PAID_GENERATION_ENABLED=true` 均保持原值。

## 安全切换与业务数量

09:47:47 UTC 发布前在只读事务中检查：没有排队/运行/持有租约的视频任务，没有任何 VideoPermit；现有 6 个草稿均不足 24 小时，dry-run 的到期合格数为 0、受阻到期数为 0。

切换时先停止 web 接收新请求，保留旧 worker，随后再次只读检查。在途视频、未决许可和图片任务均为 0 后才停止旧 worker，并同时启动新 web 和 worker。此次图片历史仅有 1 个 completed 记录。

| 视频状态 | 发布前 | 发布后 |
| --- | ---: | ---: |
| draft | 6 | 6 |
| attention | 3 | 3 |
| review | 1 | 1 |
| completed | 1 | 1 |
| cancelled | 0 | 0 |
| queued / running / leased | 0 | 0 |
| VideoPermit 总数 | 0 | 0 |

10:03:39 UTC 在运行中的新容器内调用真实服务的只读 usage/list 方法：当前有任务的账号，**草稿 6/10，剩余 4；进行中 4/10，剩余 6**。列表共 11 条；6 个草稿的原始安全检查均通过、可由用户选择取消，但没有执行取消。

worker 新心跳 ID 为 `video-787c0cb3-43dd-404c-8578-8c4bbe3fb052`；10:02:15 UTC 的心跳显示 image/video/sixref 均就绪。10:03:39 UTC 已连续运行 252 秒，重启次数 0，过期扫描、心跳、队列错误均为 0。当前无到期记录，因此日志中没有非空扫描汇总；本次没有制造到期数据来强行触发回收。

磁盘可用空间由 15,677,308,928 字节（约 14.60 GiB）变为 14,737,805,312 字节（约 13.73 GiB）。没有执行镜像清理或媒体删除。

## 验证

- 本地 `RUN_VIDEO_DATABASE_TESTS=1`、`RUN_VIDEO_MEDIA_TESTS=1` 的 `npm.cmd run video:test`：主套件 172 通过、0 失败、1 跳过；provider 套件 13 通过。合计 **185 通过，1 个现有 Windows 平台差异跳过**。跳过项涉及 POSIX 子进程取消等待语义。
- 新增隔离真实 PostgreSQL 的 3 组测试均实际执行，无跳过：并发创建/准备限额、prepare/cancel/expiry 竞争、精确 24 小时边界、历史释放容量、相同时间的游标分页、跨账号隔离、三个许可状态及拒绝后保留清理结果。
- 完整套件后补充的 session create/prepare 及 worker 不可用时的过期回归，最终 HTTP 生命周期套件 **10/10**；MCP 针对性套件 **8/8**。本地与服务器生产构建均成功，最终 typecheck 通过。原始 role 类型缺陷经过失败用例后修复。
- 生命周期独立只读审查实际使用 `gpt-6-astra` / `high` / `fork_turns=none`，未发现阻塞项；执行测试/MCP子任务实际使用 `gpt-6-sol` / `medium` / `fork_turns=none`。
- 新镜像在断网容器内验证 29 项源码哈希、新路由构建产物、MCP 15 个工具与精确生命周期声明。
- 外网 `/account`、`/api/v1/health`、`/api/v1/capabilities` 均 200。health 为 ready，数据库和 API-key 存储检查就绪；capabilities 报告生命周期 v1、两类限额 10、TTL 86400、供应商并发 3。
- 新 usage/list/session-list 的匿名请求均 401 且 no-store；匿名 MCP 请求为 401。没有使用公开 health 结果声称某把密钥有效。
- 外网账户页 chunk 为 `page-94565a017970488e.js`，SHA256 `5bc3606a50df98d64e2629d3709eb50b8ba51a342c9b0a77917280c883d021ec`，与运行镜像一致；包含任务管理和原有密钥撤销逻辑。统筹独立外网检查得到同一哈希。

未识别到可复用的合法 Bearer 凭据，故真实身份的 HTTP usage/list 与 live MCP tools/list 未执行。业务数据由新容器真实服务只读调用核对，HTTP 鉴权、归属与错误语义由隔离夹具回归验证。没有新建真实 key/session/任务，未进行付费调用；没有遍历宿主凭据。

## Expert 交付

[Expert 0.5.0 ZIP](../../workbuddy-expert/releases/lampstage-creative-expert-0.5.0.zip)：49,320 字节、17 个文件，SHA256 `178727f6761df6d3b98431ee9ec53fc903075ccdb2add531fb8980d00435d0aa`。用户需重新导入更新本地 Expert 指引和 stdio 桥接；此包仅作为本地下载交付，没有新增网站下载页面或修改宿主凭据配置。

## 回滚

回滚前重新确认 web 图片任务、视频排队/运行/租约和未决许可处于安全边界；不得中断结果不明的付费任务。停止接收新提交并停妥空闲 worker 后，恢复 `source.before.tar.gz` 中的 12 个原文件，仅按 `new-files.json` 清单移除本次新增文件；保留环境文件、数据库和媒体。

镜像恢复命令（尚未执行）：

```bash
cd /srv/lampstage/repo/infra/tencent
docker compose --env-file .env.prod \
  -f docker-compose.yml \
  -f /srv/lampstage/releases/20261015-video-draft-lifecycle-01/rollback.yml \
  up -d --no-deps web worker
```

回滚不恢复已取消任务状态，也不回退数据库。旧版本没有独立草稿计数及取消语义，若发布后已经出现 cancelled 记录，回滚后需核对旧版容量计数的影响；不得直接改回 draft 来恢复名额。
