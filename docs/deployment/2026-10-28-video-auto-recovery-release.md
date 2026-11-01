# 原视频任务自动恢复发布与实测

2026-10-28 16:02（上海）切换，16:11 完成验收记录。用户要求先给推进方案并继续推进，并再次确认目标为“客户提交视频需求，稳定交付视频”。本轮实现既有原任务自动核查和交付恢复；不自动重新生成，不跨 RH/OpenLux 路由，不变更既有单次测试预算。

## 真实交付结果

原阻塞任务 `vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2`，request `request-842fdacf-f40e-41ef-ad7d-d0754a4d61bf`：

- 发布前 attention/reconcile rev159；原 RH task `2115273187213398017` 查询已为 SUCCESS。
- 新 worker 自动领取恢复。第一次收取超时后自动第二次恢复，最终 completed rev167；内部原 taskId 不变，持久生成 attempt 仍仅 1 条。
- 结果已保存至平台私有存储，并独立回读验证 SHA、收据和媒体解码：720×1280，5.166667s，2,956,235 bytes，SHA-256 `159ea8c66c3e7a76f3388218f617d96b5ed61e7d9857e6f69bdf2aa8371e8556`。
- 客户执行投影为 completed / next_action=download。账户内媒体地址 `/api/account/video-jobs/vc_15b38ae0bd8f875aedf1a7fe34ae9730e1d97eeea7a2eb161207b3fbcc7e2ea2/media?kind=output`，仍需原用户登录。
- 原 permit 已 released，全库 unknown=0。参考/原创两条新 worker 心跳 fresh 且 video_ready=true；真实认证就绪核查 ready/recoveryReady 均 true。
- `val02` 对应 `vc_36468e…` 保持 failed/render rev5，无供应商绑定，没有重投。
- 本次没有创建新付费生成任务。原调用客户账本 internal_test，charged/refunded=0；不据此推定供应商成本为 0。
- 第一次收取超时的具体网络/存储子阶段未定位；第二次正常完成。未把重试成功当作确定了该超时的底层原因。
- 这里只完成技术交付核验；没有宣称产品/环境/人物变化的视觉验收通过。

## 发布身份与范围

- 定义：`/srv/lampstage/releases/20261028-video-recovery-01/compose.yml`，证据 `release.json`。
- 镜像：`lampstage-formal-release:video-recovery-20261028-01`。
- image ID：`sha256:67e7d782e507c5eb5348258c3fa694f902df2c0dd4c8afde28b90c3a07eb5d32`。
- 固定基线：`lampstage-formal-release:account-pool-20261028-01`，`sha256:55638de60bc5e1b1a2790a1d6c4551206537405e0d490bdb820ddd29dc7cb301`。
- web/worker 同镜像；旧帐号池版本已停止保留，数据库/edge 未变。未 commit/push。
- 仅覆盖 8 个已冻结哈希的源文件：`direct/recovery.ts`、`direct/contracts.ts`、`direct/store.ts`、`direct/processor.ts`、`direct/permit-liveness.ts`、`video/types.ts`、`video-calls/public-projection.ts`、`scripts/video-worker-direct.ts`。
- 以固定现行镜像 + `delta-manifest.json` 为输入完整性凭据；没有重打包整个脏工作树，没有把旧 formal manifest 冒充新清单。
- Worker Compose 启用 `VIDEO_DIRECT_AUTO_RECOVERY_ENABLED=true`，原生产密钥/env 文件不变；没有新增依赖或 schema migration。

## 恢复边界

仅对冻结调用/配置/原 taskId/账户凭据引用/permit 归属全部验证通过的 attention 或过期租约任务自动领取；事务采用 Account -> Job 锁序和 revision CAS，外部查询在事务外执行。领取后只能查询原任务，不能 prepare/submit。最多 12 次自动恢复探测，30 秒起步、上限 5 分钟退避，进程重启不丢次数。无 taskId 或身份冲突仍留待运营核对。

明确查询到原任务状态后才恢复 accepted/active。仅解除系统未知名额造成的隔离，不覆盖管理员/认证错误隔离，其他 unknown 名额存在时不恢复健康。已确认受理且已持久存储的合法收据可以在再次查供应商之前恢复。原创 running/reconcile 名额不会再被误判为孤儿。

## 实际验证

- typecheck：退出 0。
- lint：退出 0；现有 img/hook 警告保留。
- 相关既有专项：42 tests，41 pass，0 fail，1 数据库专项跳过。
- 新增独立 PostgreSQL 专项：12 tests，12 pass，0 fail，0 skipped。包含双 worker、原身份核对、过期租约、持久退避/上限、退款唯一性、原模式、实际 worker 自动领取、持久收据优先恢复、其他 unknown 名额与管理员隔离保留。
- 全量视频回归：549 tests，472 pass，33 fail，44 skipped。33 个失败项名称与帐号池发布时的基线日志完全相同；没有把全量回归声明为通过，也没有仅靠同名断言原因完全相同。
- 独立代码复核发现并修复两项 P1：持久收据恢复被跳过、原创模式存活名额被误隔离；复核修复后无新 P0/P1，随后新增 DB 回归验证。
- Linux 完整源图校验、Prisma generate、Next build：退出 0。
- 生产预检：无 queued/执行中任务或 active permit；仅原已认证 SUCCESS 任务的一个 unknown permit，作为本次核清对象。没有粗暴清空占位。
- 私有备份：`backup/pre-video-recovery.dump`，570507 bytes，SHA-256 `e0c79f66f3389774b015d4e9e16a10cd9cb136d8e9d326ab6070ca63a826e138`；pg_restore 清单可读，本次未做完整还原演练，未迁移 schema。
- 线上健康：公网 health 200 database/api_keys ready；经 Caddy 的首页/account 200，匿名 me 401、运营 API 403；web/worker restart_count=0，致命日志关键字 0。服务器自身经公网域名回环曾 TLS 超时，改用同证书本机 Caddy 路由核验，并从外部客户端确认公网健康。
- 本次未触碰受限 Hypit 源码用于复刻：否。

## 后续与回退

有限的付费生成重试尚未实现。下一阶段需要版本化交付策略、每次尝试独立身份和账本、官方终态失败白名单及固定预算；不能修改旧单次合同的承诺。新增 RH/OpenLux API 通过已上线的原生安全表单填写，账户归属与并发独立核验。

回退先检查新任务/活租约/占位，停止新 web/worker 后再启动保留的旧帐号池容器，不能同时运行两批 worker。JSON 新字段可由旧版忽略，但进行中的恢复必须先稳定，不可在收取时强制回退。已成功交付的视频和账本不回滚。
