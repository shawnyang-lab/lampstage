# 私人模板与完整视频交付：统一发布前准备

状态：2026-10-15 23:09 CST，27 个生产文件已冻结为修订2，等待主协调的 manifest 验收。主协调确认统一 video:test 为222通过、1个既有Windows信号语义跳过、0失败；最终Next生产build通过，日志位于仓库根目录 `.codex-tmp/coordinator-delivery-build.log`；UI为78通过。**尚未上传、备份生产数据库、构建生产镜像、执行迁移或切换服务。** 正式 assemble 由主协调使用现有已配置凭据发起，本会话不寻找或创建 API key。

## 冻结交付物

- Manifest：`docs/deployment/2026-10-15-video-templates-delivery.manifest.json`
- Manifest SHA256：`700e6ad25dc405f79019b37a8246b056ce6cc8443d9d2ceaaf50d21745ecd9a6`
- 候选包：`C:/Users/boss0/AppData/Local/Temp/lampstage-unified-release-20261015/video-templates-delivery.production-r2.tar.gz`
- 候选包 SHA256：`c0d7b419b36612cbb64520dc2b07699cbca01ded79966505e24a1ddd541a2acf`
- 包体：53,321 字节，准确 27 个文件，9 个更新、18 个新增。已解包逐文件验哈希，成员与 manifest 完全一致。
- 增量迁移：`20261015150000_video_templates_delivery`；SQL SHA256 `520ee4f52cad5409430d88a19b82d45485db06393f5ea9d612295c2d25ee1bd6`，5,061 字节。

包只包含 schema、迁移、capabilities、MCP、模板/交付后端、job-quota、合成修复、创建/上传路由、9 个新增交付/反馈/模板路由、账户页及3个组件。不包含 Expert、`.codex-tmp`、测试、备份、运行配置、环境文件或凭据。所有 UI 文件与 UI 所有者 23:01 冻结的四项哈希一致。后续任何生产文件变化都必须重新冻结清单/包并重新验收，不能静默改包。

修订2只纳入主协调在build检查后删除的一个未使用类型导入：`template-service.ts` 新SHA256为`cd268b25a2e3be30c174654d00411e4a55bb852119db3f4a15df46367a482bd5`，其余26个文件与第一版相同。旧manifest和旧候选包保存在同一私有临时目录供比对，第一版不用于发布。

## 只读基线与空闲检查

23:00 生产 HEAD 为 `d1200f16d35816ef2e5a5eef42f221d1586898c4`，实际部署含未提交修复，以 manifest 的逐文件 `before_sha256` 为准。web 与 worker 均仍运行：

`sha256:36cc8da8b0c9652bfe6dec2f87e36a01a9acaad7bba56d8e214ac1fec32e911f`

两者 restart_count=0，付费开关保持原值（worker paused=false、paid generation=true）。27 项服务器基线：9 个既有文件哈希已记录、18 个路径当前不存在。

独立静态检查确认没有新增 npm 依赖。其余导入的 job-management-http、job-lifecycle、six-reference-plan、lifecycle-error、usage/assemble/cancel/reconcile/review 路由，以及 package.json、lockfile、Dockerfile、Compose、media/sixref-processor 共 15 个依赖/配置文件均存在于生产且与本地逐字节一致，作为 manifest 的 unchanged guards 保留。

23:03 只读事务检查：图片任务仅1条 completed；视频13条（draft4、attention3、cancelled2、review3、completed1），无排队/运行状态、无 lease_owner/lease_until。4条付费许可全部 released。目标 `cmv9iaeou003ops0jbjlbpmgc` 仍为 review/assemble、revision35、无租约；当前 worker 心跳为23:02:55，三类能力均 ready。数据库大小10,214,423字节。

23:00 磁盘可用14,555,750,400字节（约13.56GiB），较22:36快照仅小幅变化。上一快照 df=76%、可用内存约1.97GiB；容量阈值和构建预算沿用 [合成记录](2026-10-15-sixref-assembly-pending.md)。这些都是历史快照，实际切换前必须重新检查。

只读证据保存在 `C:/Users/boss0/AppData/Local/Temp/lampstage-unified-release-20261015/` 下：`server-baseline.json`、`dependency-baseline.json`、`idle-baseline.json`。`candidate-paths-draft.json` 是冻结前草稿，不用于部署。

## 验收后的执行顺序

以下是待执行步骤，不表示已经执行。发布目录固定为 `/srv/lampstage/releases/20261015-video-templates-delivery-01`；原仓库 `/srv/lampstage/repo`、Compose目录 `infra/tencent`。

1. 主协调确认统一测试/build与上述 manifest 后，再做一次即时镜像、文件哈希、任务/租约/许可、磁盘内存检查。任何基线漂移、新在途付费工作或未知许可都先查明，不能凭旧快照切换。
2. 以权限700、`umask 077`创建本次发布目录，保留两个旧镜像的专用 rollback tag、容器/image清单、9个旧文件及原manifest；保存18个新增路径列表。运行环境备份单独受限保存，禁止进入源码包或回显内容。
3. 生成数据库备份并验证可恢复；将备份写入既有私有对象存储、核对大小与校验值。保留旧备份，不运行现有带清理步骤的备份脚本整套流程。
4. 只覆盖已核对的9个旧文件，添加18个新文件；上传包先验包哈希，安全解包前检查成员准确匹配manifest。解包后验所有27项哈希；不执行 git reset/checkout 或整仓覆盖。
5. 在旧服务仍运行时构建新版镜像，记录构建前/中/后磁盘空间。镜像构建会运行 `prisma generate`，**不会自动部署迁移**。只给通过构建的新镜像打本次 release tag，旧镜像保留。
6. 再核对任务空闲边界并停妥旧 worker；运行新版镜像中的 `npm run db:migrate:deploy`，使用现有 Compose 网络和受限环境。迁移成功才启动新版 web/worker；失败则停止切换并检查迁移状态，不盲目重试或 migrate resolve。
7. 核对新镜像ID、worker新心跳、迁移完成记录、health/capabilities与新增只读接口，复核原付费开关没有变化。主协调进行已授权的正式 assemble 与交付验收；不调用 render，不代替用户提交满意反馈。

## 备份命令草案

以下命令由验收后的部署过程填入当时核实的容器ID并执行；不在聊天中输出环境或凭据。自定义格式备份与目录校验均可通过本地容器 socket 执行，不需要在命令行传数据库密码。

```sh
umask 077
RELEASE_DIR=/srv/lampstage/releases/20261015-video-templates-delivery-01
install -d -m 700 "$RELEASE_DIR"
# CT_DB 由本轮 docker compose ps -q db 取得并验证服务标签。
docker exec "$CT_DB" pg_dump -U lampstage_admin -d lampstage \
  --format=custom --no-owner --no-privileges > "$RELEASE_DIR/before.dump"
docker exec -i "$CT_DB" pg_restore --list \
  < "$RELEASE_DIR/before.dump" > "$RELEASE_DIR/before.dump.list"
test -s "$RELEASE_DIR/before.dump"
sha256sum "$RELEASE_DIR/before.dump" > "$RELEASE_DIR/before.dump.sha256"
```

实际执行需检查pg_dump/pg_restore退出码、清单含TABLE DATA，再在本次专用、无外部网络/端口的临时PostgreSQL容器做完整恢复，并对迁移数与关键表行数作汇总比对。临时容器使用当前已存在的PostgreSQL镜像，无需新拉镜像；仅清理本轮创建的验证容器及其临时卷，不涉及生产卷或历史备份。对象存储上传/Head验证复用运行容器内既有配置，日志只记录成功、字节数与校验值。

## 回滚草案

回滚镜像tag：`lampstage-web:rollback-20261015-video-templates-delivery-01`，指向上面的旧web/worker共同镜像。待验收后才创建tag。`rollback.yml` 内容：

```yaml
services:
  web:
    image: lampstage-web:rollback-20261015-video-templates-delivery-01
    pull_policy: never
  worker:
    image: lampstage-web:rollback-20261015-video-templates-delivery-01
    pull_policy: never
```

普通应用回滚先核对在途边界并停妥worker，再恢复9个原文件；仅按本次新增清单移除18个新增路径，不能删除其他文件。使用原Compose及该override执行 `up -d --no-build --force-recreate web worker`；保留已有环境、原付费开关、数据库和全部媒体。

上述 override 已通过服务器当前 Docker Compose 的只读 `config --quiet` 解析验证；未创建回滚tag或执行服务变更。

新增迁移是加法schema：两列可空、三张新表及索引/外键；旧应用继续读写原结构。**不删除已迁移的新表/列，不回退迁移历史，不用恢复旧数据库代替普通应用回滚。** 已有新模板引用和用户反馈必须保留；它们可能保护任务/素材不被删除，不能为绕过外键而删表。只有确认需要数据库事故恢复时，才另行按维护窗口与备份后写入保全方案处理。
