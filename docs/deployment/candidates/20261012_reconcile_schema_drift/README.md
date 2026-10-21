# 候选迁移：补齐 schema 漂移（reconcile schema drift）

状态：**已安装（2026-10-12 晚）**。实际迁移文件位于
`apps/web/prisma/migrations/20261012120000_reconcile_schema_drift/migration.sql`；
本目录保留原始候选与复核证据，内容与已安装版本一致。

安装后复验：全新空库 `migrate deploy` 9/9 成功；
`migrate diff --from-url <库> --to-schema-datamodel` 与
`migrate diff --from-migrations prisma/migrations --to-schema-datamodel --shadow-database-url`
两个方向都输出 **No difference detected**。

## 为什么需要它

现有 8 个迁移全部执行成功后，数据库结构与 `apps/web/prisma/schema.prisma` **仍不一致**。
`prisma migrate status` 会说 "Database schema is up to date!"（只表示迁移都跑过了），
必须用 `prisma migrate diff` 才能看出漂移。

缺少的对象（代码在跑、库里没有）：

| 缺失对象 | 代码使用位置 | 缺失后果 |
|---|---|---|
| 表 `SceneSeed`（+2 索引） | `lib/scene-seed.ts`、`lib/cron/weekly-scenes.ts`、`app/api/scenes/seed/route.ts`、`app/admin/page.tsx` | 生成主链路取底图直接 P2021 |
| 表 `ToolCallLog`（+3 索引） | `lib/tool-log.ts`、`app/api/admin/tool-logs/route.ts` | 所有工具调用日志写入 P2021 |
| `UploadedAsset.shade_diameter_cm` / `fixture_height_cm` / `cord_or_chain_drop_cm` / `material_keywords` / `scale_band` / `space_fit` / `planned_shots` / `planned_at` | `app/api/uploads/[id]/profile/route.ts`、`lib/generation.ts` | 保存产品档案 P2022 |

## 复核过的证据（2026-10-12）

同一台 PostgreSQL 18.4，两个库，跑同一份探针：

| 探针步骤 | 仅有原 8 个迁移的库 | 补上本迁移后 |
|---|---|---|
| `sceneSeed.count` | FAIL `P2021` | OK |
| `toolCallLog.count` | FAIL `P2021` | OK |
| `toolCallLog.create` | FAIL `P2021` | OK |
| `sceneSeed.create` | FAIL `P2021` | OK |
| `sceneSeed.groupBy` | FAIL `P2021` | OK |
| `uploadedAsset` 写入 8 个新字段 | FAIL `P2022` | OK |
| `apiKey.findMany` | OK | OK |
| `videoJob` / `videoWorker` | OK | OK |

补充验证：

- 在全新空库上 `prisma migrate deploy` 应用 8 个迁移 → 全部成功；
- 执行本文件 SQL 后再跑 `prisma migrate diff --from-url <库> --to-schema-datamodel prisma/schema.prisma` → **No difference detected**；
- `prisma migrate deploy` 对齐后的库启动应用：`/api/v1/health` 返回 `{"database":"ready","api_keys":"ready"}`，`/api/videos/capabilities` 返回 `database_ready:true`，此前线上 500 的 `/api/templates` 返回 200。

全部命令为只读或写入一次性本地空库；未连接腾讯云，未改动现有云端数据。

## 安装方式（已于 2026-10-12 执行）

```bash
cd lamp-saas-mvp
mkdir -p apps/web/prisma/migrations/20261012120000_reconcile_schema_drift
cp docs/deployment/candidates/20261012_reconcile_schema_drift/migration.sql \
   apps/web/prisma/migrations/20261012120000_reconcile_schema_drift/migration.sql
```

安装后建议先复核：

```bash
cd apps/web
npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$SHADOW_URL" --exit-code   # 期望 No difference detected
```

## 注意

- 对**全新空库**（腾讯云新建 TencentDB）：直接 `migrate deploy` 即可，无副作用。
- 对**已经用 `prisma db push` 建过表的库**（例如历史本地库）：这些对象已存在，直接 deploy 会报 "relation already exists"。
  需要先 `npx prisma migrate resolve --applied 20261012120000_reconcile_schema_drift` 标记为已应用，再 deploy。
- 本迁移全部为可空列新增 / 新表新建，不改动既有列类型，不需要数据回填。
