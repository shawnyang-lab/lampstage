# API 密钥撤销列表修复发布记录

2026-10-15 16:56:20（Asia/Shanghai）完成 web 切换，16:56:59 完成外网检查。发布编号：`20261015-api-key-revocation-01`。

账户页只显示有效密钥；撤销成功后立即移除对应条目并清除该密钥的一次性明文。创建成功后直接使用 POST 返回的 credential 更新本地列表，不再因后续列表读取失败隐藏一次性明文。撤销采用页面确认弹窗；后端对本人已撤销密钥的重复请求返回成功，保留原撤销时间，不存在或不属于本人的密钥仍返回 404。

## 精确发布范围

仅同步以下两个产品文件，无依赖、配置或数据库迁移变更。SHA256 为原始文件字节哈希。

| 文件 | 字节数 | SHA256 |
| --- | ---: | --- |
| `apps/web/app/account/page.tsx` | 11998 | `1cf18bfc199ef2aa175343d91def0053c3e5babe5ac4cfe1669f235c581f2541` |
| `apps/web/app/api/account/api-keys/[id]/route.ts` | 1049 | `fe031bef3868a8e3bd1caacce27648c4e347d042536ddb5fccb1c36a3014ae5d` |

发布包只有上述两项，包 SHA256：`d35c104afb07e3adf34872b0bb8883b09d545d33a6a217c815f01834506abf65`。本地、服务器覆盖后的文件、新镜像及运行中 web 的文件哈希均匹配。

发布前，两份服务器旧文件与本地 Git HEAD `d1200f16d35816ef2e5a5eef42f221d1586898c4` 基线一致。服务器 `apps/web` 构建目录的 273 个文件与旧运行镜像无内容差异；镜像只额外包含生成的 `next-env.d.ts`。核对排除了环境变量文件、依赖、构建产物和运行数据目录。既有 Dialog、POST 创建接口及 credential 序列化函数也一致，POST 已返回 `credential.id`。

## 构建与镜像

在现有 Compose 目录执行 `docker compose --env-file .env.prod build web`，87 秒完成，退出码 0；随后仅执行 `up -d --no-deps web`。

- 旧 web 镜像：`sha256:f5dd14bfd400114b2e8e1d64a530fa4dc3dadd41ad1fcbca13da3fc27d0bab1b`
- 新 web 镜像：`sha256:2aed19ba7ac42c021ebbde0473de0da00b22b55f8cb5cfecafc858a26e1fb1b5`
- 新 web 容器：`8c62bb38955dae24875db889af27ba9fe6b3b6ab94b95fd96ca78a4233d75b7f`
- worker 容器前后相同：`5a536e92f89eac8c5404c47b5238de268a59196527904bb7e88145db029153ff`
- worker 镜像前后相同：`sha256:f098d00b77122bb5add39bc0dae3d2f97cb4eb7465a6db05901f4588130836be`

发布前系统盘可用 16,603,025,408 字节（15.46 GiB）；发布后可用 15,683,657,728 字节（14.61 GiB）。构建期间持续采样磁盘，未触发低空间停止条件。未删除历史镜像、媒体或数据。

## 验证结果

发布前由统筹验收：14 项 UI 回归、5 项后端回归及最终 TypeScript 检查通过。发布时没有重复执行真实密钥创建或撤销。

- `GET /account`：200，引用 `page-c313a1d21148112e.js`。
- 对应公开静态 chunk：200，SHA256 `d348a8683e0068399938d12bea20d3970db6b0ae2fe79d529dfe4f6712e0a628`，与镜像内文件一致。
- 公开 chunk 确认有效密钥过滤、创建成功后本地更新及撤销确认弹窗；镜像编译产物同时确认撤销后的本地移除逻辑。
- 运行中 DELETE 编译产物确认未撤销条件、本人已撤销记录回查、404 分支及 `Cache-Control: no-store`。
- `GET /api/v1/health`：200，`status=ready`，数据库及 API Key 表检查正常。
- 匿名 `GET /api/account/api-keys`：401，`not_signed_in`。
- 匿名 DELETE 不存在的探测 ID：401，`not_signed_in`；未使用真实密钥 ID或登录会话。
- worker 容器 ID、镜像及运行状态均保持不变。

统筹另行独立确认了账户页、健康接口、匿名 GET 401 和公开 chunk 哈希。线上验证仅含匿名访问、静态文件和编译产物核对；未执行真实密钥创建/撤销、付费生成或媒体清理。

## 回滚

服务器发布目录：`/srv/lampstage/releases/20261015-api-key-revocation-01`。其中保留 `source.before.tar.gz`（仅两份旧源码）、发布包与清单、前后容器信息、构建日志、检查结果及 `rollback.yml`。

旧镜像已保留为 `lampstage-web:rollback-api-key-revocation-20261015-01`。`rollback.yml` 已由 Compose 成功解析，并确认仅覆盖 web 镜像。

需要回滚时恢复两份旧源码，并只切换 web：

```sh
sudo tar -xzf /srv/lampstage/releases/20261015-api-key-revocation-01/source.before.tar.gz -C /srv/lampstage/repo
cd /srv/lampstage/repo/infra/tencent
sudo docker compose --env-file .env.prod -f docker-compose.yml -f /srv/lampstage/releases/20261015-api-key-revocation-01/rollback.yml up -d --no-deps web
```

回滚后检查健康接口及 worker 容器、镜像是否保持上述值。本次未执行回滚。
