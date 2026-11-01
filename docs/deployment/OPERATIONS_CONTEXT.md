# Lampstage 线上运维固定信息

这份文件是后续维护 Lampstage 时的运行上下文。涉及“上线、部署、重启、线上配置”的请求，默认先按这里的生产环境处理，不要误启动或重启本地 `127.0.0.1:3000` 实例。

## 生产环境

- 云厂商/地域：腾讯云香港
- 生产服务器：`43.161.199.158`
- SSH 用户：`ubuntu`
- 本机已有私钥：`C:\Users\boss0\.ssh\lampstage_deploy_ed25519`
- 服务器项目目录：`/srv/lampstage/repo`
- 基础 Compose 目录：`/srv/lampstage/repo/infra/tencent`（仅数据库/edge 基础定义；不要用它直接启动 web/worker，否则会拉起旧的 `lampstage-web:latest`）
- 当前正式发布定义：`/srv/lampstage/releases/20261028-video-bounded-retry-01/compose.yml`，发布证据在同目录 `release.json`（状态 `deployed-awaiting-workbuddy-acceptance`）
- 当前 web/worker：`20261028-video-bounded-retry-01-web-1` / `20261028-video-bounded-retry-01-worker-1`，同镜像 `lampstage-formal-release:video-bounded-retry-20261028-01`（ID `sha256:fe65ac1c66cb2e6531cc113e92069e9b8491b07345e0fe779325308cff0acdf0`）
- 已上线的可选策略：`delivery_policy: "bounded_retry@1"`（最多三次生成，退避 30/120 秒，客户只扣一次、最终失败一次退款）。开关 `VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=true`；上一版 `20261028-video-recovery-01` 容器已停止保留。上线与验收证据见 `2026-10-28-video-bounded-retry-acceptance.md`；行为设计见 `2026-10-28-video-bounded-retry-stage.md`。
- 备份收据：`/srv/lampstage/releases/20261028-video-bounded-retry-01/backup-receipt.json`（切换前 `pg_dump`，仅校验归档可列，未做完整恢复演练）。
- 帐号池已支持原生 API Key 加密保存。原 1 条 unknown 名额已通过原 taskId 核查、成片收取和持久回读释放，2026-10-28 16:11 unknown=0；两个视频模式均就绪。后台已启用原任务自动恢复，不会自动重投生成。详见 `2026-10-28-video-auto-recovery-release.md`；旧帐号池版本已停止保留。
- 生产域名：https://lampstage.com
- 生产配置：`/srv/lampstage/repo/infra/tencent/.env.prod`
- 超级管理员：`531973620@qq.com`

服务器 SSH 私钥已经配置在本机，不要向用户索要或让用户把密钥粘贴到聊天中。连接前可使用：

```powershell
ssh -i "$env:USERPROFILE\.ssh\lampstage_deploy_ed25519" ubuntu@43.161.199.158
```

## 线上重启

正式发布的 web/worker 使用发布目录 Compose，不要直接使用仓库基础 Compose：

```bash
sudo docker compose -f /srv/lampstage/releases/20261028-video-bounded-retry-01/compose.yml up -d --force-recreate web worker
```

重启后必须检查：

```bash
sudo docker ps --format '{{.Names}} {{.Status}} {{.Image}}'
sudo docker exec 20261028-video-bounded-retry-01-web-1 wget -qO- --timeout=10 http://127.0.0.1:3000/api/v1/health
```

⚠️ 重启 web 会中断正在渲染的任务（上游费用照扣）：先查 `SELECT id,status FROM "VideoJob" WHERE status NOT IN ('completed','failed');`。
⚠️ 若已经产生 `delivery_policy` 记录，不要回退到旧代码：改为关闭新生成（`VIDEO_DIRECT_BOUNDED_RETRY_ENABLED=false`、`VIDEO_PAID_GENERATION_ENABLED=false`、`VIDEO_WORKER_PAUSED=true`）后重建，再人工核查。

## 本地与线上区分

- `http://127.0.0.1:3000` 是本地隔离实例，不代表线上状态。
- 本地启动器会使用独立数据库和本地账号；不能用本地页面验证生产发布是否生效。
- 线上发布必须确认代码已经进入生产构建/镜像，然后再重启线上 `web` 和 `worker`。仅修改本地仓库文件不会自动更新线上镜像。

## 发布核对

当用户说“已经调整过但线上还是旧版”时，先核对：

1. 当前源码改动是否已提交并进入生产构建。
2. 生产服务器当前运行的镜像、构建时间和发布记录；优先读取 `/srv/lampstage/releases/*/release.json` 的最新正式发布定义。
3. 目标页面/API 是否在生产域名上验证，而不是 `127.0.0.1`。

