# 统一帐号池发布记录

用户明确授权“执行上线”。2026-10-28 15:02（上海）切换，15:03 完成首次线上冒烟。生产为腾讯云香港 Docker Compose，未使用 Vercel。

帐号池统一展示视频与图片帐号。视频默认 RunningHub；支持管理员在产品密码字段填写新帐号 API Key，以 AES-256-GCM 加密保存，列表不返回密钥或密文。编辑留空保留密钥，存在 active/unknown 名额时禁止更换凭据。兼容旧环境变量引用。图片支持 OpenLux 及 OpenAI 兼容编辑接口，后者填写接口地址与模型；模型沿用现有产品入口映射，高保真映射到 OpenAI 兼容图片编辑。视频采用现有已验证工作流，不暴露无效应用配置。

## 发布身份

- 新定义：`/srv/lampstage/releases/20261028-account-pool-01/compose.yml`，同目录 `release.json` 为运行证据。
- 新镜像：`lampstage-formal-release:account-pool-20261028-01`。
- Docker image ID：`sha256:55638de60bc5e1b1a2790a1d6c4551206537405e0d490bdb820ddd29dc7cb301`。
- 构建 config digest：`sha256:2b092f657e8f9dd098ff88517fce8cc92400dbeb00b47026bfb9f6f338596894`。
- 基线/回退：`lampstage-formal-release:admin-superadmin-20261028-01`，`sha256:e751bfc5bd775cde5bf7cd956e9b221c9d45fcb626c281e2ec075b27ec8da886`；旧 web/worker 已停止保留。
- 工作区大量未提交改动，未 commit/push/tag。采用固定现行镜像加 13 个逐项哈希冻结文件的过渡增量发布，未打包整棵本地工作树。保留生产 schema 的竖图 enum 与 provider 的竖图处理，未整体覆盖为落后本地版本。
- `delta-manifest.json`、`inherited-source-inventory.json` 及 `build.log` 在发布目录。旧 formal manifest 不代表增量输入，本次使用固定镜像和增量清单，另跑完整 source graph、Prisma generate、Linux Next build；未声称继承 manifest 验证通过。
- 依赖及锁文件不变；未新增依赖；未修改生产 env。复用已配置 `API_KEY_ENCRYPTION_SECRET`。

## 数据库与回退兼容

备份为发布目录受限 `backup/pre-account-pool.dump`，562398 字节，SHA-256 `3cf815285678cda2f4df11b2dc272838d658f0e48434b3a3bac0096cc425a6fe`。完整还原 31 张表并核对业务行数，在还原库执行迁移及真实 Prisma 验证；隔离还原库验收后删除。

迁移 `20261028120000_unified_account_pool`，SHA-256 `93c8d93b43064f6d34445793cee1b9a3c744c991c1455d91f0129c326ecf73d8`。新增 account_type / api_base_url / model / secret_ciphertext 和组合索引，保留旧索引；为图片接口扩展 credential_ref CHECK。约束扩展是在单一事务中替换，无数据删除；旧视频行默认 video，旧镜像仍可运行。事务内写入 Prisma migration ledger，未部署工作区其它迁移。

## 门禁、切换与一次恢复

发布前无 queued/preparing/generating/assembling、active permit 或活租约。存在 1 条 attention 任务的 unknown 名额，本次采用明确的专项门禁例外：保留原 permit、绑定、帐号与凭据，候选真实数据库验证该帐号 `usable=false / unresolved_permit`；切换前后对上述记录做 SHA-256 指纹比对一致。未释放、核清、恢复健康或换号，未宣称上游已终止或未扣费。

此帐号使参考/原创模式均 `direct_account_unavailable`，付费新任务就绪数 0。用旧镜像和新镜像分别执行认证只读就绪检查，两者结果完全相同：新提交不可用、原任务恢复可用。这不是本次发布消除的问题，需另行核清原任务或由管理员添加可用帐号。

先停止旧 web/worker，再启动新版本，无双 worker 重叠。首次健康门禁误读响应字段，脚本自动停止新版并恢复旧版；改为检查 `ok=true` 和 `checks.database=ready` 后重新切换成功。未回退数据库。

磁盘曾不足；清理 Docker 可重建构建缓存及两份无容器引用、未正式运行的 review 镜像，构建前空间恢复到超过 10 GiB。全部正式回退镜像保留，未使用全局 system prune。

## 实际验证

- 本地 typecheck 通过；lint 退出 0，仅有其它组件现有警告。
- 专项测试 69 项：68 通过、1 数据库场景跳过；另新增加密 RunningHub factory 认证测试，通过。原生 Key UI、保存清空、图片字段切换、加密存储/留空保留、unknown 排除、图片 endpoint/model 解析均有验证。
- 全量视频测试 547 项：471 通过、33 失败、43 跳过。失败集中于目录 VM 夹具、旧 reference/sixref 执行策略和 legacy MCP 参数合同；未运行变更前对照，未宣称全部为既有。此次未改这些链路，亦未把全量回归写成通过。后续真实还原数据库专项覆盖了本次迁移及密钥保存。
- 完整依赖图、Prisma generate、Linux Next build 通过。
- 线上管理员页面包含“帐号池”、RunningHub API Key 和 password 输入；管理员接口返回 200，未下发 api_key / secret_ciphertext；类型与供应商不匹配返回 400，无业务写入。
- 公网 health 200，database/api_keys ready；首页、developers、account 200；未登录 me/key 接口 401 且 no-store；匿名号池两接口均 403。
- web/worker 同镜像、运行且 restart_count=0；2 条新 worker 心跳。致命异常关键字检查为 0。
- 未进行真实付费图片/视频生成，未填写或展示用户供应商密钥。
- 本次未触碰受限 Hypit 源码用于复刻：否。

回退时先停止新发布 web/worker，确认终态，再启动保留的旧容器；不降级数据库。如果上线后新增加密帐号已开始接任务，需先按队列门禁评估，旧镜像无法读取新加密凭据。
